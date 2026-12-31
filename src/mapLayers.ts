// Дополнительные слои карты по данным tarkov.dev: боссы, снайперы, схроны, контейнеры, двери с ключами,
// опасные зоны (мины, снайперский огонь), рубильники, переходы, стационарное оружие.
// Это справка «где бывает», а не то, что происходит в текущем рейде.
import { datasetRaw, loadItems, getGameMode, MOB_RU } from './api';
import type { GameMode, Item } from './api';
import { unPlacesOn, unSub, type UnPlace } from './mapUn';

export type PoiKind = 'boss' | 'un' | 'aipmc' | 'sniper' | 'stash' | 'container' | 'lock' | 'hazard' | 'switch' | 'transit' | 'stationary';
export type Poi = {
  kind: PoiKind;
  x: number; z: number;
  /** Высота: по ней этаж */
  y?: number;
  label: string;
  /** Подробности для панели: шанс босса, ключ от двери, что внутри контейнера */
  sub?: string;
  icon?: string;
  /** Босс: шанс, что он будет в рейде, зона появления и страница в «Боссах» */
  chance?: number; zone?: string; slug?: string;
  /** Координаты на глаз */
  approx?: true;
  /** Контур зоны (опасные зоны, переходы) */
  outline?: [number, number][];
};

export const POI_META: Record<PoiKind, { label: string; hint: string; glyph: string; /** как .poi-* в styles.css */ color: string }> = {
  boss: { label: 'Боссы', hint: 'Где может появиться босс и с каким шансом', glyph: '☠', color: '#e0533d' },
  un: { label: 'Места ООН', hint: 'Что на карте переделано под ООН: посты, лагеря, техника. Ориентиры на местности; место на выходе отмечено белым кольцом выхода', glyph: '⚑', color: '#e6ebe8' },
  aipmc: { label: 'Боты-ЧВК', hint: 'Где могут появиться боты USEC и BEAR', glyph: 'Ч', color: '#8fb08a' },
  sniper: { label: 'Снайперы', hint: 'Позиции снайперов-диких', glyph: '◎', color: '#b9534a' },
  stash: { label: 'Схроны', hint: 'Закопанные ящики, бочки и схроны', glyph: '⛁', color: '#d6b35a' },
  container: { label: 'Контейнеры', hint: 'Все контейнеры: ящики, сумки, сейфы, трупы', glyph: '▪', color: '#9b8366' },
  lock: { label: 'Ключи', hint: 'Запертые двери и какой ключ нужен', glyph: '⚿', color: '#e8c547' },
  hazard: { label: 'Опасные зоны', hint: 'Минные поля и зоны снайперского огня', glyph: '⚠', color: '#f08a3c' },
  switch: { label: 'Рубильники', hint: 'Рубильники и кнопки: свет, двери, выходы', glyph: '⏻', color: '#7fd0c8' },
  transit: { label: 'Переходы', hint: 'Переходы на другие карты', glyph: '⇄', color: '#4fa3d9' },
  stationary: { label: 'Пулемёты', hint: 'Стационарное оружие: пулемёты и гранатомёты', glyph: '✚', color: '#a7b0a7' },
};
export const POI_KINDS = Object.keys(POI_META) as PoiKind[];

const STASH_TYPES = new Set(['5d6d2b5486f774785c2ba8ea', '5d6d2bb386f774785b07a77a', '5d07b91b86f7745a077a9432']);

const cache: Record<string, Promise<Record<string, Poi[]>>> = {};
export function loadPois(): Promise<Record<string, Poi[]>> {
  const mode = getGameMode();
  return (cache[mode] ||= build().catch((e) => { delete cache[mode]; throw e; }));
}

/** Слой включён: игрок выбрал сам, иначе по умолчанию — боссы и места ООН */
export const poiEnabled = (on: Partial<Record<PoiKind, boolean>>, k: PoiKind) => on[k] ?? (k === 'boss' || k === 'un');

/** Бойцы ООН бывают только в «Сезоне»: в PvE и обычном режиме их в игре нет, даже если точки есть в данных */
export const isUnTroop = (mob: string) => /^untar/i.test(mob);
/** Точка появления, заведённая в данных только под отряды ООН */
const unTroopSpawn = (cats: string[]) => cats.some((c) => /^season\d+untar/i.test(c)) && cats.every((c) => c === 'boss' || /^season\d+untar/i.test(c));

const list = (x: any): any[] => (Array.isArray(x) ? x : Object.values(x || {}));
const pct = (n: number) => `${Math.round(n * 100)}%`;

