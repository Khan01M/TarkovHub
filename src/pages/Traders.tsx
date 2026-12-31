// Торговцы: что продают и меняют, что из этого доступно и что сделать, чтобы открыть остальное.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useData, State, Img, norm } from '../ui';
import { loadBarters, num, rub } from '../api';
import type { Item, Trader } from '../api';
import { traderStock } from '../traderStock';
import type { Player, StockEntry } from '../traderStock';
import { llChanges, storedLL } from '../questAvail';
import { useSession, flag } from '../storage';
import ItemModal from '../components/ItemModal';
import TraderTimers from '../components/TraderTimers';
import PageHeader, { plural } from '../components/PageHeader';
import RefEmpty from '../components/RefEmpty';
import MoreButton from '../components/MoreButton';
import { Fold, LevelPicker, Reqs, Seg, Status, bringUp } from '../components/kit';
import TraderIcon from '../components/TraderIcon';
import { accessReqs, cash, traderHref, useWorld } from '../components/hideout/data';
import { subPath } from '../components/hideout/view';

type Show = 'all' | 'ok' | 'locked';
type Kind = 'all' | 'cash' | 'barter';
const STEP = 60;
const llName = (n: number) => (n ? `Лояльность ${n}` : 'Не указана');

function useSlug() {
  const [slug, setSlug] = useState(subPath);
  useEffect(() => {
    const f = () => setSlug(subPath());
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return slug;
}

export default function Traders() {
  const w = useWorld();
  const { progress, items, tasks, byId, player } = w;
  const barters = useData(loadBarters);
  const slug = useSlug();
  const [q, setQ] = useSession('s:traders:q', '');
  const [only, setOnly] = useSession('s:traders:locked', false, flag);
  const [show, setShow] = useState<Show>(only ? 'locked' : 'all');
  const [kind, setKind] = useState<Kind>('all');
  const [limit, setLimit] = useState(STEP);
  const nq = norm(q.trim());
  useEffect(() => setLimit(STEP), [slug, nq, show, kind]);
  // Телефон: список торговцев и фильтры выше товаров, без прокрутки кажется, что нажатие не сработало
  const shown = useRef('');
  const ready = !!w.traders.data && !!items.data && !!barters.data && !!player;
  useEffect(() => { if (ready && shown.current !== slug) { shown.current = slug; bringUp('.tr-head'); } }, [slug, ready]);

  // Ассортимент каждого торговца; торговцев без товаров (Скупщик, Смотритель) в списке нет
  const stock = useMemo(() => {
    if (!items.data || !barters.data || !player || !w.traders.data) return null;
    const data = { items: items.data.items, barters: barters.data.barters };
    return w.traders.data.traders.map((t) => ({ t, list: traderStock(t.id, data, player) })).filter((x) => x.list.length > 0);
  }, [items.data, barters.data, player, w.traders.data]);

  const cur = stock?.find((x) => x.t.slug === slug || x.t.id === slug) || stock?.[0];
  const pass = (e: StockEntry) => (show === 'all' || e.access === show) && (kind === 'all' || e.kind === kind)
    && (!nq || norm(`${byId[e.itemId]?.name || ''} ${byId[e.itemId]?.shortName || ''}`).includes(nq));
  // Поиск идёт по всем торговцам: обычно вопрос «у кого это купить», а не «есть ли это у Прапора»
  const groups = (nq ? stock || [] : cur ? [cur] : []).map((x) => ({ t: x.t, list: x.list.filter(pass) })).filter((x) => x.list.length > 0);
  const total = groups.reduce((a, g) => a + g.list.length, 0);
  const reset = () => { setQ(''); setShow('all'); setOnly(false); setKind('all'); };
  const setLL = (t: Trader, n: number) => progress.setMarks((m) => llChanges(m, t.name, n)).catch(() => { /* о сбое скажет общая плашка */ });
  let left = limit;

  return (
    <section className="tr">
      <PageHeader route="traders" sub="Что продают и меняют, что вам доступно и как открыть остальное." />
      <div className="tr-timers"><Fold head={<span className="k-grow">Когда обновится ассортимент</span>}><TraderTimers /></Fold></div>
      {progress.loadError && <div className="alert">Не удалось загрузить прогресс из аккаунта: {progress.loadError}. <button className="btn small" onClick={progress.reload}>Повторить</button></div>}
      <State loading={items.loading || tasks.loading || barters.loading || w.traders.loading} error={items.error || tasks.error || barters.error || w.traders.error} />
      {stock && player && cur && (
        <div className="tr-cols">
          <nav className="tr-rail" aria-label="Торговцы">
            {stock.map(({ t, list }) => {
              const open = list.filter((e) => e.access === 'ok').length;
              return (
                <a key={t.id} href={traderHref(t)} aria-current={!nq && t.id === cur.t.id ? 'page' : undefined} onClick={() => setQ('')}>
                  <TraderIcon slug={t.slug} /><span><b>{t.name}</b><small>доступно <span className="k-num">{open}</span> из <span className="k-num">{list.length}</span></small></span>
                </a>
              );
            })}
          </nav>
          <div className="tr-main">
            <div className="k-row tr-tools">
              <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Найти товар у всех торговцев" aria-label="Найти товар у всех торговцев" />
              <Seg label="Доступность" value={show} onChange={(v) => { setShow(v); setOnly(v === 'locked'); bringUp('.tr-tools'); }} items={[['all', 'Все'], ['ok', 'Доступно мне'], ['locked', 'Закрыто']]} />
              <Seg label="Как купить" value={kind} onChange={(v) => { setKind(v); bringUp('.tr-tools'); }} items={[['all', 'Любые'], ['cash', 'За деньги'], ['barter', 'Обмен']]} />
            </div>
            {!nq && <TraderHead t={cur.t} player={player} level={storedLL(progress.done, cur.t.name)} disabled={!progress.canEdit} onLevel={(n) => setLL(cur.t, n)} />}
            {total === 0 && (show === 'ok' && !nq
              ? <RefEmpty text="Доступных товаров нет" hint="Если лояльность не указана, выберите её выше." onReset={reset} resetLabel="Показать все товары" />
              : <RefEmpty text="Ничего не нашлось" hint={nq ? 'Торговцы этого не продают, или товар скрыт фильтром.' : 'С такими фильтрами товаров нет.'} onReset={reset} />)}
            {groups.map(({ t, list }) => {
              const part = list.slice(0, Math.max(0, left)); left -= list.length;
              if (!part.length) return null;
              return nq
                ? <section key={t.id} className="tr-shelf"><div className="tr-shelf-head"><h2>{t.name}</h2></div><Goods list={part} items={byId} player={player} onItem={w.setOpen} withLevel /></section>
                : [...new Set(part.map((e) => e.level))].map((lv) => <Shelf key={lv} t={t} level={lv} list={part.filter((e) => e.level === lv)} count={list.filter((e) => e.level === lv).length} items={byId} player={player} onItem={w.setOpen} />);
            })}
            <MoreButton shown={Math.min(limit, total)} total={total} step={STEP} onMore={() => setLimit(limit + STEP)} />
          </div>
        </div>
      )}
      {w.open && <ItemModal item={w.open} allItems={items.data?.items} needs={w.modalNeeds} onClose={() => w.setOpen(null)} onOpen={w.setOpen} />}
    </section>
  );
}

function TraderHead({ t, player, level, disabled, onLevel }: { t: Trader; player: Player; level: number; disabled: boolean; onLevel: (n: number) => void }) {
  const min = player.ll.get(t.id)?.min || 0, opens = player.opens.get(t.id);
  const task = opens && !opens.ok ? player.tasks.get(opens.task) : undefined;
  return (
    <div className="tr-head">
      <TraderIcon slug={t.slug} size={30} />
      <div className="k-grow">
        <h2>{t.name}</h2>
        <p>{level ? `Ваша лояльность ${level}.` : min > 1 ? `Лояльность не указана. По квестам она не ниже ${min}.` : 'Выберите свою лояльность, чтобы увидеть, что вам доступно.'}</p>
      </div>
      {t.levels.length > 1 && <div className="tr-ll"><span aria-hidden="true">Ваша лояльность</span><LevelPicker name={`${t.name}: ваша лояльность`} level={level} max={t.levels.length} labelOf={llName} disabled={disabled} onChange={onLevel} /></div>}
      {task && <Reqs list={accessReqs([{ kind: 'quest', ok: false, id: task.id, name: task.name, active: false, onStart: false, opensTrader: true }], player)} />}
    </div>
  );
}

/** Полка одного уровня лояльности: условия уровня — один раз в заголовке, у товара остаются только его собственные */
function Shelf({ t, level, list, count, items, player, onItem }: { t: Trader; level: number; list: StockEntry[]; count: number; items: Record<string, Item>; player: Player; onItem: (it: Item) => void }) {
  const l = t.levels.find((x) => x.level === level);
  const loyal = list[0].reqs.find((r) => r.kind === 'loyalty');
  const need = l && loyal?.ok !== true ? [l.playerLevel > 1 && `уровень ЧВК ${l.playerLevel}`, l.reputation !== 0 && `репутация ${num(l.reputation, 2)}`, l.commerce > 0 && `оборот ${rub(l.commerce)}`].filter(Boolean).join(', ') : '';
  return (
    <section className="tr-shelf">
      <div className="tr-shelf-head">
        <h3>Лояльность {level}</h3>
        {loyal && (loyal.ok ? <Status kind="open">открыта</Status> : loyal.ok === null ? <Status kind="unsure">не указана</Status> : <Status kind="locked">закрыта</Status>)}
        <span className="k-sub">{count} {plural(count, ['товар', 'товара', 'товаров'])}</span>
        {need && <p>Чтобы открыть: {need}. Ещё игра требует оборот с торговцем, его в данных сайта нет.</p>}
      </div>
      <Goods list={list} items={items} player={player} onItem={onItem} />
    </section>
  );
}

function Goods({ list, items, player, onItem, withLevel }: { list: StockEntry[]; items: Record<string, Item>; player: Player; onItem: (it: Item) => void; withLevel?: boolean }) {
  return (
    <ul className="tr-goods">
      {list.map((e) => {
        const it = items[e.itemId];
        // На полке условие лояльности уже в заголовке; при поиске полок нет — показываем всё
        const todo = e.reqs.filter((r) => r.ok !== true && (withLevel || r.kind !== 'loyalty'));
        return (
          <li key={e.key} className={e.access}>
            <button type="button" className="tr-good" onClick={() => it && onItem(it)} disabled={!it}>
              <Img src={it?.iconLink} alt="" size={44} />
              <span className="k-grow">
                <span className="tr-name">{it?.name || 'Предмет'}{e.count > 1 && <b className="k-num"> × {e.count}</b>}</span>
                {e.price ? <b className="k-num tr-price">{cash(e.price.amount, e.price.currency)}</b> : <span className="tr-price">Обмен{e.cost != null && <>, вещи стоят <b className="k-num">{rub(e.cost)}</b></>}</span>}
                {(e.buyLimit != null || withLevel) && <small>{[withLevel && `лояльность ${e.level}`, e.buyLimit != null && `не больше ${e.buyLimit} за завоз`].filter(Boolean).join(', ')}</small>}
              </span>
            </button>
            {e.kind === 'barter' && (
              <div className="tr-give"><span>Отдать</span>
                {e.give.map((g) => {
                  const x = items[g.id];
                  return <button key={g.id} type="button" onClick={() => x && onItem(x)} title={x?.name}><Img src={x?.iconLink} alt={x?.name || 'Предмет'} size={32} /><b className="k-num">{num(g.count)}</b>{g.minLevel ? <small>с {g.minLevel} уровня</small> : null}</button>;
                })}
              </div>
            )}
            {todo.length > 0 && <Reqs list={accessReqs(todo, player)} />}
          </li>
        );
      })}
    </ul>
  );
}
