// Крафты станции убежища: доступен ли игроку, из чего, во что обойдётся и сколько принесёт.
// Нет цены хотя бы у одной составляющей — себестоимость и прибыль null («—»), а не заниженное число.
// Топливо генератора в себестоимость не входит: расход общий на всё убежище.
import type { Craft, Item, Station } from './api';
import { builtLevel } from './needs';
import { accessOf, buyPrice, foreignQuest, questReq, sellPrice, type Player, type Req } from './traderStock';

/** station — не построен уровень (главнее квеста), quest — нужен квест, unknown — зависит от издания игры */
export type CraftStatus = 'available' | 'station' | 'quest' | 'unknown';
/** price — за штуку, total — за всё количество; null — цены нет */
export type CraftPart = { id: string; count: number; price: number | null; total: number | null };
export type CraftView = {
  craft: Craft; status: CraftStatus; reqs: Req[];
  items: CraftPart[]; tools: CraftPart[];
  cost: number | null;
  /** Инструменты возвращаются, поэтому в себестоимость не входят */
  toolsCost: number | null;
  /** Весь выход на лучшей продаже, после комиссии барахолки */
  revenue: number | null;
  profit: number | null; profitPerHour: number | null;
  /** Биткоин-ферма: время зависит от числа видеокарт (в данных одно число), карты и топливо не учтены */
  approx?: 'bitcoin';
};
export type CraftGroup = { level: number; built: boolean; crafts: CraftView[] };

const sum = (parts: CraftPart[]): number | null =>
  parts.reduce<number | null>((a, p) => (a == null || p.total == null ? null : a + p.total), 0);

function craftView(craft: Craft, station: Station, built: number, items: Map<string, Item>, player: Player): CraftView {
  const reqs: Req[] = [{ kind: 'station', ok: built >= craft.level, stationId: station.id, station: station.name, level: craft.level, built }];
  if (craft.task) reqs.push(questReq(craft.task, craft.product.id, player));
  if (craft.editions.length) reqs.push({ kind: 'edition', ok: null, editions: craft.editions });
  const status: CraftStatus = !reqs[0].ok ? 'station'
    : reqs.some((r) => r.kind === 'quest' && !r.ok) ? 'quest'
      : accessOf(reqs) === 'ok' ? 'available' : 'unknown';

  const part = ({ id, count }: { id: string; count: number }): CraftPart => {
    const price = buyPrice(items.get(id), player)?.price ?? null;
    return { id, count, price, total: price == null ? null : Math.round(price * count) };
  };
  const parts = craft.items.map(part), tools = craft.tools.map(part);
  // Без составляющих (биткоин-ферма) себестоимость не 0, а неизвестна; с сюжетным предметом крафт разовый — не считаем
  const bitcoin = !craft.items.length && !craft.questItems.length;
  const cost = bitcoin || craft.questItems.length ? null : sum(parts);
  const sell = sellPrice(items.get(craft.product.id));
  const revenue = sell ? Math.round(sell.net * craft.product.count) : null;
  const profit = cost == null || revenue == null ? null : revenue - cost;
  return {
    craft, status, reqs, items: parts, tools, cost, toolsCost: sum(tools), revenue, profit,
    profitPerHour: profit == null || !craft.duration ? null : Math.round(profit / (craft.duration / 3600)),
    ...(bitcoin ? { approx: 'bitcoin' as const } : {}),
  };
}

/** Крафты станции по уровням; внутри уровня — доступные первыми, затем по прибыли в час (без цен — в конце) */
export function stationCrafts(station: Station, { crafts, items }: { crafts: Craft[]; items: Item[] }, player: Player): CraftGroup[] {
  const own = crafts.filter((c) => c.station === station.id && !foreignQuest(c.task, player));
  if (!own.length) return [];
  const byId = new Map(items.map((i) => [i.id, i]));
  const built = builtLevel(station, player.done as Record<string, true>);
  const rank = (v: CraftView) => (v.status === 'available' ? 0 : 1);
  const groups = new Map<number, CraftView[]>();
  for (const c of own) {
    const g = groups.get(c.level) || [];
    g.push(craftView(c, station, built, byId, player));
    groups.set(c.level, g);
  }
  return [...groups].sort((a, b) => a[0] - b[0]).map(([level, list]) => ({
    level, built: built >= level,
    crafts: list.sort((a, b) => rank(a) - rank(b) || (b.profitPerHour ?? -Infinity) - (a.profitPerHour ?? -Infinity) || 0),
  }));
}

/** Станции, у которых есть крафты */
export function craftStations(crafts: Craft[], stations: Station[]): Station[] {
  const ids = new Set(crafts.map((c) => c.station));
  return stations.filter((s) => ids.has(s.id));
}
