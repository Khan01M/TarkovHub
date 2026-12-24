// Крафты станции: по уровням, каждая строка раскрывается в составляющие, условия и расчёт выгоды.
import { useMemo, useState } from 'react';
import { norm, Img } from '../../ui';
import { num, rub } from '../../api';
import type { Craft, Item, Station } from '../../api';
import { stationCrafts } from '../../crafts';
import type { CraftPart, CraftView } from '../../crafts';
import type { Player } from '../../traderStock';
import RefEmpty from '../RefEmpty';
import MoreButton from '../MoreButton';
import { Fold, ItemTile, Reqs, Seg, Status } from '../kit';
import { accessReqs } from './data';
import { hours } from './view';

const STEP = 30;
/** Деньги со знаком: в «выгоде» важно, плюс это или минус */
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${num(Math.abs(n))} ₽`;

export default function Crafts({ station, crafts, list, items, player, onItem }: {
  station: Station; crafts: Craft[]; list: Item[]; items: Record<string, Item>; player: Player; onItem: (it: Item) => void;
}) {
  const groups = useMemo(() => stationCrafts(station, { crafts, items: list }, player), [station, crafts, list, player]);
  const all = groups.flatMap((g) => g.crafts), ready = all.filter((c) => c.status === 'available').length;
  const [only, setOnly] = useState<'ready' | 'all'>(ready ? 'ready' : 'all');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(STEP);
  const nq = norm(q);
  const match = (c: CraftView) => {
    const names = [c.craft.product.id, ...c.craft.items.map((i) => i.id)].map((id) => items[id]);
    return names.some((it) => it && (norm(it.name).includes(nq) || norm(it.shortName || '').includes(nq)));
  };
  const shown = groups.map((g) => ({ ...g, crafts: g.crafts.filter((c) => (only === 'all' || c.status === 'available') && (!nq || match(c))) })).filter((g) => g.crafts.length);
  const total = shown.reduce((a, g) => a + g.crafts.length, 0);
  let left = nq ? Infinity : limit;

  return (
    <>
      <div className="k-row">
        <Seg label="Какие крафты показать" value={only} onChange={(v) => { setOnly(v); setLimit(STEP); }}
          items={[['ready', <>Доступны <span className="k-num">{ready}</span></>], ['all', <>Все <span className="k-num">{all.length}</span></>]]} />
        {all.length > 8 && <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Что сделать или из чего" aria-label="Поиск по крафтам" />}
      </div>
      {total === 0 && (nq
        ? <RefEmpty text="Такого крафта нет" hint={only === 'ready' ? 'Среди доступных не нашлось. Попробуйте среди всех.' : 'Попробуйте другое название.'} onReset={() => { setQ(''); setOnly('all'); }} resetLabel="Показать все крафты" />
        : <RefEmpty text="Доступных крафтов пока нет" hint="Постройте станцию или следующий уровень." onReset={() => setOnly('all')} resetLabel="Показать все крафты" />)}
      {shown.map((g) => {
        const part = g.crafts.slice(0, Math.max(0, left)); left -= g.crafts.length;
        if (!part.length) return null;
        return (
          <section key={g.level} className="cr-level">
            <h4>Уровень {g.level}{!g.built && <Status kind="locked">не построен</Status>}</h4>
            {part.map((c) => <CraftRow key={c.craft.id} c={c} items={items} player={player} onItem={onItem} />)}
          </section>
        );
      })}
      {!nq && <MoreButton shown={Math.min(limit, total)} total={total} step={STEP} onMore={() => setLimit(limit + STEP)} />}
      {total > 0 && <p className="k-note">Выгода посчитана по ценам покупки и лучшей продаже с учётом комиссии барахолки. Топливо не учтено.</p>}
    </>
  );
}

function CraftRow({ c, items, player, onItem }: { c: CraftView; items: Record<string, Item>; player: Player; onItem: (it: Item) => void }) {
  const out = items[c.craft.product.id];
  const tiles = (list: CraftPart[]) => (
    <div className="k-items">
      {list.map((p) => <ItemTile key={p.id} item={items[p.id]} count={`${num(p.count, 2)} шт.`} tag={p.total != null ? <span>{rub(p.total)}</span> : undefined} onClick={items[p.id] && (() => onItem(items[p.id]))} />)}
    </div>
  );
  return (
    <Fold head={<>
      <Img src={out?.iconLink} alt="" size={40} />
      <span className="k-grow">
        <span className="cr-name">{out?.name || 'Предмет'}{c.craft.product.count > 1 && <b className="k-num"> × {num(c.craft.product.count)}</b>}</span>
        <span className="cr-meta">
          <span>{c.approx ? 'время зависит от видеокарт' : hours(c.craft.duration)}</span>
          {c.profit != null && <span className={c.profit >= 0 ? 'plus' : 'minus'}>{signed(c.profit)}</span>}
          {c.status === 'quest' && <Status kind="locked">нужен квест</Status>}
          {c.status === 'unknown' && <Status kind="unsure">проверьте условия</Status>}
        </span>
      </span>
    </>}>
      {c.status !== 'available' && <Reqs list={accessReqs(c.reqs, player)} />}
      {c.items.length > 0 && <><h5>Нужно</h5>{tiles(c.items)}</>}
      {c.craft.questItems.length > 0 && <><h5>Квестовые предметы</h5><p className="k-note">{c.craft.questItems.map((x) => `${x.name}${x.count > 1 ? ` × ${x.count}` : ''}`).join(', ')}</p></>}
      {c.tools.length > 0 && <><h5>Инструменты, вернутся после крафта</h5>{tiles(c.tools)}</>}
      {c.approx === 'bitcoin'
        ? <p className="k-note">Скорость зависит от числа видеокарт в ферме, поэтому время и выгоду сайт не считает. Биткоин продаётся за {rub(c.revenue)}.</p>
        : <dl className="k-sums">
            <div><dt>Составляющие</dt><dd>{rub(c.cost)}</dd></div>
            <div><dt>Продажа</dt><dd>{rub(c.revenue)}</dd></div>
            {c.profit != null && <div><dt>Выгода</dt><dd className={c.profit >= 0 ? 'plus' : 'minus'}>{signed(c.profit)}</dd></div>}
            {c.profitPerHour != null && <div><dt>За час</dt><dd className={c.profitPerHour >= 0 ? 'plus' : 'minus'}>{signed(c.profitPerHour)}</dd></div>}
          </dl>}
      {out && <button type="button" className="btn ghost small" onClick={() => onItem(out)}>Цены и где взять</button>}
    </Fold>
  );
}
