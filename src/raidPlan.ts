// Страница «Рейд» (план на рейд): чистая логика без React — что показать для выбранной карты.
// Квесты — по полю Task.maps (questFilters.onMap), доступность — та же, что на «Квестах» (questAvail),
// «взят» у тиммейтов — together.isTaken, шаги сюжета — CHAPTER_INFO по названию карты в начале шага.
import { onMap } from './questFilters';
import { isTaken } from './together';
import { CHAPTER_INFO, stepKey, type ChapterInfo } from './story';
import { STORY_CHAPTERS } from './guides';
import { chapterKey } from './terminal';

type Marks = { has(key: string): boolean };
type Done = Record<string, boolean | undefined>;

// ---------- карты ----------

/** Варианты одной локации — одна карта плана: «Ночной Завод», «Завод (ночь)» → «Завод»,
 *  «Эпицентр 21+» → «Эпицентр», «Лаборатория (Dark)» → «Лаборатория», «… (заражённая)» → без пометки. */
export function canonMap(name: string): string {
  let s = (name || '').trim();
  s = s.replace(/\s*\((ночь|dark|заражённая|зараженная)\)\s*$/i, '');
  s = s.replace(/\s*\d+\+$/, '');
  s = s.replace(/^ночн(ой|ая|ое)\s+/i, '');
  // «завод» после «Ночной » — с большой буквы, как в остальных названиях
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** Карты для чипов: без вариантов и повторов, по алфавиту */
export function mapChoices(names: string[]): string[] {
  const set = new Set<string>();
  for (const n of names) { const c = canonMap(n); if (c) set.add(c); }
  return [...set].sort((a, b) => a.localeCompare(b, 'ru'));
}

/** Выбор карты в sessionStorage: «<время выбора>|<карта>» */
export const RAID_MAP_KEY = 's:raid:map';
export type Pick = { map: string; at: number };
export const encodePick = (p: Pick) => `${Math.round(p.at)}|${p.map}`;
export function decodePick(raw: string): Pick | null {
  const i = raw.indexOf('|');
  if (i <= 0) return null;
  const at = Number(raw.slice(0, i));
  const map = raw.slice(i + 1);
  return Number.isFinite(at) && map ? { map, at } : null;
}

/**
 * Карта по умолчанию: последний рейд из логов, если он позже ручного выбора в этой сессии;
 * иначе выбранная вручную; иначе первая из списка. Карты, которой нет в choices, не возвращаем.
 * raidMap — уже переведённое название (logimport.locName).
 */
export function defaultMap(choices: string[], lastRaid: { map: string; t: number } | null, saved: Pick | null): string {
  const ok = (m?: string | null) => (m && choices.includes(m) ? m : '');
  const raid = lastRaid ? ok(canonMap(lastRaid.map)) : '';
  const pick = saved ? ok(saved.map) : '';
  if (raid && (!pick || lastRaid!.t > saved!.at)) return raid;
  return pick || raid || choices[0] || '';
}

/** Последний рейд по времени (в логах порядок не гарантирован) */
export function lastRaid<R extends { t: number }>(raids: R[]): R | null {
  let best: R | null = null;
  for (const r of raids) if (r && Number.isFinite(r.t) && (!best || r.t > best.t)) best = r;
  return best;
}

// ---------- мои квесты ----------

type QTask = { id: string; name: string; map: string | null; maps?: string[] };
type AvailLite = { state: 'done' | 'open' | 'locked'; active?: boolean };

export type MyQuest<T> = { task: T; taken: boolean };

/** Мои квесты на карте: сначала взятые («a:»), потом открытые; внутри — по названию.
 *  avail — questAvail.availabilityFor по квестам своей фракции (чужих там нет — они и не попадут). */
export function myQuests<T extends QTask>(tasks: T[], avail: Record<string, AvailLite | undefined>, map: string): MyQuest<T>[] {
  if (!map) return [];
  return tasks
    .filter((t) => avail[t.id]?.state === 'open' && onMap(t, map))
    .map((t) => ({ task: t, taken: !!avail[t.id]?.active }))
    .sort((a, b) => Number(b.taken) - Number(a.taken) || a.task.name.localeCompare(b.task.name, 'ru'));
}

/** Цели квеста на этой карте и сколько — на других. objMaps — id карт каждой цели (из questdata);
 *  цель без карт относится к любой карте; без objMaps (данные ещё грузятся) — все цели «здесь». */
export function splitObjectives<O extends { id: string }>(objectives: O[], objMaps: Record<string, string[]> | null, mapIds: Set<string>): { here: O[]; other: number } {
  if (!objMaps) return { here: objectives, other: 0 };
  const here: O[] = [];
  let other = 0;
  for (const o of objectives) {
    const m = objMaps[o.id];
    if (!m || !m.length || m.some((id) => mapIds.has(id))) here.push(o); else other++;
  }
  return { here, other };
}

/** Название главы: русское, если есть, иначе как в списке глав */
export const chapterTitle = (name: string, ru?: string) => ru || name;

// ---------- команда ----------

export type Mate = { userId: string; name: string; done: Marks; me?: boolean };
export type TeamQuest<T> = { task: T; mates: string[]; withMe: boolean };

/** Квесты карты, взятые у тиммейтов; withMe — взят и у меня («можно вместе»).
 *  Сначала «можно вместе», потом у кого больше тиммейтов, потом по названию. */
export function teamQuests<T extends QTask>(tasks: T[], map: string, me: Marks, mates: Mate[]): TeamQuest<T>[] {
  if (!map) return [];
  const others = mates.filter((m) => !m.me);
  if (!others.length) return [];
  const out: TeamQuest<T>[] = [];
  for (const t of tasks) {
    if (!onMap(t, map)) continue;
    const who = others.filter((m) => isTaken(m.done, t.id)).map((m) => m.name);
    if (who.length) out.push({ task: t, mates: who, withMe: isTaken(me, t.id) });
  }
  return out.sort((a, b) => Number(b.withMe) - Number(a.withMe) || b.mates.length - a.mates.length || a.task.name.localeCompare(b.task.name, 'ru'));
}

// ---------- сюжет ----------

/** Как карта называется в текстах шагов (кроме самого названия) */
const STEP_ALIASES: Record<string, string[]> = {
  'Улицы Таркова': ['улицы'],
  'Эпицентр': ['ground zero'],
  'Лаборатория': ['лаба'],
  'Завод': ['ночной завод'],
};
const low = (s: string) => s.toLowerCase().replace(/ё/g, 'е');
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Шаг сюжета про эту карту: текст начинается с её названия («Таможня — …», «Берег: …», «Берег, дом Председателя: …»)
 * или содержит его в начале следующего предложения с двоеточием («Лес: починить… Маяк: прочитать…»).
 * Без регистра; «Лес» не совпадает с «Лесу» и «Лесной».
 */
export function stepOnMap(text: string, map: string): boolean {
  if (!text || !map) return false;
  const c = canonMap(map);
  const names = [...new Set([map, c, ...(STEP_ALIASES[c] || [])])].map(low).map(esc);
  const alt = names.join('|');
  const t = low(text);
  // в начале шага: после названия — тире, двоеточие, запятая, пробел+тире или конец
  if (new RegExp(`^(?:${alt})(?=\\s*[—–:,-]|\\s*$)`).test(t)) return true;
  // в начале следующего предложения — только с двоеточием
  return new RegExp(`[.;!?]\\s+(?:${alt})\\s*:`).test(t);
}

export type StoryStep = { slug: string; chapter: string; index: number; text: string; key: string };

/** Неотмеченные шаги незавершённых глав про эту карту, в порядке глав */
export function storySteps(
  done: Done, map: string,
  chapters: { slug: string; name: string }[] = STORY_CHAPTERS,
  info: Record<string, ChapterInfo> = CHAPTER_INFO,
): StoryStep[] {
  if (!map) return [];
  const out: StoryStep[] = [];
  for (const c of chapters) {
    if (done[chapterKey(c.slug)]) continue;
    const ci = info[c.slug];
    (ci?.steps || []).forEach((text, i) => {
      const key = stepKey(c.slug, i);
      if (!done[key] && stepOnMap(text, map)) out.push({ slug: c.slug, chapter: chapterTitle(c.name, ci?.ru), index: i, text, key });
    });
  }
  return out;
}

// ---------- что взять с собой ----------

/** Цель квеста из questdata (данные «Обзора»): карты — id, ключи/маркер/закладка — id предметов */
type KitObjective = { id: string; maps: string[]; keys: string[][]; marker?: string; plant: string[]; count?: number };
type KitTask = { id: string; name: string; map: string | null; objectives: KitObjective[] };

export type KitKey = { id: string; alts: string[]; tasks: string[] };
export type KitItem = { id: string; n: number; kind: 'marker' | 'plant'; tasks: string[] };
export type Kit = { keys: KitKey[]; items: KitItem[] };

/** Ключи, маркеры и закладки для квестов на этой карте (mapIds — id карты и её вариантов).
 *  Выполненные цели («o:<id>») не считаются; цель без карт относится к любой карте. */
export function raidKit(tasks: KitTask[], mapIds: Set<string>, done: Done): Kit {
  const keys: KitKey[] = [];
  const items: KitItem[] = [];
  const addTask = (list: string[], name: string) => { if (!list.includes(name)) list.push(name); };
  for (const t of tasks) {
    for (const o of t.objectives) {
      if (done['o:' + o.id]) continue;
      const here = o.maps.length ? o.maps.some((m) => mapIds.has(m)) : true;
      if (!here) continue;
      for (const alts of o.keys) {
        if (!alts.length) continue;
        const k = keys.find((x) => x.id === alts[0]) || (keys.push({ id: alts[0], alts: alts.slice(1), tasks: [] }), keys[keys.length - 1]);
        addTask(k.tasks, t.name);
      }
      const add = (id: string, kind: KitItem['kind']) => {
        const n = Math.max(1, o.count || 1);
        const x = items.find((y) => y.id === id && y.kind === kind);
        if (x) { x.n += n; addTask(x.tasks, t.name); } else items.push({ id, n, kind, tasks: [t.name] });
      };
      if (o.marker) add(o.marker, 'marker');
      for (const p of o.plant) add(p, 'plant');
    }
  }
  return { keys, items };
}

type GiveTask = { id: string; name: string; objectives: { id: string; description: string; give?: { items: string[]; count: number; fir: boolean } }[] };
export type GiveRow = { task: string; text: string; count: number; fir: boolean; key: string };

/** Что сдать торговцу по квестам карты: сначала «найденное в рейде» (его ищут в рейде), выполненные цели — нет */
export function giveList(tasks: GiveTask[], done: Done): GiveRow[] {
  const out: GiveRow[] = [];
  for (const t of tasks) for (const o of t.objectives) {
    if (!o.give || done['o:' + o.id]) continue;
    out.push({ task: t.name, text: o.description, count: o.give.count, fir: o.give.fir, key: o.id });
  }
  return out.sort((a, b) => Number(b.fir) - Number(a.fir));
}

// ---------- боссы ----------

const RU = /[а-яё]/i;
type BossIn = { name: string; normalizedName: string; spawnChance: number; spawnLocations: { name: string; chance: number }[]; escorts: { name: string; count: number }[] };
export type BossRow = { name: string; slug: string; chance: number; places: { name: string; chance: number }[]; escorts: { name: string; count: number }[] };

/** Боссы карты: повторы по имени сливаются (шанс — наибольший, места — без повторов), по убыванию шанса */
export function bossRows(bosses: BossIn[]): BossRow[] {
  const by = new Map<string, BossRow>();
  for (const b of bosses || []) {
    if (!b?.name) continue;
    const r = by.get(b.name) || { name: b.name, slug: b.normalizedName, chance: 0, places: [], escorts: [] };
    r.chance = Math.max(r.chance, b.spawnChance || 0);
    for (const l of b.spawnLocations || []) {
      const p = r.places.find((x) => x.name === l.name);
      // Зоны без русского имени (GateTowerRight и т.п.) не показываем
      if (!l.name || !RU.test(l.name)) continue;
      if (p) p.chance = Math.max(p.chance, l.chance || 0); else r.places.push({ name: l.name, chance: l.chance || 0 });
    }
    for (const e of b.escorts || []) if (e.name && e.count > 0 && !r.escorts.some((x) => x.name === e.name)) r.escorts.push(e);
    by.set(b.name, r);
  }
  for (const r of by.values()) r.places.sort((a, b) => b.chance - a.chance);
  return [...by.values()].sort((a, b) => b.chance - a.chance || a.name.localeCompare(b.name, 'ru'));
}

/** «35%»; шанс в данных — доля 0..1 */
export const pct = (x: number) => `${Math.round((x || 0) * 100)}%`;
