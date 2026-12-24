// «Карты»: чистые правила панели слоёв и ленты карт. Без React и хранилища.
import { canonMap, type MapGroup } from './mapQuests';
import type { PoiKind } from './mapLayers';

export type Faction = 'pmc' | 'shared' | 'scav';
export const FACTIONS: Faction[] = ['pmc', 'shared', 'scav'];
export type Show = Record<Faction, boolean> & { spawns: boolean; quests: boolean; loot: boolean };

/** Сколько слоёв из панели «Слои» включено и видно на этой карте. Выходы, квесты и боссы не считаем: они снаружи.
 *  Слой, точек которого на карте нет, тоже: игрок нажал бы на «Слои 3» и увидел два. */
export function extraLayersOn(show: Show, poiOn: Partial<Record<PoiKind, boolean>>, poiCount: Partial<Record<PoiKind, number>>, hasImage: boolean): number {
  let n = show.spawns ? 1 : 0;
  if (!hasImage) return n;
  if (show.loot) n++;
  for (const k of Object.keys(poiCount) as PoiKind[]) if (k !== 'boss' && poiCount[k] && poiOn[k]) n++;
  return n;
}

/** Кнопка «Выходы»: включена хотя бы одна группа — выключает все; иначе возвращает прошлый набор (last) или все три */
export function toggleExtracts(show: Show, last: Faction[]): Show {
  const on = FACTIONS.some((f) => show[f]);
  const back = last.length ? last : FACTIONS;
  return { ...show, ...Object.fromEntries(FACTIONS.map((f) => [f, !on && back.includes(f)])) };
}

/** Числа открытых квестов для ленты карт: у варианта («Ночной Завод») — число его основной карты */
export function pickerCounts(names: string[], groups: MapGroup<unknown>[]): Record<string, number> {
  const per = new Map(groups.map((g) => [g.map, g.tasks.length]));
  return Object.fromEntries(names.map((n) => [n, per.get(canonMap(n)) || 0]));
}
