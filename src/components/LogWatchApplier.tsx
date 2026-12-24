// Фоновое применение новых событий из логов (logwatch.ts) к прогрессу режима из лога.
// Живёт в App, пока открыт сайт. Экземпляр useProgress режима монтируется, когда для него впервые
// появились события, и дальше остаётся (на нём держится «Отменить» в тосте).
import { useEffect, useRef, useState } from 'react';
import { loadTasksFresh, type GameMode } from '../api';
import { useProgress } from '../progress';
import { saveRaids } from '../logimport';
import { autoToastText, canAutoApply, getSince, initLogWatch, markApplied, planAuto, takePending, useLogWatch } from '../logwatch';
import { toast } from './Toast';

export default function LogWatchApplier({ siteMode }: { siteMode: GameMode }) {
  const w = useLogWatch();
  const [modes, setModes] = useState<GameMode[]>([]);
  useEffect(() => { initLogWatch(); }, []);
  useEffect(() => {
    if (w.status === 'off' || w.status === 'unsupported' || w.status === 'init') { if (modes.length) setModes([]); return; }
    const add = (['regular', 'pve'] as GameMode[]).filter((m) => w.pending[m] && !modes.includes(m));
    if (add.length) setModes([...modes, ...add]);
  }, [w.pending, w.status, modes]);
  return <>{modes.map((m) => <ModeApplier key={m} mode={m} siteMode={siteMode} />)}</>;
}

function ModeApplier({ mode, siteMode }: { mode: GameMode; siteMode: GameMode }) {
  const progress = useProgress(mode);
  const pr = useRef(progress);
  pr.current = progress;
  const site = useRef(siteMode);
  site.current = siteMode;
  const { pending } = useLogWatch();
  const has = !!pending[mode];
  // Вход ещё проверяется (или проверка не удалась): отметки ушли бы на устройство мимо аккаунта, а since — вперёд
  const canEdit = canAutoApply(progress);

  useEffect(() => {
    if (!has || !canEdit) return;
    let alive = true;
    // Справочник, проверенный сетью: в старой копии нет квестов нового патча, а since сдвинется — события пропали бы молча
    loadTasksFresh().then(({ tasks }) => {
      if (!alive || !canAutoApply(pr.current)) return;
      const r = takePending(mode);
      if (!r) return;
      if (r.raids.length) saveRaids(mode, r.raids);
      const plan = planAuto(r, tasks, pr.current.done, getSince(mode));
      if (Object.keys(plan.changes).length) {
        const { undo } = pr.current.setMarksUndoable(plan.changes);
        // Что-то реально записали — сообщаем; без изменений — молча
        if (undo && (plan.done || plan.taken || plan.failed)) toast(autoToastText(plan, mode, site.current), { undo });
      }
      markApplied(mode, r);
    }).catch(() => { /* справочник не загрузился — попробуем при следующем опросе */ });
    return () => { alive = false; };
  }, [has, canEdit, mode, pending]);

  return null;
}
