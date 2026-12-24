// Список «что не продавать» — один на раздел «Нужное» и на вкладку убежища «Для стройки»: сводка, поиск, фильтры,
// строки со счётчиком «есть». Срез готовит страница (computeKeepList + viewRows), остаток считает keepList.ts.
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Search, norm, Img } from '../ui';
import { num, rub } from '../api';
import type { Item } from '../api';
import { MONEY } from '../needs';
import { assignHave, purposeLabel, rowLeft, rowPrice, rowWhen, sortRows, summarizeRows } from '../keepList';
import type { HaveMap, KeepRow, KeepSort, KeepUse, KeepWhen } from '../keepList';
import { Status } from './kit';
import { plural } from './PageHeader';
import RefEmpty from './RefEmpty';
import MoreButton from './MoreButton';
import { toast } from './Toast';
import { CheckIcon } from '../icons';
import type { Codec } from '../storage';

const SORTS: [KeepSort, string][] = [
  ['now', 'Сначала нужное сейчас'], ['uses', 'Нужны в большем числе мест'], ['count', 'Больше осталось собрать'],
  ['price', 'Дороже собрать'], ['name', 'По названию'],
];
export const SORT_C: Codec<KeepSort> = { dec: (r) => (SORTS.some(([v]) => v === r) ? (r as KeepSort) : undefined), enc: (v) => v };
const PAGE = 40;
/** Сколько вариантов «любой из» показывать сразу */
const VARIANTS = 12;
const HEAD: Record<KeepWhen, string> = { now: 'Нужно сейчас', later: 'Понадобится позже', got: 'Собрано' };
export const FIR_NOTE = '«Найдено в рейде» значит, что предмет засчитают только с такой отметкой. Купленный на барахолке не подойдёт.';

/** Цена за штуку — как на «Барахолке»: средняя за сутки, иначе последняя */
const fleaPrice = (it?: Item) => (it ? it.avg24hPrice || it.lastLowPrice || 0 : 0);

/** Большие суммы — коротко: «134 млн» */
const short = (v: number) => (v >= 1e6 ? `${(v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: v >= 1e7 ? 0 : 1 })} млн` : num(v));

type Props = {
  rows: KeepRow[];
  /** Что посчитано: «убежище, следующий уровень» */
  slice: string;
  money?: Record<string, number>;
  byId: Record<string, Item>;
  have: HaveMap;
  setHave: (id: string, n: number) => void;
  onItem: (it: Item) => void;
  q: string; setQ: (v: string) => void;
  sort: KeepSort; setSort: (v: KeepSort) => void;
  hideGot: boolean; setHideGot: (v: boolean) => void;
  /** Свои фильтры страницы и сколько из них включено */
  filters?: ReactNode; active?: number; onReset?: () => void;
  /** Что показать, если в срезе нет ни одного предмета */
  empty: ReactNode;
};

