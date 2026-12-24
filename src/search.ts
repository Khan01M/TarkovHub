// Глобальный поиск: разделы, предметы, квесты, карты, боссы, гайды — одной строкой.
// Чистая логика без React и сети: данные передаёт окно поиска (components/GlobalSearch.tsx).
import { norm } from './ui';
import type { Route } from './routes';
import { actions, ROUTE_WORDS } from './searchWords';
import type { Act } from './searchWords';

export type HitKind = 'action' | 'route' | 'item' | 'quest' | 'map' | 'boss' | 'guide';
export type Hit = {
  kind: HitKind;
  /** Уникален внутри группы */
  id: string;
  title: string;
  sub?: string;
  /** Куда вести: hash-адрес. У предмета нет — открывается окно предмета */
  href?: string;
  icon?: string;
  /** Только у пунктов-действий */
  act?: Act;
};
export type HitGroup = { kind: HitKind; title: string; hits: Hit[] };

export type SearchSource = {
  routes: Route[];
  items?: { id: string; name: string; shortName: string; iconLink?: string; avg24hPrice?: number }[];
  quests?: { id: string; name: string; trader: string }[];
  maps?: { id: string; name: string; normalizedName?: string }[];
  traders?: { id: string; name: string; slug?: string }[];
  bosses?: { name: string; normalizedName: string }[];
  guides?: { id: string; title: string; tag: string; summary: string }[];
};

/** Сколько символов нужно для поиска по данным; разделы ищутся с первого символа */
export const MIN_QUERY = 2;
export const LIMITS: Record<HitKind, number> = { action: 4, route: 4, item: 8, quest: 6, map: 4, boss: 4, guide: 4 };
const TITLES: Record<HitKind, string> = {
  action: 'Действия', route: 'Разделы', item: 'Предметы', quest: 'Квесты', map: 'Карты', boss: 'Боссы', guide: 'Гайды',
};

/** Разбивает запрос на слова (без пустых), регистр и ё не важны. У русских слов от 4 букв
 *  отбрасываем последнюю гласную или ь: «соль» найдёт «соли», «таможня» — «таможне» */
export const tokens = (q: string) => norm(q).split(/[\s,.;:!?«»"()]+/).filter(Boolean)
  .map((w) => (w.length >= 4 && /[а-я][аеиоуыэюяьй]$/.test(w) ? w.slice(0, -1) : w));

/**
 * Насколько текст подходит под слова запроса: меньше — лучше, null — не подходит.
 * Каждое слово должно встретиться: 0 — текст начинается со слова, 1 — с него начинается
 * какое-то слово текста, 2 — просто входит. Итог — сумма по словам.
 */
export function score(text: string, words: string[]): number | null {
  const t = norm(text);
  if (!words.length) return null;
  let sum = 0;
  for (const w of words) {
    const i = t.indexOf(w);
    if (i < 0) return null;
    if (i === 0) continue;
    const wordStart = new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u').test(t);
    sum += wordStart ? 1 : 2;
  }
  return sum;
}

/** Лучший счёт по нескольким полям (название, короткое имя…) */
const best = (fields: (string | undefined)[], words: string[]) => {
  let s: number | null = null;
  for (const f of fields) {
    if (!f) continue;
    const v = score(f, words);
    if (v !== null && (s === null || v < s)) s = v;
  }
  return s;
};

function rank<T>(list: T[], fields: (x: T) => (string | undefined)[], name: (x: T) => string, words: string[], limit: number) {
  const scored: { x: T; s: number }[] = [];
  for (const x of list) {
    const s = best(fields(x), words);
    if (s !== null) scored.push({ x, s });
  }
  scored.sort((a, b) => a.s - b.s || name(a.x).length - name(b.x).length || name(a.x).localeCompare(name(b.x), 'ru'));
  return scored.slice(0, limit).map((v) => v.x);
}

/** Пункты-действия: каждое слово запроса — начало какого-то слова (середина слова не считается) */
function findActions(words: string[], { maps, traders }: SearchSource): Hit[] {
  const found = actions(maps, traders).flatMap((a) => {
    if (a.need && !words.some((w) => a.need!.some((n) => w.startsWith(n)))) return [];
    const text = `${a.title} ${a.words}`;
    const each = words.map((w) => score(text, [w]));
    return each.every((s) => s !== null && s < 2) ? [{ a, s: each.reduce<number>((sum, s) => sum + s!, 0) }] : [];
  });
  found.sort((x, y) => x.s - y.s);
  return found.slice(0, LIMITS.action)
    .map(({ a }) => ({ kind: 'action', id: a.id, title: a.title, sub: a.sub, href: a.href, icon: a.icon, act: a.act }));
}

/** Поиск по всему сайту. Пустой запрос — пусто; короче MIN_QUERY — только разделы. */
export function searchAll(q: string, src: SearchSource): HitGroup[] {
  const words = tokens(q);
  if (!words.length) return [];
  const long = norm(q).trim().length >= MIN_QUERY;
  const groups: HitGroup[] = [];
  const push = (kind: HitKind, hits: Hit[]) => { if (hits.length) groups.push({ kind, title: TITLES[kind], hits }); };

  if (long) push('action', findActions(words, src));
  push('route', rank(src.routes, (r) => [r.label, r.short, r.hint, ROUTE_WORDS[r.id]], (r) => r.label, words, LIMITS.route)
    .map((r) => ({ kind: 'route', id: r.id, title: r.label, sub: r.hint, href: `#/${r.id}`, icon: r.icon })));
  if (!long) return groups;

  if (src.items) {
    push('item', rank(src.items, (i) => [i.name, i.shortName], (i) => i.name, words, LIMITS.item)
      .map((i) => ({ kind: 'item', id: i.id, title: i.name, sub: i.shortName !== i.name ? i.shortName : undefined, icon: i.iconLink })));
  }
  if (src.quests) {
    push('quest', rank(src.quests, (t) => [t.name], (t) => t.name, words, LIMITS.quest)
      .map((t) => ({ kind: 'quest', id: t.id, title: t.name, sub: t.trader, href: '#/quests' })));
  }
  if (src.maps) {
    push('map', rank(src.maps, (m) => [m.name, m.normalizedName], (m) => m.name, words, LIMITS.map)
      .map((m) => ({ kind: 'map', id: m.id, title: m.name, sub: 'Схема: выходы, спавны, точки заданий', href: '#/maps' })));
  }
  if (src.bosses) {
    const seen = new Set<string>();
    const uniq = src.bosses.filter((b) => (seen.has(b.normalizedName) ? false : (seen.add(b.normalizedName), true)));
    push('boss', rank(uniq, (b) => [b.name, b.normalizedName], (b) => b.name, words, LIMITS.boss)
      .map((b) => ({ kind: 'boss', id: b.normalizedName, title: b.name, sub: 'Где появляется и с какой охраной', href: `#/bosses/${encodeURIComponent(b.normalizedName)}` })));
  }
  if (src.guides) {
    push('guide', rank(src.guides, (g) => [g.title, g.tag, g.summary], (g) => g.title, words, LIMITS.guide)
      .map((g) => ({ kind: 'guide', id: g.id, title: g.title, sub: g.tag, href: `#/guides/${g.id}` })));
  }
  return groups;
}

/** Все найденные подряд — для стрелок и Enter */
export const flatHits = (groups: HitGroup[]) => groups.flatMap((g) => g.hits);
