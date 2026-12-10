// «Статистика рейдов» на «Обзоре»: всё, что честно есть в логах игры (raidStats.ts).
// Исход рейда и убийцу игра в логи не пишет — блок говорит об этом прямо, без догадок.
import { useMemo, type CSSProperties } from 'react';
import type { GameMode } from '../api';
import { locName, readRaids } from '../logimport';
import { fmtDuration, plural, raidStats, raidTime } from '../raidStats';
import { useCountUp } from './useCountUp';

const fmtWhen = (t: number) => new Date(t).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const fmtDay = (t: number) => new Date(t).toLocaleDateString('ru-RU', { weekday: 'short' });
const fmtDate = (t: number) => new Date(t).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });

/** Число набегает; minutes — показывать как длительность */
function Num({ value, minutes }: { value: number; minutes?: boolean }) {
  const v = useCountUp(value);
  return <>{minutes ? fmtDuration(v * 60000) : v}</>;
}

/** Полоса: ширина — доля, рост — r6-fill в raid-stats.css (только без «уменьшить движение») */
const bar = (share: number, i: number): CSSProperties => ({ width: `${Math.max(2, Math.round(share * 100))}%`, ['--i' as string]: i });

export default function RaidStats({ mode }: { mode: GameMode }) {
  const raids = useMemo(() => readRaids(mode), [mode]);
  const s = useMemo(() => raidStats(raids), [raids]);
  const modeLabel = mode === 'pve' ? 'PvE' : 'PvP';

  if (!s.total) return (
    <div className="card ov-block rs">
      <h3>Статистика рейдов</h3>
      <div className="muted small">Пока пусто. Импортируйте логи игры на странице <a className="link" href="#/quests">Квесты</a> —
        здесь появятся рейды по картам и дням и время в рейде ({modeLabel}).</div>
    </div>
  );

  const maxMap = s.byMap[0]?.n || 1;
  const maxDay = Math.max(1, ...s.days.map((d) => d.n));
  const untimed = s.total - s.timed;
  return (
    <div className="card ov-block rs" role="region" aria-label="Статистика рейдов">
      <h3>Статистика рейдов <span className="muted small">· {modeLabel}, по логам игры</span></h3>

      <div className="rs-tiles r6-reveal">
        <div className="rs-tile"><b className="r6-num"><Num value={s.total} /></b><span>{plural(s.total, 'рейд', 'рейда', 'рейдов')} всего</span></div>
        <div className="rs-tile"><b className="r6-num"><Num value={s.week} /></b><span>за 7 дней{s.today ? `, сегодня ${s.today}` : ''}</span></div>
        <div className="rs-tile"><b className="r6-num"><Num value={Math.round(s.totalMs / 60000)} minutes /></b><span>в рейдах всего</span></div>
        <div className="rs-tile"><b className="r6-num"><Num value={Math.round(s.avgMs / 60000)} minutes /></b><span>в среднем за рейд</span></div>
      </div>

      <div className="rs-facts small">
        <span>Дней с рейдами: <b className="r6-num">{s.playDays}</b></span>
        {s.dayStreak > 1 && <span>Подряд: <b className="r6-num">{s.dayStreak}</b> {plural(s.dayStreak, 'день', 'дня', 'дней')}</span>}
        {s.longest && <span>Самый долгий: <b className="r6-num">{fmtDuration(s.longest.ms)}</b> — {locName(s.longest.raid.map)}, {fmtDate(s.longest.raid.t)}</span>}
      </div>

      <div className="rs-cols">
        <section className="rs-sec" aria-label="Рейды за 7 дней">
          <h4>Последние 7 дней</h4>
          <div className="rs-days">
            {s.days.map((d, i) => (
              <div key={d.day} className={`rs-day${d.n ? '' : ' zero'}`} title={`${fmtDate(d.day)}: ${d.n} ${plural(d.n, 'рейд', 'рейда', 'рейдов')}`}>
                <span className="rs-day-n r6-num">{d.n || ''}</span>
                <span className="rs-day-col"><i style={{ height: `${Math.round((d.n / maxDay) * 100)}%`, ['--i' as string]: i } as CSSProperties} /></span>
                <span className="rs-day-l">{fmtDay(d.day)}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="rs-sec" aria-label="Рейды по картам">
          <h4>По картам</h4>
          <ul className="rs-maps">
            {s.byMap.map((m, i) => (
              <li key={m.map}>
                <span className="rs-map-name">{locName(m.map)}</span>
                <span className="rs-map-n r6-num">{m.n}</span>
                <span className="rs-bar" aria-hidden="true"><i style={bar(m.n / maxMap, i)} /></span>
                <span className="rs-map-avg muted">{m.timed ? `~${fmtDuration(m.timeMs / m.timed)}` : ''}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="rs-sec" aria-label="Последние рейды">
        <h4>Последние рейды</h4>
        <ul className="rs-last">
          {raids.slice(0, 6).map((r) => {
            const ms = raidTime(r);
            return (
              <li key={r.id}>
                <span>{locName(r.map)}</span>
                <span className="muted">{fmtWhen(r.t)}</span>
                <span className="r6-num">{ms != null ? fmtDuration(ms) : '—'}</span>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="rs-note small" role="note">
        <b>Выжил или погиб и кто убил — игра в логи не пишет.</b> Поэтому серий «выжил/погиб подряд» и последней смерти здесь нет:
        сайт показывает только то, что есть в файлах игры.
      </div>
      <div className="muted small">
        Хранится только на этом устройстве, обновляется при импорте логов.
        {untimed > 0 && ` Время известно у ${s.timed} из ${s.total}: у старых записей и оборванных логов его нет.`}
      </div>
    </div>
  );
}
