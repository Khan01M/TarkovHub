import { useEffect, useRef, useState } from 'react';
import { formatLeft, loadTraderTimers, needsRefresh, refreshTraderTimers, type TraderTimer } from '../traderTimers';

// Точность — до минуты, поэтому тик раз в 30 с; на скрытой вкладке таймер стоит.
const TICK_MS = 30 * 1000;

function useTraderTimers() {
  const [timers, setTimers] = useState<TraderTimer[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const ru = useRef<Record<string, string>>({});
  const lastTry = useRef(0);
  const busy = useRef(false);
  const cur = useRef<TraderTimer[]>([]);

  useEffect(() => {
    let alive = true;
    // Первая загрузка; не удалась (нет сети) — tick повторит её, пока данные не придут
    const first = () => {
      busy.current = true; lastTry.current = Date.now();
      loadTraderTimers()
        .then((r) => { if (!alive) return; ru.current = r.ru; cur.current = r.timers; setTimers(r.timers); })
        .catch(() => { if (alive) setFailed(true); })
        .finally(() => { if (alive) busy.current = false; });
    };
    first();

    const tick = () => {
      const t = Date.now();
      setNow(t);
      if (busy.current || !needsRefresh(cur.current, t, lastTry.current)) return;
      if (!cur.current.length) { first(); return; }
      busy.current = true; lastTry.current = t;
      refreshTraderTimers(ru.current)
        .then((n) => { if (alive && n.length) { cur.current = n; setTimers(n); } })
        .catch(() => { /* оставляем прежние данные */ })
        .finally(() => { if (alive) busy.current = false; });
    };
    let id: number | undefined;
    const start = () => { if (id === undefined) id = window.setInterval(tick, TICK_MS); };
    const stop = () => { if (id !== undefined) { clearInterval(id); id = undefined; } };
    const onVis = () => { if (document.visibilityState === 'hidden') stop(); else { tick(); start(); } };
    if (document.visibilityState !== 'hidden') start();
    document.addEventListener('visibilitychange', onVis);
    return () => { alive = false; stop(); document.removeEventListener('visibilitychange', onVis); };
  }, []);

  return { timers, failed, now };
}

/** Таймеры обновления ассортимента торговцев. compact — строка-чипы, иначе карточка. */
export default function TraderTimers({ compact = false }: { compact?: boolean }) {
  const { timers, failed, now } = useTraderTimers();
  if (!timers) return failed ? <p className="muted small tt-empty">Время обновления торговцев: нет данных.</p> : null;
  if (!timers.length) return <p className="muted small tt-empty">Время обновления торговцев: нет данных.</p>;

  if (compact) {
    return (
      <div className="chips tt-row" aria-label="До обновления ассортимента торговцев">
        {timers.map((t) => <span key={t.id} className="chip tt-chip" title="До обновления ассортимента">{t.name}: <b>{formatLeft(t.resetAt, now)}</b></span>)}
      </div>
    );
  }
  return (
    <div className="card tt-card">
      <div className="title">Обновление ассортимента торговцев</div>
      <ul className="tt-list">
        {timers.map((t) => (
          <li key={t.id} className="small"><span>{t.name}</span> <b className={t.resetAt <= now ? 'muted' : ''}>{formatLeft(t.resetAt, now)}</b></li>
        ))}
      </ul>
    </div>
  );
}
