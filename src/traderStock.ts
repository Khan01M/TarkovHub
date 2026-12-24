// Ассортимент торговцев и условия доступа: что продаёт, чего не хватает игроку и что сделать.
// Условия (лояльность, квест, станция) общие для товаров и крафтов, поэтому живут здесь же.
//
// Главное правило: чего игрок не указал, то «неизвестно», а не «доступно». Но выполненный или взятый квест
// доказывает, что его уровень и лояльность уже были, — это нижняя граница, ей верим.
import type { Barter, Currency, Item, Task, Trader } from './api';
import { MONEY } from './needs';
import { guessLevel, guessLoyalty, storedLevel, storedLL } from './questAvail';

export type Marks = Record<string, boolean>;
export type Access = 'ok' | 'locked' | 'unknown';

/** Условие доступа: ok — true сделано, false нет, null неизвестно */
export type Req =
  | {
    kind: 'loyalty'; ok: boolean | null; traderId: string; trader: string; level: number;
    /** ЛЛ игрока: указанный или доказанный квестами; null — неизвестен */
    current: number | null;
    playerLevel: number; playerLevelOk: boolean | null; reputation: number; commerce: number;
  }
  | {
    kind: 'quest'; ok: boolean; id: string; name: string;
    /** квест сейчас взят */
    active: boolean;
    /** достаточно взять квест, сдавать не нужно */
    onStart: boolean;
    /** квест открывает самого торговца (Егерь, Реф) */
    opensTrader: boolean;
  }
  | { kind: 'station'; ok: boolean; stationId: string; station: string; level: number; built: number }
  | { kind: 'edition'; ok: null; editions: string[] };

export function accessOf(reqs: Req[]): Access {
  if (reqs.some((r) => r.ok === false)) return 'locked';
  return reqs.some((r) => r.ok === null) ? 'unknown' : 'ok';
}

// ---------- игрок ----------
export type Player = {
  readonly done: Marks;
  readonly faction: string;
  readonly tasks: Map<string, Task>;
  readonly traders: Map<string, Trader>;
  /** Указанный уровень ЧВК (0 — не указан) и нижняя граница по квестам */
  readonly level: number;
  readonly minLevel: number;
  /** Лояльность по id торговца: указанная (0 — не указана) и нижняя граница по квестам */
  readonly ll: Map<string, { stored: number; min: number }>;
  /** Квест, который открывает торговца, и открыт ли торговец */
  readonly opens: Map<string, { task: string; ok: boolean }>;
};

/** Собирает всё, что известно об игроке, один раз — дальше проверки дешёвые */
export function createPlayer({ done, tasks, traders, faction = '' }: { done: Marks; tasks: Task[]; traders: Trader[]; faction?: string }): Player {
  const ll: Player['ll'] = new Map();
  const opens: Player['opens'] = new Map();
  for (const t of traders) {
    const stored = storedLL(done, t.name);
    ll.set(t.id, { stored, min: guessLoyalty(tasks, done, t.name) });
    const own = tasks.filter((q) => q.trader === t.name);
    const task = own.find((q) => q.traderUnlock)?.traderUnlock;
    // Открывающий квест могли не отметить, но квест этого торговца или указанная лояльность говорят, что он открыт
    if (task) opens.set(t.id, { task, ok: !!done[task] || stored > 0 || own.some((q) => q.id !== task && (done[q.id] || done['a:' + q.id])) });
  }
  return {
    done, faction, tasks: new Map(tasks.map((t) => [t.id, t])), traders: new Map(traders.map((t) => [t.id, t])),
    level: storedLevel(done), minLevel: guessLevel(tasks, done), ll, opens,
  };
}

/** Уровень ЧВК не ниже n: true/false, null — неизвестно */
function hasLevel(p: Player, n: number): boolean | null {
  if (Math.max(p.level, p.minLevel) >= n) return true;
  return p.level ? false : null;
}

export function questReq(id: string, itemId: string | null, p: Player, opensTrader = false): Req {
  const t = p.tasks.get(id);
  const onStart = !!itemId && !!t?.unlocks?.some((u) => u.id === itemId && u.start);
  const active = !!p.done['a:' + id] && !p.done[id];
  return { kind: 'quest', ok: !!p.done[id] || (onStart && active), id, name: t?.name || 'Квест', active, onStart, opensTrader };
}

/** Квест только для другой фракции — такой товар или крафт игроку не откроется никогда */
export const foreignQuest = (id: string | undefined, p: Player): boolean => {
  const f = id ? p.tasks.get(id)?.faction : undefined;
  return !!f && !!p.faction && f !== p.faction;
};

function loyaltyReq(traderId: string, level: number, p: Player): Req {
  const t = p.traders.get(traderId);
  const need = t?.levels.find((l) => l.level === level);
  const { stored, min } = p.ll.get(traderId) || { stored: 0, min: 1 };
  const playerLevel = need?.playerLevel || 1;
  const playerLevelOk = hasLevel(p, playerLevel);
  const known = Math.max(stored, min);
  // Не указан ЛЛ, но уровень ЧВК заведомо мал — точно закрыто
  const ok = level <= 1 || known >= level ? true : stored ? false : playerLevelOk === false ? false : null;
  return {
    kind: 'loyalty', ok, traderId, trader: t?.name || '?', level, current: stored ? known : min > 1 ? min : null,
    playerLevel, playerLevelOk, reputation: need?.reputation || 0, commerce: need?.commerce || 0,
  };
}

