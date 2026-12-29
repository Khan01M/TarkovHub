// Окно предмета: большое изображение, характеристики, цены и где купить/продать.
import Item3D from './Item3D';
import { ownerLock } from '../account';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { useProgress as UseProgress } from '../progress';
import type { Item, Offer } from '../api';
import { rub, num, loadTasks, loadHideout, getGameMode } from '../api';
import { Img, useData } from '../ui';
import { wikiUrl } from '../wiki';
import { caliberName, penClass } from '../pages/Weapons';
import { useProgress } from '../progress';
import { storedLL } from '../questAvail';
import { MONEY, computeNeeds, needSummary, needVerdict } from '../needs';
import { useModalFocus, useModalHistory } from '../modalHistory';
import type { NeedsResult } from '../needs';

const ASSETS = 'https://assets.tarkov.dev/';

// ---------- барахолка в списках предложений ----------
// Название барахолки ненадёжно: без перевода tr() вернёт сырой ключ.
// loadItems кладёт её предложение первым: в sellFor — по lastLowPrice, в buyFor — по avg24hPrice ?? lastLowPrice
// (у предметов без барахолки эти поля пустые). Появится в Offer поле flea — брать его.
type FleaOffer = Offer & { flea?: boolean };
const isFleaSell = (it: Item, o: FleaOffer, i: number) => o.flea ?? (i === 0 && !!it.lastLowPrice && o.priceRUB === it.lastLowPrice);
const isFleaBuy = (it: Item, o: FleaOffer, i: number) => {
  const p = it.avg24hPrice ?? it.lastLowPrice;
  return o.flea ?? (i === 0 && !!p && o.priceRUB === p);
};
/** Цена покупки на барахолке: по текущим лотам, а не средняя за сутки */
const fleaBuyPrice = (it: Item) => it.lastLowPrice || it.avg24hPrice || 0;
/** Предложения «Купить» с ценой барахолки по текущим лотам */
const buyOffers = (it: Item): Offer[] =>
  (it.buyFor || []).map((o, i) => (isFleaBuy(it, o, i) ? { ...o, priceRUB: fleaBuyPrice(it) } : o));
/** Предложения «Продать» только торговцам, без барахолки */
export const traderSellOffers = (it: Item): Offer[] => (it.sellFor || []).filter((o, i) => !isFleaSell(it, o, i));
/** Цена покупки для списков: барахолка, а если там нельзя — самая дешёвая у торговцев */
export function buyPrice(it: Item): number | null {
  // барахолка — только если там правда можно купить (нет noFlea, барахолка включена)
  if ((it.buyFor || []).some((o, i) => isFleaBuy(it, o, i))) return fleaBuyPrice(it);
  const p = buyOffers(it).map((o) => o.priceRUB).filter((x) => x > 0);
  return p.length ? Math.min(...p) : null;
}

/** Ссылка на лучшее изображение: для оружия — собранная версия (пресет), иначе сам предмет */
function bigImageCandidates(it: Item): string[] {
  const id = it.gun?.preset || it.id;
  return [`${ASSETS}${id}-image.webp`, `${ASSETS}${id}-512.webp`, `${ASSETS}${it.id}-image.webp`, it.iconLink || ''].filter(Boolean);
}
/** Картинки на прозрачном фоне для 3D: оружие — собранное, как на фото */
function solidSources(it: Item): string[] {
  const ids = it.gun?.preset ? [it.gun.preset, it.id] : [it.id];
  return ids.flatMap((id) => [`${ASSETS}${id}-512.webp`, `${ASSETS}${id}-base-image.webp`]);
}
/** Картинка для строки списка: оружие целиком на прозрачном фоне */
export function rowImage(it: Item): string | undefined {
  if (it.gun?.preset) return `${ASSETS}${it.gun.preset}-base-image.webp`;
  return it.iconLink;
}

function BigImage({ it }: { it: Item }) {
  const list = useMemo(() => bigImageCandidates(it), [it]);
  const [i, setI] = useState(0);
  useEffect(() => setI(0), [it.id]);
  // 3D строим из картинок на прозрачном фоне; на загрузку или canvas не вышло — остаётся фото
  const flat = useMemo(() => solidSources(it), [it]);
  const [vol, setVol] = useState(() => { try { return localStorage.getItem('item3d') !== '0'; } catch { return true; } });
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [it.id]);
  const flip = () => { const v = !vol; setVol(v); try { localStorage.setItem('item3d', v ? '1' : '0'); } catch { /* ignore */ } };
  const on = vol && !bad;
  return (
    <>
      {on ? <Item3D item={it} sources={flat} onFail={() => setBad(true)} />
        : i >= list.length ? <div className="im-noimg">Нет изображения</div>
        : <img className="im-img" src={list[i]} alt={it.name} onError={() => setI(i + 1)} />}
      {!bad && <button type="button" className="btn ghost small item3d-flip" onClick={flip}
        title={on ? 'Показать обычную картинку' : 'Показать объёмную модель'}>{on ? 'Фото' : '3D'}</button>}
    </>
  );
}

