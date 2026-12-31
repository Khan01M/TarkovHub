import { useEffect, useState } from 'react';
import { fetchServerStatus, POLL_MS, sinceText, type ServerStatusData } from '../serverStatus';

// Один опрос на весь сайт: баннер сверху и чипы на страницах берут одни и те же данные
let cur: ServerStatusData | null = null;
const subs = new Set<(d: ServerStatusData | null) => void>();
let timer: number | undefined;
const load = () => fetchServerStatus().then((d) => { cur = d; }).catch(() => { cur = null; }) // тихо: «нет данных»
  .finally(() => subs.forEach((f) => f(cur)));
const start = () => { if (timer === undefined) { load(); timer = window.setInterval(load, POLL_MS); } };
const stop = () => { if (timer !== undefined) { clearInterval(timer); timer = undefined; } };
const onVis = () => { if (document.visibilityState === 'hidden') stop(); else start(); };

export function useServerStatus() {
  const [data, setData] = useState<ServerStatusData | null>(cur);
  useEffect(() => {
    subs.add(setData);
    if (subs.size === 1) { document.addEventListener('visibilitychange', onVis); if (document.visibilityState !== 'hidden') start(); }
    else setData(cur);
    return () => { subs.delete(setData); if (!subs.size) { stop(); document.removeEventListener('visibilitychange', onVis); } };
  }, []);
  return data;
}
const usePoll = useServerStatus;

/** Баннер над страницами, пока у игры техработы или сбой. Скрыть можно до следующего сбоя. */
export function ServerAlert() {
  const data = useServerStatus();
  const g = data?.general;
  const id = g ? `${g.tone}:${g.since ?? ''}` : '';
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('ssHide') || ''; } catch { return ''; } });
  // Всё починили — забываем «скрыто»: без времени начала у следующего сбоя был бы тот же id, и баннер не показался бы
  const recovered = g?.tone === 'ok';
  useEffect(() => {
    if (!recovered) return;
    setHidden('');
    try { localStorage.removeItem('ssHide'); } catch { /* приватный режим */ }
  }, [recovered]);
  if (!g || g.tone === 'ok' || g.tone === 'unknown' || hidden === id) return null;
  const down = data!.services.filter((s) => s.tone !== 'ok').map((s) => s.name.toLowerCase());
  const hide = () => { setHidden(id); try { localStorage.setItem('ssHide', id); } catch { /* приватный режим */ } };
  return (
    <div className={`ss-alert ss-alert-${g.tone}`} role="status">
      <span className={`ss-dot ss-${g.tone}`} aria-hidden="true" />
      <div className="ss-alert-text">
        <b>Серверы Таркова: {g.label.toLowerCase()}</b>{g.since && <> {sinceText(g.since)}</>}.{' '}
        {g.tone === 'maint'
          ? 'Ошибки лаунчера сейчас у всех — чистить и переустанавливать игру не нужно, ждите окончания работ.'
          : 'Возможны ошибки входа и рейдов — проблема на стороне BSG.'}
        {down.length > 0 && <span className="muted"> Затронуто: {down.join(', ')}.</span>}
        {g.message && <span className="muted"> {g.message}</span>}
      </div>
      <button type="button" className="linkbtn ss-alert-x" onClick={hide} aria-label="Скрыть до следующего сбоя">✕</button>
    </div>
  );
}

/** Статус серверов игры: точка + текст, по клику — список сервисов. */
export default function ServerStatus({ compact = false }: { compact?: boolean }) {
  const data = usePoll();
  const [open, setOpen] = useState(false);
  const g = data?.general;
  const head = (
    <button type="button" className="chip ss-head" aria-expanded={open} onClick={() => setOpen((v) => !v)} disabled={!data}
      title="Статус серверов игры">
      <span className={`ss-dot ss-${g?.tone ?? 'unknown'}`} aria-hidden="true" />
      Серверы: <b>{g ? g.label : 'нет данных'}</b>
    </button>
  );
  const list = open && data && (
    <ul className="ss-list small">
      {g?.since && g.tone !== 'ok' && <li className="muted ss-msg">{g.label} {sinceText(g.since)}</li>}
      {g?.message && <li className="muted ss-msg">{g.message}</li>}
      {data.services.map((s) => (
        <li key={s.name}><span className={`ss-dot ss-${s.tone}`} aria-hidden="true" /> <span className="ss-name">{s.name}</span> <span className="muted ss-state">{s.label}</span></li>
      ))}
    </ul>
  );
  return compact
    ? <div className="chips ss-row">{head}{list}</div>
    : <div className="card ss-card">{head}{list}</div>;
}
