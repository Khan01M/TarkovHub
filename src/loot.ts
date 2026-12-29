// Где на карте может появиться дорогой лут — по данным tarkov.dev (точки возможного спавна).
// Это статичная справка «где искать», а не то, что лежит в текущем рейде: игра такие данные
// наружу не отдаёт, а читать их из памяти игры — это чит.
import { datasetRaw, loadItems, getGameMode } from './api';
import type { Item } from './api';
import { boxCat, itemCat, type LootCat } from './lootCat';

export type LootItem = { id: string; name: string; icon?: string; price: number };
export type LootPoint = {
  kind: 'loose' | 'container';
  /** Вид лута (цвет точки): по самой дорогой возможной вещи, у контейнера — по его типу */
  cat: LootCat;
  x: number; z: number;
  /** Высота: по ней этаж */
  y?: number;
  /** Самая дорогая вещь, которая может здесь появиться (₽) */
  value: number;
  /** Для россыпи — до 4 самых дорогих возможных вещей; для контейнера — пусто */
  items: LootItem[];
  /** Всего вариантов предметов в точке */
  variants: number;
  /** Название контейнера (сейф, оружейный ящик…) */
  label?: string;
};

/** Контейнеры, в которых чаще всего лежит ценное (названия — из перевода tarkov.dev) */
const VALUABLE_CONTAINERS = [
  'Сейф', 'Банковский сейф', 'Банковский кассовый аппарат', 'Пластиковый чемодан', 'Системный блок',
  'Ящик техснабжения', 'Медукладка', 'Ящик медобеспечения', 'Оружейный кофр', 'Большой оружейный кофр',
  'Черный оружейный ящик', 'Зеленый оружейный ящик', 'Закопанный ящик', 'Закопанная бочка', 'Схрон Штурмана',
];

/** Цена вещи: средняя на барахолке, иначе лучшая цена продажи торговцу */
export const itemValue = (it: Item) =>
  Math.max(it.avg24hPrice || 0, it.lastLowPrice || 0, ...it.sellFor.map((o) => o.priceRUB || 0), 0);

// Сырые карты весят ~9 МБ: грузим один раз за сессию и только когда слой включён
const cache: Record<string, Promise<Record<string, LootPoint[]>>> = {};

export function loadLoot(): Promise<Record<string, LootPoint[]>> {
  const mode = getGameMode();
  return (cache[mode] ||= build().catch((e) => { delete cache[mode]; throw e; }));
}

async function build(): Promise<Record<string, LootPoint[]>> {
  const [{ data, ru }, { items }, { data: raw }] = await Promise.all([datasetRaw('maps'), loadItems(), datasetRaw('items')]);
  const byId: Record<string, Item> = Object.fromEntries(items.map((i) => [i.id, i]));
  const list = (x: any): any[] => (Array.isArray(x) ? x : Object.values(x || {}));
  // Типы контейнеров: id → русское название
  const contName: Record<string, string> = {};
  for (const c of list(data.lootContainers)) contName[c.id] = ru?.[c.name] || c.name;
  const out: Record<string, LootPoint[]> = {};
  for (const m of list(data.maps)) {
    const pts: LootPoint[] = [];
    for (const l of m.lootLoose || []) {
      if (!l.position) continue;
      const cand: LootItem[] = [];
      for (const id of l.items || []) {
        const it = byId[id];
        if (!it) continue;
        cand.push({ id, name: it.name, icon: it.iconLink, price: itemValue(it) });
      }
      if (!cand.length) continue;
      cand.sort((a, b) => b.price - a.price);
      pts.push({ kind: 'loose', cat: itemCat(raw.items?.[cand[0].id], raw.itemCategories), x: l.position.x, z: l.position.z, y: l.position.y, value: cand[0].price, items: cand.slice(0, 4), variants: cand.length });
    }
    for (const c of m.lootContainers || []) {
      const name = contName[c.lootContainer];
      if (!c.position || !name || !VALUABLE_CONTAINERS.includes(name)) continue;
      pts.push({ kind: 'container', cat: boxCat(name), x: c.position.x, z: c.position.z, y: c.position.y, value: 0, items: [], variants: 0, label: name });
    }
    out[m.normalizedName] = pts;
  }
  return out;
}