// ---------- нужен ли предмет для квестов и убежища ----------
/** null — ещё считается, 'error' — данные не загрузились */
export type NeedsState = NeedsResult | null | 'error';

/** Готов ли прогресс для подсчёта: 'error' — аккаунт не прочитан (локальные отметки дали бы ложное «не нужен»).
 *  В аккаунте первый рендер ещё с локальными отметками — ждём, пока загрузка начнётся и закончится. */
export function useProgressState(progress: ReturnType<typeof UseProgress>): 'ready' | 'loading' | 'error' {
  const sawLoad = useRef(false);
  if (progress.loading) sawLoad.current = true;
  if (progress.source === 'local') return !ownerLock(progress.auth) ? 'ready' : progress.auth.status === 'loading' ? 'loading' : 'error';
  if (progress.loadError) return 'error';
  return sawLoad.current && !progress.loading ? 'ready' : 'loading';
}

/** Считает потребность по квестам (все невыполненные) и всем непостроенным уровням убежища.
 *  Без входа — по отметкам на этом устройстве, как во вкладке «Убежище». */
function NeedsLoader({ onReady }: { onReady: (n: NeedsState) => void }) {
  const tasks = useData(loadTasks);
  const hideout = useData(loadHideout);
  const progress = useProgress(getGameMode());
  const ps = useProgressState(progress);
  const failed = !!(tasks.error || hideout.error) || ps === 'error';
  const busy = tasks.loading || hideout.loading || ps === 'loading';
  const result = useMemo<NeedsState>(() => {
    if (failed) return 'error';
    if (busy || !tasks.data || !hideout.data) return null;
    let faction = '';
    try { faction = localStorage.getItem('questsFaction') || ''; } catch { /* ignore */ }
    return computeNeeds({ tasks: tasks.data.tasks, stations: hideout.data.stations, done: progress.done, faction, scope: 'all' });
  }, [failed, busy, tasks.data, hideout.data, progress.done]);
  useEffect(() => onReady(result), [result, onReady]);
  return null;
}

/** Для страниц без своих данных о квестах: грузит их только после первого открытия окна (active)
 *  и держит до ухода со страницы — повторные открытия новых запросов не делают. */
export function useLazyNeeds(active: boolean) {
  const [needs, setNeeds] = useState<NeedsState>(null);
  const [on, setOn] = useState(false);
  if (active && !on) setOn(true);
  return { needs, loader: on ? <NeedsLoader onReady={setNeeds} /> : null };
}

const LIST_MAX = 5;
const listOf = (xs: string[]) => xs.slice(0, LIST_MAX).join(', ') + (xs.length > LIST_MAX ? ` и ещё ${xs.length - LIST_MAX}` : '');

/** Вердикт «нужен ли» в шапке окна, сразу под названием. Любой тип предмета: оружие и патроны
 *  тоже бывают в giveItem. Пока считается — строка той же высоты, чтобы шапка не прыгала. */
function NeedVerdict({ id, needs }: { id: string; needs: NeedsState }) {
  if (MONEY[id]) return null;
  if (needs === null) return <div className="im-verdict muted small"><span className="spinner" /> Проверяю, нужен ли для квестов и убежища…</div>;
  if (needs === 'error') return <div className="im-verdict muted small">Не удалось проверить, нужен ли для квестов и убежища.</div>;
  const v = needVerdict(needs.needs[id]);
  if (v) return <div className="im-verdict"><b className="im-need-stamp">{v}</b></div>;
  const any = needs.choices.some((c) => c.items.includes(id));
  return <div className="im-verdict im-verdict-no">{any ? 'Не нужен — можно продавать (разве что в «любой из списка»)' : 'Не нужен — можно продавать'}</div>;
}

/** Подробности «нужен ли» (где именно). Считается только сдача предметов (giveItem) и уровни убежища.
 *  Сам вердикт — в шапке (NeedVerdict); здесь пусто, пока считается или если предмет не нужен ни для чего. */
