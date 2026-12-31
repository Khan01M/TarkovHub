// Места ООН: что на картах переделали под ООН — посты, лагеря, техника, наблюдательные точки.
// Это ориентиры на местности. Отрядов ООН здесь нет: в PvE их нет в игре, а их точки появления (season02untar*) — не посты.
// Место без надёжных координат сюда не пишем; координаты на глаз — с approx, на сайте будет «примерно».
import { mapKey } from './mapFloors';
import { isUnExit, type ExitMark } from './mapExits';

export type UnKind = 'post' | 'camp' | 'tent' | 'vehicle' | 'lookout';
export type UnPlace = {
  /** normalizedName карты: 'shoreline', 'customs'… */
  map: string;
  name: string;
  kind: UnKind;
  x: number; z: number;
  /** Откуда знаем место: от игрока или из открытых источников */
  source: 'player' | 'web';
  approx?: true;
};

export const UN_KIND: Record<UnKind, string> = { post: 'Пост', camp: 'Лагерь', tent: 'Палатка', vehicle: 'Техника', lookout: 'Наблюдательная точка' };

// Точные — координаты выходов из json.tarkov.dev (pve/maps), примерные — ориентир из гайдов; сверено 31.12.2026.
export const UN_PLACES: UnPlace[] = [
  { map: 'customs', name: 'Блокпост ООН у Большой красной', kind: 'post', x: -336, z: -86, source: 'web' },
  { map: 'customs', name: 'Пост ООН у Новой заправки', kind: 'lookout', x: 497, z: 110, source: 'web', approx: true },
  { map: 'interchange', name: 'Блокпост ООН у ОЛИ', kind: 'post', x: -322, z: 267, source: 'web' },
  { map: 'shoreline', name: 'Блокпост ООН на дороге к Таможне', kind: 'post', x: -859, z: 0, source: 'web' },
  { map: 'shoreline', name: 'Лагерь ООН за Санаторием', kind: 'camp', x: -258, z: -71, source: 'web', approx: true },
  { map: 'lighthouse', name: 'Северный блокпост ООН', kind: 'post', x: 115, z: -989, source: 'web' },
  { map: 'lighthouse', name: 'Блокпост ООН у туннеля на Южную дорогу', kind: 'post', x: -296, z: 421, source: 'web', approx: true },
  { map: 'streets-of-tarkov', name: 'Блокпост ООН у выставочного комплекса', kind: 'post', x: 213, z: -105, source: 'web' },
  { map: 'woods', name: 'Северный блокпост ООН', kind: 'post', x: -557, z: -67, source: 'web' },
  { map: 'woods', name: 'Южный блокпост ООН', kind: 'post', x: -536, z: 287, source: 'web' },
  // Сам лагерь в данных не подписан; точка — зона квеста «Захват аванпоста», которая по вики в лагере МЧС
  { map: 'woods', name: 'Лагерь МЧС: вертолёт и техника ООН', kind: 'camp', x: -199, z: 222, source: 'player', approx: true },
  { map: 'woods', name: 'Палатка ООН в деревне диких', kind: 'tent', x: -61, z: -765, source: 'web', approx: true },
];

/** Места этой карты (у ночного Завода и Эпицентра 21+ — те же, что у основной) */
export const unPlacesOn = (map: string, all: UnPlace[] = UN_PLACES) => all.filter((p) => mapKey(p.map) === mapKey(map));
export const unSub = (p: UnPlace) => UN_KIND[p.kind] + (p.approx ? (p.source === 'web' ? ' · примерно, по гайдам' : ' · место отмечено примерно') : '');

/**
 * Точное место ООН, где уже стоит метка выхода, вторым значком не рисуем: отмечаем сам выход.
 * Если в подписи выхода ООН нет (видно только выход Дикого), название места добавляем строкой.
 * hidden — номера мест, которые показывает выход.
 */
export function markUnExits(exits: ExitMark[], places: { i: number; x: number; z: number; label: string; approx?: true }[]): { exits: ExitMark[]; hidden: Set<number> } {
  const hidden = new Set<number>();
  const out = exits.slice();
  for (const p of places) {
    if (p.approx) continue;
    const at = out.findIndex((m) => Math.hypot(m.x - p.x, m.z - p.z) <= 15);
    if (at < 0) continue;
    hidden.add(p.i);
    const m = out[at];
    out[at] = { ...m, un: true, rows: m.names.some(isUnExit) ? m.rows : [...m.rows, { name: p.label, factions: [] }] };
  }
  return { exits: out, hidden };
}
