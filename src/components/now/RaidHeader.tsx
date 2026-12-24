import type { ReactNode } from 'react';
import type { MapRow } from './shared';

// ---------- Шапка рейда: куда идти и что взять ----------
const scrollToBlock = (id: string) => document.getElementById(id)?.scrollIntoView({ block: 'start',
  behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
const toRaidItems = () => scrollToBlock('ov-raid');
const toCurrent = () => scrollToBlock('ov-current');

export default function RaidHeader({ rows, busy, goMap, levelInput }: { rows: MapRow[] | null; busy: boolean; goMap: (map: string) => void; levelInput: ReactNode }) {
  return (
    <div className="card ov-raidhead">
      <div className="ov-raidhead-row">
        <span className="ov-raidhead-label">Куда идти</span>
        {rows && rows.length > 0 && rows.slice(0, 3).map((r) => (
          <a key={r.name} href="#/maps" className="ov-mapchip" onClick={() => goMap(r.name)} title={`${r.name}: текущих заданий — ${r.tasks}. Откроется схема с точками заданий`}>
            {r.name} <b>{r.tasks}</b>
          </a>
        ))}
        {rows && rows.length === 0 && <span className="muted small">нет заданий, привязанных к картам</span>}
        {!rows && busy && <span className="muted small">считаем…</span>}
      </div>
      <div className="ov-raidhead-row">
        <button className="btn small ov-raidhead-go" onClick={toRaidItems} disabled={!rows}>Что взять в рейд ↓</button>
        <button className="btn small ov-raidhead-go" onClick={toCurrent} disabled={!rows}>Задания ↓</button>
        {levelInput}
      </div>
    </div>
  );
}
