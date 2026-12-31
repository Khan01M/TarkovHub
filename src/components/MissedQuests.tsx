// Квесты, о которых в логах нет сообщений: список из output-лога (logDumps.ts) с галочками.
// Статуса в этом списке нет, поэтому отмечает только игрок — кнопкой, с отменой. Читаем по кнопке: файлы большие.
import { useEffect, useMemo, useRef, useState } from 'react';
import { saveFailText } from '../account';
import { MODE_NAME, num, type GameMode, type Task } from '../api';
import { failText } from '../failText';
import { missedQuests, scanDumps, type DumpScan } from '../logDumps';
import { parseLogs, type LogResult } from '../logimport';
import { canAutoApply, ownerOf } from '../logwatch';
import type { useProgress } from '../progress';
import { toast } from './Toast';

export type LogFiles = { path: string; file: File }[];
type Props = {
  progress: ReturnType<typeof useProgress>; tasks: Task[]; mode: GameMode;
  /** Файлы папки Logs; null — папка недоступна */
  files: () => Promise<LogFiles | null>;
};

const mb = (n: number) => `${num(Math.round(n / 1_048_576))} МБ`;
const day = (ms: number) => new Date(ms).toLocaleDateString('ru-RU');

export default function MissedQuests({ progress, tasks, mode, files }: Props) {
  const [found, setFound] = useState<{ scan: DumpScan; log: LogResult | null } | null>(null);
  const [run, setRun] = useState<{ read: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [picked, setPicked] = useState<Record<string, boolean>>({}); // что игрок переключил сам
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  // Сменился вход — найденное и галочки относились к прогрессу другого игрока. null — вход проверяется, ждём
  const owner = ownerOf(progress.auth);
  const shown = useRef(owner);
  useEffect(() => {
    if (!owner || owner === shown.current) return;
    if (shown.current) { stop.current?.abort(); setFound(null); setPicked({}); setError(null); }
    shown.current = owner;
  }, [owner]);

  const pve = mode === 'pve';
  const m = useMemo(() => (found && pve ? missedQuests(found.scan.dumps, found.log, tasks, progress.done) : null), [found, pve, tasks, progress.done]);

  const search = async () => {
    const c = new AbortController();
    stop.current = c;
    setRun({ read: 0, total: 0 }); setError(null); setFound(null); setPicked({});
    try {
      const list = await files();
      if (c.signal.aborted) return;
      if (!list) { setError('Нет доступа к папке с логами — разрешите чтение или выберите её заново.'); return; }
      const paths = new Map(list.map((x) => [x.file, x.path] as const));
      const pathOf = (f: File) => paths.get(f) || f.name;
      const all = list.map((x) => x.file);
      const scan = await scanDumps(all, tasks, { pathOf, signal: c.signal, onProgress: (read, total) => setRun({ read, total }) });
      if (c.signal.aborted) return;
      const log = scan.dumps.length ? (await parseLogs(all, pathOf)).find((r) => r.mode === 'pve') || null : null;
      if (!c.signal.aborted) setFound({ scan, log });
    } catch (e: any) {
      if (!c.signal.aborted) setError('Не удалось прочитать логи: ' + (e?.message || e));
    } finally { if (stop.current === c) { stop.current = null; setRun(null); } }
  };

  const isOn = (id: string, preset: boolean) => picked[id] ?? preset;
  const chosen = m ? [...m.earlier.filter((t) => isOn(t.id, false)), ...m.unclear.filter((t) => isOn(t.id, false))] : [];

  const mark = async () => {
    const who = ownerOf(progress.auth); // пока сохраняем, вход может смениться
    if (!who || !chosen.length || !pve || !canAutoApply(progress)) return;
    setSaving(true); setError(null);
    try {
      const { saved, undo } = progress.setMarksUndoable(Object.fromEntries(chosen.map((t) => [t.id, true])));
      if (undo) toast(`Отмечено выполненными: ${chosen.length}`, { undo });
      const lost = await saved;
      if (lost) setError(`Сервер не принял отметок: ${lost} — подробности в панели прогресса.`);
    } catch (e: any) { setError(saveFailText(who, failText(e))); } finally { setSaving(false); }
  };

  const group = (list: Task[], preset: boolean, title: string, note: string) => list.length > 0 && (
    <fieldset className="lw-miss-group">
      <legend>{title} ({list.length})</legend>
      <div className="small muted">{note}</div>
      <div className="lw-miss-all">
        <button type="button" className="btn ghost lw-btn" onClick={() => setPicked((p) => ({ ...p, ...Object.fromEntries(list.map((t) => [t.id, true])) }))}>Выбрать все</button>
        <button type="button" className="btn ghost lw-btn" onClick={() => setPicked((p) => ({ ...p, ...Object.fromEntries(list.map((t) => [t.id, false])) }))}>Снять все</button>
      </div>
      <ul className="lw-miss-list">
        {list.map((t) => (
          <li key={t.id}>
            <label>
              <input type="checkbox" checked={isOn(t.id, preset)} onChange={(e) => { const on = e.target.checked; setPicked((p) => ({ ...p, [t.id]: on })); }} />
              <span>{t.name} <span className="muted">· {t.trader}</span></span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );

  return (
    <div className="lw-miss">
      <div className="lw-row">
        {run
          ? <button type="button" className="btn ghost lw-btn" onClick={() => stop.current?.abort()}>Остановить</button>
          : <button type="button" className="btn ghost lw-btn" disabled={!pve || saving} onClick={search}>Найти квесты без сообщений</button>}
        <span className="lw-text muted" role="status">
          {run ? (run.total ? `Читаю логи: ${mb(run.read)} из ${mb(run.total)}` : 'Читаю логи…')
            : pve ? 'О части квестов игра не пишет сообщений. Поищем их в больших логах output — их бывает на сотни мегабайт, чтение займёт время. Файлы никуда не отправляются.'
            : `Работает только для ${MODE_NAME.pve} — переключите режим вверху страницы.`}
        </span>
      </div>
      {run && run.total > 0 && <progress className="lw-miss-bar" value={run.read} max={run.total} aria-label="Чтение логов" />}
      {error && <div className="alert">{error}</div>}
      {found && pve && found.scan.unread > 0 && <div className="small muted">Не прочитано файлов: {found.scan.unread} (возможно, их сейчас пишет игра).</div>}
      {found && pve && !m && <div className="alert info">Списков квестов в этих логах нет: игра пишет их не после каждого PvE-рейда.</div>}
      {m && (
        <div className="lw-miss-res">
          {m.earlier.length + m.unclear.length > 0 ? (
            <>
              <div className="small">Эти квесты есть в вашем профиле ({day(m.last)}), но сообщений о них в логах нет. <b>Сдан квест или нет, в логах не сказано</b> — сверьтесь с игрой и отметьте сданные.</div>
              {group(m.earlier, false, 'Похоже, сданы раньше', `Были в профиле уже ${day(m.first)}, с тех пор ни одного сообщения, а всё, что нужно до них, сдано. Это догадка: квест мог быть взят до этой даты и до сих пор не сдан.`)}
              {group(m.unclear, false, 'Непонятно: взяты, доступны или сданы', 'Отметьте только те, что точно сданы.')}
              <div>
                <button type="button" className="btn lw-btn" disabled={saving || !chosen.length || !canAutoApply(progress)} onClick={mark}>Отметить выбранные ({chosen.length})</button>
              </div>
            </>
          ) : <div className="alert info">Непонятных квестов нет: всё из профиля на {day(m.last)} уже отмечено или есть в сообщениях.</div>}
          {m.blocked.length > 0 && (
            <details className="small">
              <summary>Не предлагаем: {m.blocked.length} — перед ними есть несданный квест</summary>
              <div className="muted">{m.blocked.map((t) => t.name).join(', ')}</div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