export function buildPois(data: any, ru: Record<string, string> | null, byId: Record<string, Pick<Item, 'name' | 'iconLink'>>, mode: GameMode = 'pve', unPlaces?: UnPlace[]): Record<string, Poi[]> {
  const t = (k: string | undefined) => (k ? ru?.[k] || k : '');
  const season = mode === 'pvp-season';
  const contName: Record<string, string> = {};
  for (const c of list(data.lootContainers)) contName[c.id] = t(c.name);
  const mobs: Record<string, any> = data.mobs || {};
  const statName: Record<string, string> = {};
  for (const s of list(data.stationaryWeapons)) statName[s.id] = t(s.name) || byId[s.id]?.name || '';
  const out: Record<string, Poi[]> = {};
  for (const m of list(data.maps)) {
    const pts: Poi[] = [];
    const pos = (p: any) => (p && Number.isFinite(p.x) && Number.isFinite(p.z) ? { x: p.x, z: p.z, ...(Number.isFinite(p.y) ? { y: p.y } : {}) } : null);
    const outline = (o: any): [number, number][] | undefined => (Array.isArray(o) && o.length > 2 ? o.map((p: any) => [p.x, p.z] as [number, number]) : undefined);
    // Боссы: зона появления → точки с категорией boss из spawns
    const bossSpawns: Record<string, any[]> = {};
    for (const s of m.spawns || []) if ((s.categories || []).includes('boss') && s.zoneName && (season || !unTroopSpawn(s.categories)) && pos(s.position)) (bossSpawns[s.zoneName] ||= []).push(s.position);
    const seen = new Set<string>();
    // Один моб бывает записан с разными шансами — оставляем больший
    for (const b of [...(m.bosses || [])].sort((x: any, y: any) => (y.spawnChance || 0) - (x.spawnChance || 0))) {
      if (isUnTroop(b.mob) && !season) continue;
      const name = (MOB_RU[b.mob] || t(mobs[b.mob]?.name) || t(b.mob)).replace(/\s+/g, ' ');
      const kind: PoiKind = /^pmc(usec|bear)$/i.test(b.mob) ? 'aipmc' : 'boss';
      for (const l of b.spawnLocations || []) {
        const ps = (l.positions || []).length ? l.positions : bossSpawns[l.spawnKey] || [];
        for (const p of ps) {
          const q = pos(p);
          const key = `${b.mob}:${Math.round(q?.x ?? 0)}:${Math.round(q?.z ?? 0)}`;
          if (!q || seen.has(key)) continue;
          seen.add(key);
          pts.push({ kind, ...q, label: name, chance: b.spawnChance || 0, zone: l.spawnKey, slug: mobs[b.mob]?.normalizedName, sub: `Шанс появления ${pct(b.spawnChance || 0)} · здесь ${pct(l.chance || 0)} · ${t(l.name)}` });
        }
      }
    }
    for (const s of m.spawns || []) {
      const q = pos(s.position);
      if (q && (s.categories || []).includes('sniper')) pts.push({ kind: 'sniper', ...q, label: 'Снайпер-дикий', sub: t(s.zoneName) });
    }
    for (const c of m.lootContainers || []) {
      const q = pos(c.position);
      if (!q) continue;
      const name = contName[c.lootContainer] || 'Контейнер';
      pts.push({ kind: STASH_TYPES.has(c.lootContainer) ? 'stash' : 'container', ...q, label: name });
    }
    for (const l of m.locks || []) {
      const q = pos(l.position);
      if (!q) continue;
      const key = byId[l.key];
      pts.push({ kind: 'lock', ...q, label: key?.name || 'Нужен ключ', icon: key?.iconLink,
        sub: (l.lockType === 'container' ? 'Запертый контейнер' : l.lockType === 'trunk' ? 'Багажник' : 'Запертая дверь') + (l.needsPower ? ' · нужен свет' : '') });
    }
    for (const h of m.hazards || []) {
      const q = pos(h.position);
      if (q) pts.push({ kind: 'hazard', ...q, label: t(h.name) || (h.hazardType === 'minefield' ? 'Минное поле' : 'Опасная зона'), outline: outline(h.outline),
        sub: h.hazardType === 'minefield' ? 'Мины: подрыв на ноги' : h.hazardType === 'sniper' ? 'Обстрел снайпера при входе' : undefined });
    }
    for (const s of m.switches || []) {
      const q = pos(s.position);
      if (q) pts.push({ kind: 'switch', ...q, label: t(s.name) && !/^switch_|^custom_/i.test(t(s.name)) ? t(s.name) : 'Рубильник',
        sub: s.switchType === 'Open' ? 'Открывает дверь или выход' : s.switchType === 'PowerGenerator' ? 'Включает свет' : undefined });
    }
    for (const tr of m.transits || []) {
      const q = pos(tr.position);
      if (q) pts.push({ kind: 'transit', ...q, label: t(tr.description) || 'Переход', outline: outline(tr.outline) });
    }
    for (const s of m.stationaryWeapons || []) {
      const q = pos(s.position);
      if (q) pts.push({ kind: 'stationary', ...q, label: statName[s.stationaryWeapon] || 'Стационарное оружие' });
    }
    for (const p of unPlacesOn(m.normalizedName, unPlaces)) pts.push({ kind: 'un', x: p.x, z: p.z, label: p.name, sub: unSub(p), ...(p.approx ? { approx: true as const } : {}) });
    out[m.normalizedName] = pts;
  }
  return out;
}

async function build() {
  const [{ data, ru }, { items }] = await Promise.all([datasetRaw('maps'), loadItems()]);
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  return buildPois(data, ru, byId, getGameMode());
}
