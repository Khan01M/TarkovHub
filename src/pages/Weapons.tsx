import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { useData, State, Search, norm, Img } from '../ui';
import { rub, num, loadItems } from '../api';
import type { Item } from '../api';
import ItemModal, { rowImage, buyPrice, useLazyNeeds } from '../components/ItemModal';
import RefEmpty from '../components/RefEmpty';
import ResetFilters from '../components/ResetFilters';
import MoreButton from '../components/MoreButton';
import { useSession, useStored, K } from '../storage';
import { oneOf } from '../viewState';
import PageHeader from '../components/PageHeader';
import { GUN_STEP, PHONE_Q, gunsVisible, nameHasCaliber } from '../gunList';
import { penClass, piercesClass, PEN_CHIPS, penChipTitle } from '../ammoPen';
import type { PenChip } from '../ammoPen';


// "Caliber556x45NATO" → "5.56x45 NATO"
export function caliberName(c?: string) {
  if (!c) return '—';
  const s = c.replace(/^Caliber/, '');
  if (s === '366TKM') return '.366 ТКМ';
  const m = s.match(/^(\d+)x(\d+)(.*)$/);
  if (m) {
    const special: Record<string, string> = { '127': '12.7', '46': '4.6', '57': '5.7', '86': '8.6', '68': '6.8', '93': '9.3', '1143': '11.43' };
    const d = special[m[1]] || (m[1].length === 3 ? `${m[1][0]}.${m[1].slice(1)}` : m[1]);
    return `${d}x${m[2]}${m[3] ? ' ' + m[3] : ''}`;
  }
  return s.replace(/^(\d+)g$/, '$1 калибр');
}

// Класс брони по пробитию — в ammoPen.ts (чистая логика с тестами); отсюда его берёт и окно предмета
export { penClass };

/** Цветная шкала: какой класс брони патрон пробивает с хорошим шансом */
export function PenLegend() {
  return (
    <div className="ref-pen-legend small" role="group" aria-label="Цвет пробития — класс брони">
      <span className="muted">С хорошим шансом пробивает класс брони:</span>
      {[1, 2, 3, 4, 5, 6].map((c) => <span key={c} className={`pen pen${c}`} title={`Пробитие ${c * 10}+ — с хорошим шансом пробивает броню ${c} класса; чем больше запас, тем надёжнее`}>{c}</span>)}
    </div>
  );
}

const TAB_C = oneOf(['guns', 'ammo'] as const);
const GUN_SORT_C = oneOf<string>(['recoil', 'ergo', 'rate', 'price']);
const AMMO_SORT_C = oneOf<string>(['pen', 'dmg', 'armor', 'price']);
const PEN_C = oneOf<PenChip>(['', ...PEN_CHIPS]);
// Вкладка «Патроны» хранит поиск, калибр и сортировку отдельно: у патронов свои названия и свои сортировки
const AMMO = { q: K.weapons.q + ':ammo', cal: K.weapons.cal + ':ammo', sort: K.weapons.sort + ':ammo', pen: K.weapons.cal + ':ammo:pen' };

export default function Weapons() {
  // По умолчанию — «Патроны»: частый вопрос «чем пробить броню»; стволы ищутся и глобальным поиском.
  // Выбранная вкладка помнится в sessionStorage, как раньше.
  const [tab, setTab] = useSession(K.weapons.tab, 'ammo', TAB_C);
  return (
    <section className="ref-page wp-page">
      <PageHeader route="weapons" title="Оружие и патроны" sub="Характеристики стволов и какой патрон пробьёт броню противника." />
      <div className="tabs wp-tabs" data-tab={tab}>
        <button className={tab === 'guns' ? 'on' : ''} onClick={() => setTab('guns')}>Оружие</button>
        <button className={tab === 'ammo' ? 'on' : ''} onClick={() => setTab('ammo')}>Патроны</button>
      </div>
      {tab === 'guns' ? <Guns /> : <Ammo />}
    </section>
  );
}

