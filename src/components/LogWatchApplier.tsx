// Фоновое применение новых событий из логов (logwatch.ts) к прогрессу режима из лога.
// Живёт в App, пока открыт сайт. Экземпляр useProgress режима монтируется, когда для него впервые
// появились события, и дальше остаётся (на нём держится «Отменить» в тосте).
import { useEffect, useRef, useState } from 'react';
import { loadTasksFresh, onDataChange, type GameMode } from '../api';
import { useAuth } from '../auth';
import { useProgress } from '../progress';
import { saveRaids } from '../logimport';
import {
  autoToastText, canAutoApply, type AutoPlan, getLater, getMark, getWatchState, initLogWatch, keepUnknown, markApplied, NO_EVENTS, ownerOf, planAuto,
  setWatchOwner, useLogWatch,
} from '../logwatch';
import { backoff } from '../backoff';
import { toast } from './Toast';

export default function LogWatchApplier({ siteMode }: { siteMode: GameMode }) {
  const w = useLogWatch();
  const owner = ownerOf(useAuth());
  const [modes, setModes] = useState<GameMode[]>([]);
  useEffect(() => { setWatchOwner(owner); }, [owner]);
  useEffect(() => { initLogWatch(); }, []);
  useEffect(() => {
    // Отложенные события (квеста ещё нет в справочнике) повторяем и без слежения: они могли прийти из разового импорта
    const off = w.status === 'off' || w.status === 'unsupported' || w.status === 'init';
    const next = (['regular', 'pve'] as GameMode[]).filter((m) => w.later.includes(m) || (!off && (w.pending[m] || modes.includes(m))));
    if (next.join() !== modes.join()) setModes(next);
  }, [w.pending, w.later, w.status, modes]);
  return <>{modes.map((m) => <ModeApplier key={m} mode={m} siteMode={siteMode} />)}</>;
}

type Counts = { done: number; taken: number; failed: number };
/** Попытка, которую не удалось сохранить: отметки остались на экране, повторяем при опросах, всё реже */
type Tried = { who: string; all: AutoPlan['all']; counts: Counts; undos: (() => unknown)[] };

function ModeApplier({ mode, siteMode }: { mode: GameMode; siteMode: GameMode }) {
  const progress = useProgress(mode);
  const { pending, later, checkedAt } = useLogWatch();
  const owner = ownerOf(progress.auth);
  // Сразу после смены входа useProgress один раз отдаёт отметки прежнего владельца — ждём следующего рендера
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => { setSettled(owner); }, [owner]);
  // Вход ещё проверяется (или проверка не удалась): отметки ушли бы на устройство мимо аккаунта
  const ready = !!owner && settled === owner && canAutoApply(progress);
  const now = useRef({ progress, owner, ready, siteMode });
  now.current = { progress, owner, ready, siteMode };

  const mounted = useRef(false);
  const busy = useRef(false);
  const again = useRef(false);
  const tried = useRef<Tried | null>(null);
  const [pause] = useState(backoff);

  const apply = async () => {
    // Справочник режима лога, проверенный сетью: в старой копии нет квестов нового патча
    const { tasks } = await loadTasksFresh(mode);
    const { progress: pr, owner: who, ready: ok } = now.current;
    if (!mounted.current || !ok || !who) return;
    const r = getWatchState().pending[mode];
    const plan = planAuto(r || NO_EVENTS(mode), tasks, pr.done, getMark(mode) ?? 0, getLater(mode));
    if (r?.raids.length) saveRaids(mode, r.raids);
    const all = { ...plan.all };
    const prev = tried.current?.who === who ? tried.current : null;
    // Повтор: то, что игрок с прошлой попытки поменял руками, не возвращаем
    if (prev) for (const [k, v] of Object.entries(prev.all)) if (k in all && !!pr.done[k] !== v) delete all[k];
    const fresh = Object.keys(all).filter((k) => k in plan.changes);
    const added = (ok: (k: string) => boolean) => fresh.filter((k) => all[k] && ok(k)).length;
    let rejected = 0;
    let counts: Counts = { done: 0, taken: 0, failed: 0 };
    let undos: Tried['undos'] = [];
    if (Object.keys(all).length) {
      const { saved, undo } = pr.setMarksUndoable(all);
      counts = {
        done: (prev?.counts.done || 0) + added((k) => !k.includes(':')),
        taken: (prev?.counts.taken || 0) + added((k) => k.startsWith('a:')),
        failed: (prev?.counts.failed || 0) + added((k) => k.startsWith('f:')),
      };
      undos = [...(undo ? [undo] : []), ...(prev?.undos || [])];
      try { rejected = await saved; } catch {
        // Не сохранено: события остаются ждать. Правка не попала даже на экран (вход сменился) — повторим её целиком
        if (undo || !fresh.length) tried.current = { who, all: { ...prev?.all, ...all }, counts, undos };
        if (now.current.owner === who) pause.hit();
        return;
      }
    }
    tried.current = null;
    pause.reset();
    const known = new Set(tasks.map((t) => t.id));
    keepUnknown(mode, plan.unknown, (id) => known.has(id), who);
    if (r) markApplied(mode, r, who);
    if (now.current.owner !== who) return; // тост и «Отменить» — для прежнего владельца
    // Отклонённое сервером насовсем не повторяем: ответ будет тем же. Но говорим о нём
    if (rejected) toast(`По логам: сервер не принял отметок: ${rejected} — подробности в панели прогресса`, { ms: 7000 });
    else if (undos.length && (counts.done || counts.taken || counts.failed)) {
      toast(autoToastText(counts, mode, now.current.siteMode), { undo: () => {
        const res = undos.map((f) => f());
        return res.includes('busy') ? 'busy' : res[0];
      } });
    }
  };

  // Одна попытка за раз: пока сохраняем, новые события ждут своей
  const run = () => {
    if (busy.current) { again.current = true; return; }
    busy.current = true;
    apply().catch(() => { pause.hit(); /* справочник не загрузился — попробуем при одном из следующих опросов */ }).finally(() => {
      busy.current = false;
      if (again.current && mounted.current) { again.current = false; run(); }
    });
  };
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const fresh = pending[mode];
  const waits = later.includes(mode);
  // Новые события или другой вход — сразу. Не сохранилось — повторяем при опросах (checkedAt), но всё реже
  useEffect(() => {
    pause.reset();
    if (ready && (fresh || tried.current)) runRef.current();
  }, [ready, owner, fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  // Идёт запись — опрос её не повторяет: нового в нём нет
  const repeat = () => { if (ready && !busy.current && (fresh || tried.current)) runRef.current(); };
  useEffect(() => { if (pause.due()) repeat(); }, [checkedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  // Отметки сохранились без нас («Повторить» в панели прогресса) — завершаем применение, не дожидаясь паузы
  const saveError = progress.saveError;
  useEffect(() => { if (!saveError && tried.current) repeat(); }, [saveError]); // eslint-disable-line react-hooks/exhaustive-deps
  // Сеть вернулась — ждать нечего
  useEffect(() => {
    const online = () => pause.reset();
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [pause]);
  // Отложенные — при открытии сайта и когда обновились данные
  useEffect(() => {
    if (!ready || !waits) return;
    runRef.current();
    return onDataChange(() => runRef.current());
  }, [ready, owner, waits]);

  return null;
}
