import { useState } from 'react';
import type { MapRow } from './shared';

// ---------- Приоритет карт ----------
// Топ-3 уже в «Куда идти», поэтому полный список свёрнут: на телефоне закрыт, на ПК открыт
const wide = () => !window.matchMedia?.('(max-width: 640px)').matches;
export default function MapPriority({ rows, goMap }: { rows: MapRow[]; goMap: (map: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.tasks));
  const [open] = useState(wide);
  return (
    <details className="card ov-block ov-allmaps" open={open}>
      <summary><b>Все карты по заданиям</b> <span className="muted small">· {rows.length}</span></summary>
      <p className="muted small">Где больше всего ваших текущих заданий.</p>
      {rows.length === 0 && <div className="muted small">Нет заданий, привязанных к картам.</div>}
      {rows.map((r, i) => (
        <a key={r.name} href={`#/maps`} onClick={() => goMap(r.name)} className="prio-row">
          <span className="prio-n">{i + 1}</span>
          <span className="grow">{r.name}</span>
          <span className="prio-bar"><i style={{ width: `${(r.tasks / max) * 100}%` }} /></span>
          <b>{r.tasks}</b><span className="muted small"> зад.</span>
        </a>
      ))}
      {rows.length > 0 && <p className="muted small">Нажмите на карту — откроется схема с точками заданий.</p>}
    </details>
  );
}