function NeedBlock({ id, needs }: { id: string; needs: NeedsState }) {
  if (MONEY[id] || needs === null || needs === 'error') return null;
  const n = needs.needs[id];
  const any = needs.choices.filter((c) => c.items.includes(id)).map((c) => c.label);
  const line = (kind: 'quest' | 'hideout') => n ? n.uses.filter((u) => u.kind === kind).map((u) => (u.count > 1 ? `${u.label} ×${u.count}` : u.label)) : [];
  const quests = line('quest'), hideout = line('hideout');
  const sum = needSummary(n);
  if (!sum) return any.length > 0
    ? <div className="im-need-line muted small">Подходит в «любой из списка»: {listOf(any)}</div>
    : null;
  return (
    <div className="im-need">
      <b>{sum}</b>
      <div className="small muted">по всем невыполненным квестам и непостроенным уровням убежища{needs.faction ? '' : '; квесты обеих фракций'}</div>
      {quests.length > 0 && <div className="small">Квесты: {listOf(quests)}</div>}
      {hideout.length > 0 && <div className="small">Убежище: {listOf(hideout)}</div>}
      {any.length > 0 && <div className="small">Ещё подходит в «любой из списка»: {listOf(any)}</div>}
      {n!.fir > 0 && <div className="small muted">Часть засчитают только найденной в рейде: купленный не подойдёт, такие не продавайте.</div>}
    </div>
  );
}

