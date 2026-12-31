import { useMemo, useState } from 'react';
import { useSession, useStored, num as numC, K } from '../storage';
import type { Codec } from '../storage';
import { oneOf } from '../viewState';
import { useData, State, Search, norm, Img } from '../ui';
import { rub, num, loadItems, getGameMode } from '../api';
import { needWhere } from '../needs';
import ItemModal, { traderSellOffers, useLazyNeeds } from '../components/ItemModal';
import RefEmpty from '../components/RefEmpty';
import ResetFilters from '../components/ResetFilters';
import MoreButton from '../components/MoreButton';
import PageHeader from '../components/PageHeader';

const CATS: [string, string][] = [
  ['', 'Все'], ['barter', 'Бартер'], ['keys', 'Ключи'], ['ammo', 'Патроны'], ['gun', 'Оружие'],
  ['mods', 'Модули'], ['meds', 'Медицина'], ['provisions', 'Еда/вода'], ['armor', 'Броня'],
  ['helmet', 'Шлемы'], ['rig', 'Разгрузки'], ['backpack', 'Рюкзаки'], ['container', 'Контейнеры'],
];

const SORTS: [string, string][] = [
  ['flea', 'Цена на барахолке'], ['slot', 'Цена за клетку'], ['trader', 'Продажа торговцу'],
  ['change', 'Изменение за 48ч'], ['name', 'Название'],
];
const CAT_C = oneOf(CATS.map(([v]) => v));
const SORT_C = oneOf(SORTS.map(([v]) => v));
// «Показать ещё» из сессии: только целое 60…600, иначе 60 — чтобы подменённое значение не рисовало тысячи строк
const LIMIT_C: Codec<number> = { dec: (r) => { const n = numC.dec(r); return n !== undefined && Number.isInteger(n) && n >= 60 && n <= 600 ? n : undefined; }, enc: numC.enc };