function Guns() {
  const { data, error, loading } = useData(loadItems);
  const [q, setQ] = useSession(K.weapons.q, '');
  const [calRaw, setCal] = useSession(K.weapons.cal, '');
  const [sort, setSort] = useStored(K.weapons.sort, 'recoil', GUN_SORT_C);
  const [open, setOpen] = useState<Item | null>(null);
  const lazy = useLazyNeeds(!!open);
  const [phone] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE_Q).matches);
  const calibers = useMemo(() => Array.from(new Set((data?.items || []).map((g: any) => g.gun?.caliber).filter(Boolean))).sort() as string[], [data]);
  // Сохранённый калибр, которого больше нет в данных, не должен молча прятать весь список
  const cal = data && calRaw && !calibers.includes(calRaw) ? '' : calRaw;
  const guns = useMemo(() => {
    const nq = norm(q);
    const list = (data?.items || []).filter((g: any) => g.gun?.caliber &&
      (!cal || g.gun.caliber === cal) && (!nq || norm(g.name).includes(nq) || norm(g.shortName).includes(nq)));
    const by: Record<string, (a: any, b: any) => number> = {
      recoil: (a, b) => (a.gun.recoilVertical || 0) - (b.gun.recoilVertical || 0),
      ergo: (a, b) => (b.gun.ergonomics || 0) - (a.gun.ergonomics || 0),
      rate: (a, b) => (b.gun.fireRate || 0) - (a.gun.fireRate || 0),
      price: (a, b) => (buyPrice(a) || 9e9) - (buyPrice(b) || 9e9),
    };
    return list.sort(by[sort]);
  }, [data, q, cal, sort]);
  // Лимит «Показать ещё» привязан к поиску, калибру и сортировке: сменили что-то — снова первые GUN_STEP
  // (вкладка «Патроны» размонтирует список — при возврате лимит тоже сначала)
  const limitKey = `${q}|${cal}|${sort}`;
  const [lim, setLim] = useState({ key: limitKey, n: GUN_STEP });
  const limit = lim.key === limitKey ? lim.n : GUN_STEP;
  const shown = gunsVisible(guns.length, { phone, filtered: !!(q || cal), limit });
  // Шкалы под цифрами: место ствола среди всех стволов (не только найденных), длиннее — лучше
  const range = useMemo(() => {
    const all = (data?.items || []).filter((g: any) => g.gun?.caliber).map((g: any) => g.gun);
    const max = (f: (p: any) => number) => Math.max(1, ...all.map((p: any) => f(p) || 0));
    const rvs = all.map((p: any) => p.recoilVertical || 0).filter((v: number) => v > 0);
    return { rvMin: rvs.length ? Math.min(...rvs) : 0, rvMax: max((p) => p.recoilVertical), ergo: max((p) => p.ergonomics), rate: max((p) => p.fireRate) };
  }, [data]);
  const recoilFill = (rv: number) => (rv ? 1 - (rv - range.rvMin) / Math.max(1, range.rvMax - range.rvMin) * 0.92 : 0);

  return (
    <>
      <div className="toolbar">
        <Search value={q} onChange={setQ} placeholder="АК-74М, M4A1, MP-153…" />
        <select value={cal} onChange={(e) => setCal(e.target.value)} aria-label="Калибр" title="Калибр">
          <option value="">Все калибры</option>
          {calibers.map((c) => <option key={c} value={c}>{caliberName(c)}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Сортировка" title="Сортировка">
          <option value="recoil">Меньше отдача</option>
          <option value="ergo">Больше эргономика</option>
          <option value="rate">Скорострельные</option>
          <option value="price">Дешёвые</option>
        </select>
      </div>
      <details className="ref-legend">
        <summary>Что значат цифры</summary>
        <ul>
          <li><b>Отдача 42/246</b> — вертикальная / горизонтальная. Меньше — легче попасть очередью.</li>
          <li><b>Эрго</b> (эргономика) — насколько быстро целиться и как долго можно держать прицел. Больше — лучше.</li>
          <li><b>Выстр./мин</b> — скорострельность.</li>
          <li><b>Полоска под цифрой</b> — место среди всех стволов: чем длиннее, тем лучше (у отдачи длиннее — значит, отдача меньше).</li>
          <li><b>Цена</b> — дешевле всего купить: на барахолке или у торговца. Цифры — для базовой сборки; обвес их меняет.</li>
        </ul>
      </details>
      <State loading={loading} error={error} />
      {data && guns.length > 0 && <div className="muted small">Найдено: {guns.length} · нажмите на оружие, чтобы открыть карточку</div>}
      {data && guns.length > 0 && (q || cal) && <ResetFilters onClick={() => { setQ(''); setCal(''); }} />}
      {data && guns.length === 0 && (
        <RefEmpty text="Такого оружия не нашлось" hint="Попробуйте часть названия (например, «АК» или «M4») и «Все калибры»."
          onReset={() => { setQ(''); setCal(''); }} />
      )}
      <div className="glist wp-list" key={`${cal}|${sort}`}>
        {guns.slice(0, shown).map((g: any) => {
          const p = g.gun;
          const price = buyPrice(g);
          return (
            <button key={g.id} className="grow-row card wp-row" onClick={() => setOpen(g)}>
              <div className="gimg"><GunThumb it={g} /></div>
              <div className="ginfo">
                <div className="title">{g.name}</div>
                <div className="gmeta">
                  <span className="tag" title="Калибр">{caliberName(p.caliber)}</span>
                </div>
              </div>
              <div className="wp-stats">
                <span className="wp-stat" title="Отдача: вертикальная / горизонтальная. Меньше — лучше"><b>{num(p.recoilVertical)}<small>/{num(p.recoilHorizontal)}</small></b><span>отдача</span><Gauge v={recoilFill(p.recoilVertical)} /></span>
                <span className="wp-stat" title="Эргономика: больше — лучше"><b>{num(p.ergonomics)}</b><span>эрго</span><Gauge v={(p.ergonomics || 0) / range.ergo} /></span>
                <span className="wp-stat" title="Скорострельность, выстрелов в минуту"><b>{num(p.fireRate)}</b><span>выстр./мин</span><Gauge v={(p.fireRate || 0) / range.rate} /></span>
              </div>
              <div className="wp-mini">
                <span>отдача <b>{num(p.recoilVertical)}/{num(p.recoilHorizontal)}</b></span> · <span>эрго <b>{num(p.ergonomics)}</b></span> · <span><b>{num(p.fireRate)}</b>/мин</span>
                {!nameHasCaliber(g.name) && <> · <span className="wp-cal" title="Калибр">{caliberName(p.caliber)}</span></>}
              </div>
              <div className="gprice" title="Дешевле всего купить">{price ? <><span className="ref-cap wp-buy">купить</span>{rub(price)}</> : <span className="ref-cap">не продаётся</span>}</div>
            </button>
          );
        })}
      </div>
      <MoreButton shown={shown} total={guns.length} step={GUN_STEP} onMore={() => setLim({ key: limitKey, n: limit + GUN_STEP })} />
      {lazy.loader}
      {open && <ItemModal item={open} allItems={data?.items} needs={lazy.needs} onClose={() => setOpen(null)} onOpen={setOpen} />}
    </>
  );
}

// Шкала под цифрой (0…1): только вид, растёт от нуля при появлении строки
function Gauge({ v }: { v: number }) {
  const f = Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
  return <i className="wp-gauge" aria-hidden="true"><i style={{ '--v': f.toFixed(3) } as CSSProperties} /></i>;
}

// Сборка целиком на прозрачном фоне; не загрузилась — иконка предмета; нет и её — заглушка с буквой
function GunThumb({ it }: { it: Item }) {
  const src = rowImage(it);
  return <Img src={src} fallback={src !== it.iconLink ? it.iconLink : undefined} alt="" letter={it.shortName || it.name} size={170} height={68} fill />;
}

function Ammo() {
  const { data, error, loading } = useData(loadItems);
  const [calRaw, setCal] = useSession(AMMO.cal, '');
  const [q, setQ] = useSession(AMMO.q, '');
  const [sort, setSort] = useStored(AMMO.sort, 'pen', AMMO_SORT_C);
  const [pen, setPen] = useSession<PenChip>(AMMO.pen, '', PEN_C);
  const [open, setOpen] = useState<Item | null>(null);
  const lazy = useLazyNeeds(!!open);
  const reset = () => { setQ(''); setCal(''); setPen(''); };
  const ammo = useMemo(() => (data?.items || []).filter((i: any) => i.ammo).map((i: any) => ({ ...i.ammo, item: i, price: buyPrice(i) })), [data]);
  const calibers = useMemo(() => Array.from(new Set(ammo.map((a: any) => a.caliber).filter(Boolean))).sort() as string[], [ammo]);
  const cal = data && calRaw && !calibers.includes(calRaw) ? '' : calRaw;
  const list = useMemo(() => {
    const nq = norm(q);
    const by: Record<string, (a: any, b: any) => number> = {
      pen: (a, b) => b.penetrationPower - a.penetrationPower,
      dmg: (a, b) => b.damage * b.projectileCount - a.damage * a.projectileCount,
      armor: (a, b) => b.armorDamage - a.armorDamage,
      price: (a, b) => (a.price || 9e9) - (b.price || 9e9),
    };
    return ammo
      .filter((a: any) => (!cal || a.caliber === cal) && piercesClass(a.penetrationPower, pen) && (!nq || norm(a.item.name).includes(nq) || norm(a.item.shortName).includes(nq)))
      .sort(by[sort]);
  }, [ammo, cal, q, sort, pen]);

  return (
    <>
      <div className="toolbar">
        <Search value={q} onChange={setQ} placeholder="M995, BS, ПС…" />
        <select value={cal} onChange={(e) => setCal(e.target.value)} aria-label="Калибр" title="Калибр">
          <option value="">Все калибры</option>
          {calibers.map((c) => <option key={c} value={c}>{caliberName(c)}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Сортировка" title="Сортировка">
          <option value="pen">Больше пробитие</option>
          <option value="dmg">Больше урон</option>
          <option value="armor">Больше урон броне</option>
          <option value="price">Дешёвые</option>
        </select>
      </div>
      <div className="chips wp-pen-chips" role="group" aria-label="Какую броню пробивает патрон">
        <span className="wp-pen-cap">Пробивает</span>
        {PEN_CHIPS.map((c) => (
          <button key={c} type="button" className={pen === c ? 'chip on' : 'chip'} aria-pressed={pen === c}
            title={penChipTitle(c)} onClick={() => setPen(pen === c ? '' : c)} aria-label={`Пробивает ${c} класс`}><span className={`pen pen${c}`}>{c}</span> класс</button>
        ))}
      </div>
      <details className="ref-legend">
        <summary>Как читать таблицу</summary>
        <ul>
          <li>Главное в патроне — пробитие: оно решает, пробьёт ли пуля бронежилет и шлем. Ориентир: пробитие ≥ 10 × класс брони противника. <PenLegend /></li>
          <li><b>Пробитие</b> — главное. Цвет показывает класс брони, который патрон пробивает с хорошим шансом (шкала строкой выше). Чем больше запас пробития над классом × 10, тем надёжнее.</li>
          <li><b>Урон</b> — по телу без брони. У дроби «25×8» — урон одной дробинки × их число.</li>
          <li><b>Урон броне</b> — насколько быстро патрон ломает броню.</li>
          <li><b>Цена</b> — дешевле всего купить; «—» — купить нельзя, только найти или скрафтить.</li>
        </ul>
      </details>
      <State loading={loading} error={error} />
      {data && list.length === 0 && (
        <RefEmpty text="Такого патрона не нашлось"
          hint={pen ? `В этом калибре нет патронов, которые уверенно пробивают ${pen} класс. Снимите фильтр класса или выберите «Все калибры».` : 'Попробуйте короткое название (BS, ПС, M995) и «Все калибры».'}
          onReset={reset} />
      )}
      {data && list.length > 0 && (q || cal || pen) && <ResetFilters onClick={reset} />}
      {data && list.length > 0 && (
        <div className="table-wrap">
          <table className="table first-sticky wp-ammo" key={`${cal}|${sort}|${pen}`}>
            <thead><tr><th>Патрон</th><th title="Цвет — класс брони, который патрон пробивает с хорошим шансом">Пробитие</th><th>Урон</th><th>Урон броне</th><th>Цена</th><th className={cal ? 'narrow-hide' : undefined}>Калибр</th><th>Скорость</th></tr></thead>
            <tbody>
              {list.map((a: any) => (
                <tr key={a.item.id} className="click" onClick={() => setOpen(a.item)}>
                  <td><div className="cell-item"><Img src={a.item.iconLink} alt="" letter={a.item.shortName || a.item.name} size={28} />{a.item.shortName || a.item.name}</div></td>
                  <td><span className={`pen pen${penClass(a.penetrationPower)}`} title={penClass(a.penetrationPower) ? `С хорошим шансом пробивает броню до ${penClass(a.penetrationPower)} класса; чем больше запас, тем надёжнее` : 'Против брони слабый'}>{a.penetrationPower}</span><Gauge v={a.penetrationPower / 70} /></td>
                  <td>{a.projectileCount > 1 ? `${a.damage}×${a.projectileCount}` : a.damage}</td>
                  <td>{a.armorDamage}%</td>
                  <td>{rub(a.price)}</td>
                  <td className={cal ? 'muted narrow-hide' : 'muted'}>{caliberName(a.caliber)}</td>
                  <td>{a.initialSpeed} м/с</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {lazy.loader}
      {open && <ItemModal item={open} allItems={data?.items} needs={lazy.needs} onClose={() => setOpen(null)} onOpen={setOpen} />}
    </>
  );
}