export default function KeepRows(p: Props) {
  const { rows, byId, have, q, sort, hideGot } = p;
  const [limit, setLimit] = useState(PAGE);
  const [showFilters, setShowFilters] = useState(false);
  const panel = useId();
  const got = useMemo(() => assignHave(rows, have), [rows, have]);
  const price = (id: string) => fleaPrice(byId[id]);
  const nameOf = (id: string) => byId[id]?.name || id;

  // Порядок и «скрыть собранное» считаются по запасу на момент открытия или смены фильтра: иначе строка
  // уезжала бы из-под пальца, пока игрок нажимает «+»
  const list = useMemo(() => {
    const nq = norm(q);
    const hit = (r: KeepRow) => r.items.some((id) => norm(nameOf(id)).includes(nq) || norm(byId[id]?.shortName || '').includes(nq))
      || r.uses.some((u) => norm(purposeLabel(u)).includes(nq));
    const seen = rows.filter((r) => (!nq || hit(r)) && (!hideGot || rowLeft(r, got) > 0));
    return sortRows(seen, sort, (r) => nameOf(r.items[0]), price, got).map((row) => ({ row, when: rowWhen(row, got) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, byId, q, sort, hideGot]);

  const sum = summarizeRows(list.map((x) => x.row), price, got);
  const moneyText = q ? '' : Object.entries(p.money || {}).map(([id, v]) => `${short(v)} ${MONEY[id]}`).join(', ');
  const shown = q ? list : list.slice(0, limit);
  const heads = sort === 'now' && new Set(list.map((x) => x.when)).size > 1;
  const active = (p.active || 0) + (hideGot ? 1 : 0);
  const reset = () => { p.setQ(''); p.setHideGot(false); p.onReset?.(); };

  return (
    <div className="ux-needs">
      <div className="ux-needs-tools">
        <Search value={q} onChange={p.setQ} placeholder="Предмет, квест или модуль…" />
        <button type="button" className="ux-needs-filt" aria-expanded={showFilters} aria-controls={panel} onClick={() => setShowFilters(!showFilters)}>
          Фильтры{active > 0 && <> <b className="k-num">{active}</b><span className="k-sr"> включено</span></>}
        </button>
      </div>
      {showFilters && (
        <div className="ux-needs-panel" id={panel}>
          <label className="ux-needs-sort">Порядок
            <select value={sort} onChange={(e) => p.setSort(e.target.value as KeepSort)}>
              {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          {p.filters}
          <label className="k-check"><input type="checkbox" checked={hideGot} onChange={(e) => p.setHideGot(e.target.checked)} />Скрыть собранное</label>
        </div>
      )}
      {rows.length > 0 && (
        <p className="ux-needs-sum" data-kinds={sum.rows} data-pieces={sum.pieces}>
          {q && 'Найдено: '}<b className="k-num">{num(sum.rows)}</b> {plural(sum.rows, ['вид', 'вида', 'видов'])}, осталось <b className="k-num">{num(sum.pieces)}</b> шт.
          <span>{p.slice[0].toUpperCase() + p.slice.slice(1)}</span>
          {(sum.cost > 0 || moneyText) && <span>{sum.cost > 0 && <>На барахолке около {short(sum.cost)} ₽</>}{sum.cost > 0 && moneyText ? ', ещё внести ' : moneyText && 'Внести '}{moneyText}</span>}
        </p>
      )}
      <div className="ux-needs-list">
        {shown.map(({ row, when }, i) => (
          <div key={row.key} className="ux-needs-cell">
            {heads && when !== shown[i - 1]?.when && <h2 className="ux-needs-h">{HEAD[when]}</h2>}
            <Row row={row} got={got} byId={byId} have={have} setHave={p.setHave} onItem={p.onItem} price={rowPrice(row, price)} />
          </div>
        ))}
      </div>
      <MoreButton shown={shown.length} total={list.length} step={PAGE} onMore={() => setLimit(limit + PAGE)} />
      {rows.length === 0 ? p.empty : list.length === 0 && (hideGot && !q
        ? <RefEmpty icon={<CheckIcon />} text="Всё собрано" hint="Собранные предметы скрыты." onReset={() => p.setHideGot(false)} resetLabel="Показать собранное" />
        : <RefEmpty text="Ничего не найдено" hint="Попробуйте другое название предмета, квеста или модуля." onReset={reset} />)}
    </div>
  );
}

/** «есть»: − число + */
function Step({ id, name, have, setHave }: { id: string; name: string; have: HaveMap; setHave: Props['setHave'] }) {
  const n = have[id] || 0;
  return (
    <span className="k-step ux-needs-step" role="group" aria-label={`${name}: сколько есть`}>
      <button type="button" onClick={() => setHave(id, n - 1)} disabled={n <= 0} aria-label={`${name}: на один меньше`}>−</button>
      <input inputMode="numeric" value={n} onFocus={(e) => e.target.select()} onChange={(e) => setHave(id, Number(e.target.value.replace(/\D/g, '')) || 0)} aria-label={`${name}: сколько есть`} />
      <button type="button" onClick={() => setHave(id, n + 1)} aria-label={`${name}: на один больше`}>+</button>
    </span>
  );
}

function Row({ row, got, byId, have, setHave, onItem, price }: {
  row: KeepRow; got: Record<string, number>; price: number;
} & Pick<Props, 'byId' | 'have' | 'setHave' | 'onItem'>) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const body = useId();
  const group = row.items.length > 1;
  const id = row.items[0], it = byId[id];
  const name = it?.name || id;
  // У жетонов и карт краткие имена повторяются
  const shorts = [...new Set(row.items.map((x) => byId[x]?.shortName || byId[x]?.name || x))];
  const left = rowLeft(row, got);
  const fill = () => {
    const was = have[id] || 0;
    setHave(id, row.total);
    toast(`Собрано: ${name}`, { undo: () => setHave(id, was) });
  };
  return (
    <div className={`ux-needs-row${left === 0 ? ' got' : ''}`} data-key={row.key}>
      <div className="ux-needs-main">
        {group ? (
          <span className="ux-needs-img many" aria-hidden="true">{row.items.slice(0, 4).map((x) => <Img key={x} src={byId[x]?.iconLink} alt="" letter={byId[x]?.name} size={22} />)}</span>
        ) : (
          <button type="button" className="ux-needs-img" tabIndex={-1} aria-hidden="true" onClick={() => it && onItem(it)}><Img src={it?.iconLink} alt="" letter={name} size={44} /></button>
        )}
        <div className="ux-needs-info">
          {group
            ? <span className="ux-needs-name">Любой из {row.items.length}: {shorts.slice(0, 3).join(', ')}{shorts.length > 3 && ' и другие'}</span>
            : <button type="button" className="ux-needs-name" onClick={() => it && onItem(it)}>{name}</button>}
          <span className="ux-needs-meta">
            {left === 0 ? <Status kind="done">Собрано, нужно {num(row.total)}</Status>
              : <span>Осталось <b className="k-num">{num(left)}</b> из {num(row.total)}</span>}
            {row.fir > 0 && <span className="ux-needs-fir" title={FIR_NOTE}>{row.fir === row.total ? 'Найдено в рейде' : `Найдено в рейде: ${num(row.fir)} шт.`}</span>}
          </span>
        </div>
        {left > 0 && price > 0 && <span className="ux-needs-price" title="Столько стоит докупить остаток на барахолке">{group && 'от '}{rub(price * left)}</span>}
        <div className="ux-needs-acts">
          <button type="button" className="ux-needs-why" aria-expanded={open} aria-controls={body} onClick={() => setOpen(!open)}>
            {group ? 'Варианты и цель' : 'На что нужен'}<svg className="k-chev" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 6L8 11L13 6" /></svg>
          </button>
          {!group && <Step id={id} name={name} have={have} setHave={setHave} />}
        </div>
      </div>
      {open && (
        <div className="ux-needs-more" id={body}>
          <ul className="ux-needs-uses">
            {row.uses.map((u, i) => <Use key={i} u={u} />)}
          </ul>
          {price > 0 ? <p className="k-note">На барахолке {group && 'от '}{rub(price)} за штуку{left > 0 && <>, остаток {group && 'от '}{rub(price * left)}</>}.</p>
            : <p className="k-note">На барахолке не продаётся.</p>}
          {!group && left > 0 && <button type="button" className="btn ghost ux-needs-fill" onClick={fill}>Отметить, что собрано всё</button>}
          {group && (
            <ul className="ux-needs-vars">
              {(all ? row.items : row.items.slice(0, VARIANTS)).map((x) => {
                const v = byId[x], vn = v?.name || x;
                return (
                  <li key={x}>
                    <Img src={v?.iconLink} alt="" letter={vn} size={32} />
                    <button type="button" className="ux-needs-name" onClick={() => v && onItem(v)}>{vn}</button>
                    <Step id={x} name={vn} have={have} setHave={setHave} />
                  </li>
                );
              })}
            </ul>
          )}
          {group && !all && row.items.length > VARIANTS && <button type="button" className="btn ghost ux-needs-fill" onClick={() => setAll(true)}>Показать все варианты: {row.items.length}</button>}
        </div>
      )}
    </div>
  );
}

function Use({ u }: { u: KeepUse }) {
  const tags = [u.now && (u.kind === 'quest' ? 'квест открыт' : 'следующий уровень'), u.kappa && 'для Каппы', u.fir && 'найдено в рейде'].filter(Boolean);
  return (
    <li>
      <span>{u.kind === 'quest' ? 'Квест' : 'Убежище'}: {purposeLabel(u)}{tags.length > 0 && <small>{tags.join(', ')}</small>}</span>
      <b className="k-num">{num(u.count)} шт.</b>
    </li>
  );
}
