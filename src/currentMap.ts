// Одна выбранная карта на «Рейд», «Карты» и Главную.
// Хранится в localStorage вместе со временем выбора: «<время>|<карта>», карта — normalizedName (старые записи — название).
// Рейд из логов позже выбора важнее: игрок уже сходил на другую карту.
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { GameMode } from './api';
import { readRaids, locName } from './logimport';
import { canonMap } from './mapQuests';
import { K } from './storage';

export type MapLite = { id: string; name: string; normalizedName: string; nameId?: string };
/** map — normalizedName или название карты */
export type SavedMap = { map: string; at: number };
/** Рейд из логов: map — id локации из игры (bigmap, factory4_night) */
export type RaidLite = { map: string; t: number };

export const CURRENT_MAP_KEY = K.map.current;
/** До общей карты: выбор «Рейда» (sessionStorage, «<время>|<название>») и «Карт» (localStorage, normalizedName) */
const OLD_RAID_KEY = 's:raid:map';
const OLD_MAPS_KEY = 'map';
/** Переход на «Карты» по ссылке: из «Квестов», «Терминала» и поиска. Пишут их другие файлы */
const LINK_KEYS = { id: 'mapById', name: 'mapByName', task: 'mapTask' } as const;

export const encodeMap = (p: SavedMap) => `${Math.round(p.at)}|${p.map}`;
export function decodeMap(raw: string | null): SavedMap | null {
  const i = (raw || '').indexOf('|');
  if (!raw || i <= 0) return null;
  const at = Number(raw.slice(0, i));
  const map = raw.slice(i + 1);
  return Number.isFinite(at) && map ? { map, at } : null;
}

// localStorage бывает забит кэшем данных: не записалось — помним до перезагрузки страницы
let memory: SavedMap | null = null;

export function readSavedMap(): SavedMap | null {
  let saved: SavedMap | null = null;
  try { saved = decodeMap(localStorage.getItem(CURRENT_MAP_KEY)); } catch { /* хранилище недоступно */ }
  if (memory && (!saved || memory.at > saved.at)) return memory;
  if (saved) return saved;
  try { const old = decodeMap(sessionStorage.getItem(OLD_RAID_KEY)); if (old) return old; } catch { /* ignore */ }
  // Когда выбрали карту на «Картах», раньше не записывали — любой рейд из логов считаем более поздним
  try { const old = localStorage.getItem(OLD_MAPS_KEY); if (old) return { map: old, at: 0 }; } catch { /* ignore */ }
  return null;
}

/** Запомнить карту. Незавершённый переход по старой ссылке при этом отменяется: выбор новее */
export function saveMap(map: string, at = Date.now()): SavedMap {
  const v = { map, at };
  try { localStorage.setItem(CURRENT_MAP_KEY, encodeMap(v)); memory = null; } catch { memory = v; }
  clearLink();
  return v;
}

const clearLink = () => { try { Object.values(LINK_KEYS).forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ } };

/** Карта по normalizedName, id или названию; по названию варианта, которого нет в списке, — основная карта */
export function findMap<M extends MapLite>(maps: M[], key: string): M | undefined {
  if (!key) return undefined;
  const c = canonMap(key);
  return maps.find((m) => m.normalizedName === key || m.id === key) || maps.find((m) => m.name === key)
    || maps.find((m) => m.name === c) || maps.find((m) => canonMap(m.name) === c);
}

/** Карта рейда: по id из игры (различает дневной и ночной Завод), иначе по названию */
const raidMap = <M extends MapLite>(maps: M[], raid: RaidLite) =>
  maps.find((m) => m.nameId?.toLowerCase() === raid.map.toLowerCase()) || findMap(maps, locName(raid.map));

/** Последний рейд по времени (в логах порядок не гарантирован) */
export function lastRaid<R extends { t: number }>(raids: R[]): R | null {
  let best: R | null = null;
  for (const r of raids) if (r && Number.isFinite(r.t) && (!best || r.t > best.t)) best = r;
  return best;
}

/**
 * Какую карту показать: последний рейд из логов, если он позже выбора; иначе выбранная; иначе best —
 * где больше всего открытых квестов; пока его нет — первая по алфавиту.
 * Карты, которой нет в списке, не возвращаем. chosen — карту выбрал игрок или рейд, а не сайт.
 */
export function resolveMap<M extends MapLite>(maps: M[], raid: RaidLite | null, saved: SavedMap | null, best = ''): { map: M | undefined; chosen: boolean } {
  const pick = saved ? findMap(maps, saved.map) : undefined;
  const played = raid ? raidMap(maps, raid) : undefined;
  if (played && (!pick || raid!.t > saved!.at)) return { map: played, chosen: true };
  if (pick) return { map: pick, chosen: true };
  const top = findMap(maps, best);
  if (top) return { map: top, chosen: false };
  const first = [...maps].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return { map: first.find((m) => canonMap(m.name) === m.name) || first[0], chosen: false };
}

/** Переход по ссылке «На карте →»: карта и квест, который выделить. Ключи одноразовые — сразу удаляются */
export function takeMapLink<M extends MapLite>(maps: M[]): { map: M; task: string } | null {
  if (!maps.length) return null;
  let id = '', name = '', task = '';
  try {
    id = localStorage.getItem(LINK_KEYS.id) || ''; name = localStorage.getItem(LINK_KEYS.name) || ''; task = localStorage.getItem(LINK_KEYS.task) || '';
  } catch { return null; }
  clearLink();
  const map = findMap(maps, id) || findMap(maps, name);
  return map ? { map, task } : null;
}

/** Выбранная карта для страницы. pick принимает normalizedName, id или название.
 *  best — карта, где больше всего открытых квестов ('' — ещё не посчитано). Берём первое значение и держим его, пока
 *  страница открыта: иначе, отмечая квесты, игрок терял бы карту из-под рук. */
export function useCurrentMap<M extends MapLite>(maps: M[], mode: GameMode, best = '') {
  const held = useRef({ mode, best: '' });
  if (held.current.mode !== mode) held.current = { mode, best: '' };
  if (!held.current.best) held.current.best = best;
  const top = held.current.best;
  const [saved, setSaved] = useState(readSavedMap);
  const raid = useMemo(() => lastRaid(readRaids(mode)), [mode]);
  const { map, chosen } = useMemo(() => resolveMap(maps, raid, saved, top), [maps, raid, saved, top]);
  // Часы игры могут спешить: выбор игрока всё равно новее уже известного рейда
  const pick = useCallback((key: string) => setSaved(saveMap(findMap(maps, key)?.normalizedName || key, Math.max(Date.now(), (raid?.t || 0) + 1))), [maps, raid]);
  return { map, name: map ? canonMap(map.name) : '', chosen, raid, pick };
}

/** Прокрутить ленту чипов к выбранному. Двигаем только саму ленту: страница не прыгает */
export function useChipInView(ref: RefObject<HTMLElement>, key: string) {
  useLayoutEffect(() => {
    const box = ref.current;
    const chip = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !chip || box.scrollWidth <= box.clientWidth) return;
    const b = box.getBoundingClientRect(), c = chip.getBoundingClientRect();
    box.scrollLeft += c.left - b.left - (b.width - c.width) / 2;
  }, [ref, key]);
}
