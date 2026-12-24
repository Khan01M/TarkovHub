import type { MapRow } from './shared';
import { plural } from '../PageHeader';

// ---------- Куда идти: три карты, где больше всего открытых квестов ----------
/** rows = null — ещё не посчитали (busy) или посчитать не из чего. Нажатие выбирает карту на всём сайте и ведёт в «Рейд». */
export default function RaidHeader({ rows, busy, goMap }: { rows: MapRow[] | null; busy: boolean; goMap: (map: string) => void }) {
  if (!rows) return busy ? (
    <div className="ux-home-maps" role="status">
      {[0, 1, 2].map((i) => <span key={i} className="skeleton ux-home-map" aria-hidden="true" />)}
      <span className="sr-only">Считаем квесты по картам…</span>
    </div>
  ) : null;
  if (!rows.length) return <p className="ux-home-none">Открытых квестов, привязанных к картам, сейчас нет. Любая карта подойдёт.</p>;
  return (
    <div className="ux-home-maps">
      {rows.slice(0, 3).map((r) => (
        <a key={r.name} className="ux-home-map" href="#/raid" onClick={() => goMap(r.name)}>
          <span className="ux-home-map-name">{r.name}</span>
          <b className="ux-home-map-n">{r.tasks}</b>
          <span className="ux-home-map-cap">{plural(r.tasks, ['квест', 'квеста', 'квестов'])}</span>
        </a>
      ))}
    </div>
  );
}
