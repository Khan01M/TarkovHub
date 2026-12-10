import { useEffect, useState } from 'react';
import { fetchServerStatus, POLL_MS, type ServerStatusData } from '../serverStatus';

function usePoll() {
  const [data, setData] = useState<ServerStatusData | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => fetchServerStatus().then((d) => alive && setData(d)).catch(() => alive && setData(null)); // тихо: «нет данных»
    load();
    let id: number | undefined;
    const start = () => { if (id === undefined) id = window.setInterval(load, POLL_MS); };
    const stop = () => { if (id !== undefined) { clearInterval(id); id = undefined; } };
    const onVis = () => { if (document.visibilityState === 'hidden') stop(); else { load(); start(); } };
    if (document.visibilityState !== 'hidden') start();
    document.addEventListener('visibilitychange', onVis);
    return () => { alive = false; stop(); document.removeEventListener('visibilitychange', onVis); };
  }, []);
  return data;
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
