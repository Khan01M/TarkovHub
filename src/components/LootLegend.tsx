import { LOOT_CATS, type LootCat } from '../lootCat';

/** Легенда лута: цвет — вид вещи. Нажатие прячет или возвращает этот вид */
export default function LootLegend({ counts, off, toggle, min, setMin }: {
  counts: [LootCat, number][]; off: LootCat[]; toggle: (c: LootCat) => void; min: number; setMin: (v: number) => void;
}) {
  return (
    <div className="loot-legend" role="group" aria-label="Виды лута">
      <select value={String(min)} onChange={(e) => setMin(Number(e.target.value))} aria-label="Цена лута">
        <option value="0">Любая цена</option>
        <option value="100000">от 100 тыс.</option>
        <option value="300000">от 300 тыс.</option>
        <option value="1000000">от 1 млн</option>
      </select>
      {counts.map(([c, n]) => (
        <button key={c} type="button" className={'loot-cat' + (off.includes(c) ? ' off' : '')} aria-pressed={!off.includes(c)} onClick={() => toggle(c)}>
          <i style={{ background: LOOT_CATS[c].color }} />{LOOT_CATS[c].label} <b>{n}</b>
        </button>
      ))}
      <span className="muted small">● на полках и полу, ■ сейфы и ящики. Это места, где лут может появиться, а не ваш текущий рейд.</span>
    </div>
  );
}