export default function ItemModal({ item, allItems, needs, onClose, onOpen }: {
  item: Item; allItems?: Item[];
  /** Потребность для квестов и убежища; не передана — блок не показывается */
  needs?: NeedsState;
  onClose: () => void; onOpen?: (it: Item) => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useModalFocus(box);
  // «Назад» в браузере закрывает окно; close — для ✕, Esc и фона
  const close = useModalHistory(onClose);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = prev; };
  }, [close]);

  const g = item.gun, a = item.ammo;
  // Барахолку подписываем сами: в данных её имя может прийти сырым ключом (FleaMarket)
  const buy = (item.buyFor || []).map((o, i) => (isFleaBuy(item, o, i) ? { ...o, priceRUB: fleaBuyPrice(item), flea: true } : { ...o, flea: false }))
    .sort((x, y) => x.priceRUB - y.priceRUB);
  const sell = (item.sellFor || []).map((o, i) => ({ ...o, flea: isFleaSell(item, o, i) }))
    .sort((x, y) => y.priceRUB - x.priceRUB);
  const vendor = (o: { flea: boolean; vendor: { name: string } }) => (o.flea ? 'Барахолка' : o.vendor.name);
  // Почему товар не купить прямо сейчас. Лояльность не указана — молчим: нужный уровень и так в строке
  const marks = needs && needs !== 'error' ? needs.done : undefined;
  const lock = (o: { flea: boolean } & Offer) => {
    if (o.flea || !marks) return null;
    const mine = storedLL(marks, o.vendor.name);
    if (mine && o.level && mine < o.level) return `закрыто, у вас ${mine}`;
    return o.task && !marks[o.task] ? 'откроется после квеста' : null;
  };
  const fleaSell = sell.find((o) => o.flea);
  const bestTrader = sell.find((o) => !o.flea);
  const noFlea = item.types.includes('noFlea');
  // Для оружия — патроны этого калибра, лучшие по пробитию
  // Цена в шапке окна: барахолка сейчас, иначе средняя за 24 ч, иначе лучший торговец (те же значения, что ниже)
  const head = fleaSell ? { v: fleaSell.priceRUB, label: 'на барахолке сейчас' }
    : item.avg24hPrice ? { v: item.avg24hPrice, label: 'барахолка, средняя за 24 ч' }
    : bestTrader ? { v: bestTrader.priceRUB, label: `продать: ${bestTrader.vendor.name}` } : null;
  const ammo = useMemo(() => (g && allItems ? allItems.filter((x) => x.ammo?.caliber === g.caliber).sort((x, y) => y.ammo!.penetrationPower - x.ammo!.penetrationPower).slice(0, 8) : []), [g, allItems]);

  return (
    <div className="im-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div ref={box} className="im-dialog" role="dialog" aria-modal="true" aria-label={item.name}>
        <button ref={closeRef} className="im-close" onClick={close} aria-label="Закрыть">✕</button>
        <div className={g ? 'im-top im-top-wide' : 'im-top'}>
          <div className="im-hero"><BigImage it={item} /></div>
          <div className="im-head">
            <h2>{item.name}</h2>
            {needs !== undefined && <NeedVerdict id={item.id} needs={needs} />}
            <div className="im-tags">
              {g && <span className="tag">{caliberName(g.caliber)}</span>}
              {a && <span className="tag">{caliberName(a.caliber)}</span>}
              {!g && <span className="tag">{item.width}×{item.height} кл.</span>}
              {noFlea && <span className="badge bad">нельзя на барахолку</span>}
            </div>
            {head && <div className="im-head-price"><b>{rub(head.v)}</b><span>{head.label}</span></div>}
          </div>
        </div>
        <div className="im-body">

          {(fleaSell || bestTrader) && (
            <div className="ref-im-sum">
              {fleaSell && <div className="kv"><span>На барахолке сейчас</span><b className="accent">{rub(fleaSell.priceRUB)}</b></div>}
              {bestTrader && <div className="kv"><span>Лучший торговец: {bestTrader.vendor.name}</span><b>{rub(bestTrader.priceRUB)}</b></div>}
              <div className="small ref-verdict">
                {!fleaSell ? (noFlea ? 'Продать можно только торговцу.'
                  : item.avg24hPrice ? `Нет текущих лотов на барахолке — ориентир: средняя за 24 ч ${rub(item.avg24hPrice)}.`
                  : 'Цены барахолки нет — продавайте торговцу.')
                  : !bestTrader ? 'Торговцы не берут — только барахолка.'
                  : bestTrader.priceRUB >= fleaSell.priceRUB ? 'Выгоднее торговцу: не дешевле барахолки и без комиссии.'
                  : `Выгоднее на барахолке: примерно на ${rub(fleaSell.priceRUB - bestTrader.priceRUB)} больше (до вычета комиссии).`}
              </div>
            </div>
          )}

          {/* для любого типа, включая оружие и патроны: их тоже просят сдать в квестах */}
          {needs !== undefined && <NeedBlock id={item.id} needs={needs} />}

          {g && (
            <>
              <div className="im-stats">
                <div className="stat" title="Меньше — лучше"><b>{num(g.recoilVertical)}</b><span>Отдача верт.</span></div>
                <div className="stat" title="Меньше — лучше"><b>{num(g.recoilHorizontal)}</b><span>Отдача гор.</span></div>
                <div className="stat" title="Больше — лучше"><b>{num(g.ergonomics)}</b><span>Эргономика</span></div>
                <div className="stat"><b>{num(g.fireRate)}</b><span>Выстр./мин</span></div>
              </div>
              <div className="muted small">Отдача: меньше — легче попасть очередью. Эргономика: больше — быстрее целиться. Цифры для базовой сборки.</div>
            </>
          )}
          {g?.defaultAmmo && <div className="muted small">Патрон по умолчанию: {g.defaultAmmo}</div>}
          {a && (
            <>
              <div className="im-stats">
                <div className="stat"><b>{a.projectileCount > 1 ? `${a.damage}×${a.projectileCount}` : a.damage}</b><span>Урон</span></div>
                <div className="stat"><b><span className={`pen pen${penClass(a.penetrationPower)}`}>{a.penetrationPower}</span></b><span>Пробитие</span></div>
                <div className="stat"><b>{a.armorDamage}%</b><span>Урон броне</span></div>
                <div className="stat"><b>{a.initialSpeed}</b><span>Скорость, м/с</span></div>
              </div>
              <div className="muted small">
                {penClass(a.penetrationPower) ? `С хорошим шансом пробивает броню до ${penClass(a.penetrationPower)} класса; чем больше запас пробития, тем надёжнее.` : 'Против брони слабый — для целей без бронежилета.'}
              </div>
            </>
          )}

          <div className="im-prices">
            <div>
              <h4>Купить</h4>
              {buy.length ? buy.map((o, i) => <div key={i} className="kv"><span>{vendor(o)}{!o.flea && o.level ? `, лояльность ${o.level}` : ''}{lock(o) && <small className="im-lock">{lock(o)}</small>}</span><b>{rub(o.priceRUB)}</b></div>) : <div className="muted small">Нигде не продаётся — только найти в рейде</div>}
            </div>
            <div>
              <h4>Продать</h4>
              {sell.length ? sell.slice(0, 6).map((o, i) => <div key={i} className="kv"><span>{vendor(o)}</span><b>{rub(o.priceRUB)}</b></div>) : <div className="muted small">Торговцы не берут</div>}
            </div>
          </div>
          {item.avg24hPrice ? (
            <div className="muted small">
              Барахолка: «сейчас» — самый дешёвый лот; средняя за 24 ч {rub(item.avg24hPrice)}{item.low24hPrice ? ` · минимум ${rub(item.low24hPrice)}` : ''}
              {item.changeLast48hPercent ? ` · за 48 ч ${item.changeLast48hPercent > 0 ? '+' : ''}${num(item.changeLast48hPercent, 1)}%` : ''}
            </div>
          ) : null}

          {ammo.length > 0 && (
            <>
              <h4>Патроны этого калибра</h4>
              <div className="im-ammo">
                {ammo.map((x) => (
                  <button key={x.id} className="im-ammo-item" onClick={() => onOpen?.(x)} title={x.name}>
                    <Img src={x.iconLink} alt="" size={32} />
                    <span className="grow">{x.shortName}</span>
                    <span className={`pen pen${penClass(x.ammo!.penetrationPower)}`}>{x.ammo!.penetrationPower}</span>
                    <span className="muted small">урон {x.ammo!.damage}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {wikiUrl(item.name, item.wikiLink) && <a className="link" href={wikiUrl(item.name, item.wikiLink)} target="_blank" rel="noreferrer">Подробнее в Wiki ↗</a>}
        </div>
      </div>
    </div>
  );
}