/** Условия покупки: торговец открыт, ЛЛ, квест. ЛЛ1 есть у всех — отдельной строкой не пишем */
function offerReqs(traderId: string, level: number, task: string | undefined, itemId: string, p: Player): Req[] {
  const reqs: Req[] = [];
  const open = p.opens.get(traderId);
  if (open && open.task !== task) {
    const r = questReq(open.task, null, p, true);
    reqs.push({ ...r, ok: open.ok } as Req);
  }
  if (level > 1) reqs.push(loyaltyReq(traderId, level, p));
  if (task) reqs.push(questReq(task, itemId, p));
  return reqs;
}

// ---------- цены ----------
export const FLEA_LEVEL = 15;
const ROUBLE = Object.keys(MONEY).find((id) => MONEY[id] === '₽')!;

export type BuyPrice = { price: number; via: 'flea' | 'trader'; traderId?: string; limit?: number };

/**
 * Самая низкая цена покупки за штуку, ₽; null — купить негде или цена неизвестна.
 * Барахолка — средняя за 24 часа. С player — только то, что ему точно доступно; без player — без товаров за квест.
 */
export function buyPrice(item: Item | undefined, player?: Player): BuyPrice | null {
  if (!item) return null;
  if (item.id === ROUBLE) return { price: 1, via: 'trader' };
  let best: BuyPrice | null = null;
  const flea = item.avg24hPrice || item.lastLowPrice;
  if (flea && !(player && hasLevel(player, FLEA_LEVEL) === false)) best = { price: flea, via: 'flea' };
  for (const o of item.offers || []) {
    if (!o.priceRUB || (best && best.price <= o.priceRUB)) continue;
    if (player ? accessOf(offerReqs(o.trader, o.level, o.task, item.id, player)) !== 'ok' : !!o.task) continue;
    best = { price: o.priceRUB, via: 'trader', traderId: o.trader, limit: o.buyLimit };
  }
  return best;
}

/**
 * Комиссия барахолки за штуку. Ставки 5 % + 5 % — из данных tarkov.dev, формула — с вики (игра её не публикует).
 * Скидки за разведцентр и навыки не учтены.
 */
export function fleaFee(base: number, price: number): number {
  if (!(base > 0) || !(price > 0)) return 0;
  const grow = (x: number) => (x > 0 ? x ** 1.08 : x);
  const po = grow(Math.log10(base / price));
  const pr = grow(Math.log10(price / base));
  return Math.round(base * 0.05 * 4 ** po + price * 0.05 * 4 ** pr);
}

export type SellPrice = { price: number; net: number; via: 'flea' | 'trader'; vendor: string };

/**
 * Выгоднейшая продажа за штуку; net — на руки, после комиссии барахолки. Для барахолки берём меньшую из
 * последней нижней и средней за сутки: одиночный завышенный лот не должен рисовать прибыль.
 */
export function sellPrice(item: Item | undefined): SellPrice | null {
  if (!item) return null;
  let best: SellPrice | null = null;
  const add = (s: SellPrice) => { if (s.net > 0 && (!best || s.net > best.net)) best = s; };
  // loadItems кладёт барахолку первой и только при lastLowPrice
  const onFlea = !!item.lastLowPrice && item.sellFor.length > 0;
  if (onFlea && item.basePrice) {
    const price = Math.min(item.lastLowPrice!, item.avg24hPrice || Infinity);
    add({ price, net: price - fleaFee(item.basePrice, price), via: 'flea', vendor: item.sellFor[0].vendor.name });
  }
  for (const o of onFlea ? item.sellFor.slice(1) : item.sellFor) add({ price: o.priceRUB, net: o.priceRUB, via: 'trader', vendor: o.vendor.name });
  return best;
}

// ---------- ассортимент ----------
export type StockEntry = {
  key: string; kind: 'cash' | 'barter'; itemId: string; count: number; traderId: string; level: number;
  price: { amount: number; currency: Currency } | null;
  give: { id: string; count: number; minLevel?: number }[];
  /** В рублях: цена товара или стоимость отдаваемых вещей; null — у чего-то нет цены */
  cost: number | null;
  buyLimit: number | null; access: Access; reqs: Req[];
};

/** Всё, что продаёт торговец: за деньги и на обмен, по ЛЛ. Товары за квест чужой фракции пропускаем */
export function traderStock(traderId: string, { items, barters }: { items: Item[]; barters: Barter[] }, player: Player): StockEntry[] {
  const out: StockEntry[] = [];
  const push = (e: Omit<StockEntry, 'access' | 'reqs' | 'traderId'>, task?: string) => {
    if (foreignQuest(task, player)) return;
    const reqs = offerReqs(traderId, e.level, task, e.itemId, player);
    out.push({ ...e, traderId, reqs, access: accessOf(reqs) });
  };
  for (const it of items) {
    it.offers?.forEach((o, i) => {
      if (o.trader !== traderId) return;
      push({
        key: `cash:${it.id}:${i}`, kind: 'cash', itemId: it.id, count: 1, level: o.level,
        price: { amount: o.price, currency: o.currency }, give: [], cost: o.priceRUB || null, buyLimit: o.buyLimit ?? null,
      }, o.task);
    });
  }
  const own = barters.filter((b) => b.trader === traderId);
  const byId = own.length ? new Map(items.map((i) => [i.id, i])) : new Map<string, Item>();
  for (const b of own) {
    let cost: number | null = 0;
    for (const g of b.give) {
      // Цена жетона не зависит от уровня в данных: для «жетон не ниже N» она была бы неверной
      const p = g.minLevel ? null : buyPrice(byId.get(g.id), player);
      cost = p && cost != null ? cost + p.price * g.count : null;
    }
    push({
      key: `barter:${b.id}`, kind: 'barter', itemId: b.get.id, count: b.get.count, level: b.level, price: null, give: b.give,
      cost: cost ? Math.round(cost) : null, buyLimit: b.buyLimit ?? null,
    }, b.task);
  }
  return out.sort((a, b) => a.level - b.level || (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0));
}