export default function Market() {
  const { data, error, loading } = useData(loadItems);
  const [q, setQ] = useSession(K.market.q, '');
  const [cat, setCat] = useSession(K.market.cat, '', CAT_C);
  const [sort, setSort] = useStored(K.market.sort, 'flea', SORT_C);
  const [limit, setLimit] = useSession(K.market.limit, 60, LIMIT_C);
  const [open, setOpen] = useState<any>(null);
  // Потребность для квестов и убежища грузится сразу: по ней метки «нужен ×N» в строках и вердикт в окне.
  // Считается один раз (useMemo в NeedsLoader) по прогрессу текущего режима; пока не готово — меток нет.
  const lazy = useLazyNeeds(true);
  const needMap = lazy.needs && lazy.needs !== 'error' ? lazy.needs.needs : null;

  // Барахолка сезона закрыта, пока игроки не выполнят общее задание: цен нет ни у одного предмета
  const fleaClosed = getGameMode() === 'pvp-season' && !!data && !data.items.some((it: any) => it.avg24hPrice || it.lastLowPrice);

  const rows = useMemo(() => {
    const items = (data?.items || []).map((it: any) => {
      const traders = traderSellOffers(it);
      const best = traders.sort((a: any, b: any) => b.priceRUB - a.priceRUB)[0];
      const flea = it.avg24hPrice || it.lastLowPrice || 0;
      const slots = Math.max(1, (it.width || 1) * (it.height || 1));
      return { ...it, best, flea, perSlot: Math.max(flea, best?.priceRUB || 0) / slots, slots };
    });
    const nq = norm(q);
    let r = items.filter((it: any) =>
      !it.types?.includes('preset') && (!cat || it.types?.includes(cat)) &&
      (!nq || norm(it.name).includes(nq) || norm(it.shortName).includes(nq)));
    const by: Record<string, (a: any, b: any) => number> = {
      flea: (a, b) => b.flea - a.flea || (b.best?.priceRUB || 0) - (a.best?.priceRUB || 0),
      slot: (a, b) => b.perSlot - a.perSlot,
      trader: (a, b) => (b.best?.priceRUB || 0) - (a.best?.priceRUB || 0),
      change: (a, b) => (b.changeLast48hPercent || 0) - (a.changeLast48hPercent || 0),
      name: (a, b) => a.name.localeCompare(b.name, 'ru'),
    };
    return r.sort(by[sort]);
  }, [data, q, cat, sort]);

  // «Дорогой лут» (раньше лента на Главной): барахло, которое выгоднее нести из рейда, — по цене за клетку.
  // Цена за клетку здесь — лучшая из барахолки и торговца, то есть столько за предмет и правда дадут.
  const loot = cat === 'barter' && sort === 'slot' && !q;
  const toggleLoot = () => { setQ(''); setCat(loot ? '' : 'barter'); setSort(loot ? 'flea' : 'slot'); setLimit(60); };

  const reset = () => { setQ(''); setCat(''); setLimit(60); };
  const filtered = !!q || !!cat;

  return (
    <section className="ref-page">
      <PageHeader route="market" title="Цены" sub="Цены лута и кому выгоднее продать. Нажмите на предмет — увидите все цены."
        meta={[data ? <>Найдено: <b>{rows.length}</b></> : null]} />
      <div className="toolbar mk-tools">
        <Search value={q} onChange={(v) => { setQ(v); setLimit(60); }} placeholder="Например: видеокарта, Salewa, LEDX, ключ…" />
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Сортировка" title="Сортировка">
          {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <button type="button" className="mk-loot" aria-pressed={loot} onClick={toggleLoot}>
          <b className="mk-loot-name">Дорогой лут</b>
          <span className="mk-loot-text">{loot ? 'Показан по цене за клетку. Нажмите, чтобы вернуть весь список' : 'Что выгоднее нести из рейда: цена за клетку рюкзака'}</span>
        </button>
      </div>
      {fleaClosed && <div className="alert info">Барахолка сезона пока закрыта: игроки вместе собирают топливо для Миротворца. Здесь — цены торговцев, а цены барахолки появятся сами, когда она откроется. <a className="link" href="#/guides/season-2">Подробнее</a></div>}
      <div className="chips mk-cats">
        {CATS.map(([v, l]) => <button key={v} className={cat === v ? 'chip on' : 'chip'} onClick={() => { setCat(v); setLimit(60); }}>{l}</button>)}
      </div>
      {filtered && !(data && rows.length === 0) && <ResetFilters onClick={reset} />}
      <details className="ref-legend mk-legend">
        <summary>Что значат цены</summary>
        <ul>
          <li><b className="accent">Крупная цена</b> — средняя на барахолке за последние 24 часа. ▲▼ — как она изменилась за 48 часов.</li>
          <li><b>Ниже</b> — сколько даст лучший торговец. <span className="ref-better">Зелёным</span> — когда торговцу продать не дешевле, чем на барахолке (и без комиссии).</li>
          <li><b>За клетку</b> — цена, делённая на размер предмета. Чем выше, тем выгоднее занимать им место в рюкзаке.</li>
          <li>«Нельзя на барахолке» — такой предмет можно продать только торговцу.</li>
          <li><b>«нужен ×N»</b> — столько ещё нужно сдать в невыполненных квестах и на непостроенные уровни убежища (по вашим отметкам в текущем режиме). <b>из рейда</b> — часть нужна найденной в рейде: купленный не подойдёт, такие не продавайте.</li>
          <li>В списке торговец сравнивается со средней ценой за 24 ч, а в окне предмета — с самым дешёвым лотом сейчас, поэтому вывод «где выгоднее» иногда отличается.</li>
        </ul>
      </details>
      {data && rows.length > 0 && !fleaClosed && <p className="muted small mk-avg">Цена в списке — средняя на барахолке за 24 часа. Сколько просят сейчас, видно в окне предмета.</p>}
      <State loading={loading} error={error} />
      {data && rows.length === 0 && (
        <RefEmpty text={q ? `По запросу «${q}» ничего нет` : 'В этой категории ничего нет'}
          hint="Попробуйте часть названия или короткое имя (GPU, LEDX, Salewa) и категорию «Все»." onReset={reset} />
      )}
      {/* key: смена категории или сортировки заново проигрывает лесенку строк */}
      <div className="list mk-list" key={`${cat}|${sort}`}>
        {rows.slice(0, limit).map((it: any) => {
          const noFlea = it.types?.includes('noFlea');
          const traderBetter = !!it.best && it.best.priceRUB >= it.flea;
          const ch = it.changeLast48hPercent;
          const showSlot = it.slots > 1 || sort === 'slot';
          const need = needMap?.[it.id];
          return (
            <button type="button" key={it.id} className="row card mk-row" onClick={() => setOpen(it)}>
              <span className="mk-img"><Img src={it.iconLink} alt="" letter={it.shortName || it.name} /></span>
              <span className="mk-namecell">
                <span className="title mk-name">{it.name}</span>
                {need && need.total > 0 && (
                  <span className="mk-need" title={`Не продавайте: нужен для ${needWhere(need)}${need.fir > 0 ? `, ${need.fir} шт. — только найденные в рейде` : ''}`}>
                    нужен ×{need.total}{need.fir > 0 && <b className="mk-fir">из рейда</b>}
                  </span>
                )}
              </span>
              <span className="mk-meta">
                {it.flea > 0
                  ? <span className="price mk-price mk-pcell" title="Средняя цена на барахолке за 24 часа">{rub(it.flea)}</span>
                  : <span className="small ref-noflea mk-pcell">{noFlea ? 'нельзя на барахолке' : 'нет цены барахолки'}</span>}
                {ch != null && ch !== 0 && (
                  <span className={ch > 0 ? 'mk-delta up' : 'mk-delta down'} title="Изменение цены за 48 часов">
                    {ch > 0 ? '▲' : '▼'} {num(Math.abs(ch), 1)}%
                  </span>
                )}
                <span className={`small mk-trader ${traderBetter ? 'ref-better' : 'muted'}`} title="Лучшая цена продажи торговцу">
                  {it.best ? <>{it.best.vendor.name} <b className={traderBetter ? '' : 'ref-num'}>{rub(it.best.priceRUB)}</b></> : 'торговцы не берут'}
                </span>
                {showSlot && <span className="muted small mk-slot">{it.slots} кл. · за клетку <b className="ref-num">{rub(it.perSlot)}</b></span>}
              </span>
            </button>
          );
        })}
      </div>
      <MoreButton shown={Math.min(limit, rows.length)} total={rows.length} step={60} onMore={() => setLimit(limit + 60)} />
      {lazy.loader}
      {open && <ItemModal item={open} allItems={data?.items} needs={lazy.needs} onClose={() => setOpen(null)} onOpen={setOpen} />}
    </section>
  );
}
