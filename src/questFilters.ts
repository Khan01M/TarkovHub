// Фильтры вкладки «Квесты»: что сейчас включено — для счётчика «Фильтры · N», снимаемых чипов и пустого списка.

export type QuestFilterState = {
  q: string; map: string; kappa: boolean; hideDone: boolean;
  /** Торговец, по которому фильтрует список ('' — все) */
  trader: string;
  /** Включён ли «Взяты вместе с» */
  together: boolean;
  onlyOpen: boolean;
  /** Режим «по лояльности»: там торговец выбран всегда, это не фильтр */
  byLoyalty: boolean;
  /** «Выполнили друзья» (страница передаёт true, только если есть команда) */
  friendsDone?: boolean;
};

export type ActiveFilter = {
  id: 'trader' | 'map' | 'kappa' | 'hideDone' | 'q' | 'together' | 'friendsDone';
  label: string;
  /** Лежит в блоке «Фильтры» (считается в счётчике и показывается снимаемым чипом) */
  panel: boolean;
};

export function activeFilters(f: QuestFilterState): ActiveFilter[] {
  const out: ActiveFilter[] = [];
  // В «открытых» торговец — чипы сверху, в «списком» — выпадающий список в блоке фильтров
  if (!f.byLoyalty && f.trader) out.push({ id: 'trader', label: f.trader, panel: !f.onlyOpen });
  // Карта — так же: в «открытых» ряд чипов сверху, в «всех квестах» — выпадающий список в блоке
  if (f.map) out.push({ id: 'map', label: mapLabel(f.map), panel: !f.onlyOpen });
  if (f.kappa) out.push({ id: 'kappa', label: 'Нужны для Каппы', panel: true });
  // В «открытых» выполненных и так нет — флаг не мешает и не считается
  if (f.hideDone && !f.onlyOpen) out.push({ id: 'hideDone', label: 'Без выполненных', panel: true });
  if (f.friendsDone) out.push({ id: 'friendsDone', label: 'Выполнили друзья', panel: true });
  if (f.q.trim()) out.push({ id: 'q', label: `«${f.q.trim()}»`, panel: false });
  if (f.together) out.push({ id: 'together', label: 'Взяты вместе', panel: false });
  return out;
}

// ---------- «Выполнили друзья» ----------

/** Квесты, которые у меня не выполнены, а у кого-то из команды — выполнены (спросить, как делал).
 *  mine — мои отметки (ключ — id квеста), mates — товарищи без меня. */
export function doneByFriends(taskIds: string[], mine: Record<string, boolean>, mates: { done: Set<string> }[]): Set<string> {
  const out = new Set<string>();
  if (!mates.length) return out;
  for (const id of taskIds) if (!mine[id] && mates.some((m) => m.done.has(id))) out.add(id);
  return out;
}

/** Подпись плашки «✓ выполнил: …»: первые max имён и «и ещё N» за остальных */
export function friendsDoneText(names: string[], max = 1): string {
  if (!names.length) return '';
  const shown = names.slice(0, Math.max(1, max)).join(', ');
  const rest = names.length - Math.max(1, max);
  return `${names.length > 1 ? 'выполнили' : 'выполнил'}: ${shown}${rest > 0 ? ` и ещё ${rest}` : ''}`;
}

// ---------- фильтр по локациям ----------

/** Значение фильтра «Любая карта»: квесты без привязки к локации */
export const ANY_MAP = '*any';
export const mapLabel = (v: string) => (v === ANY_MAP ? 'Любая карта' : v);

type MapTask = { map: string | null; maps?: string[] };

/** Локации квеста. В старом кэше (до поля maps) — только основная карта. */
export const questMaps = (t: MapTask): string[] => t.maps ?? (t.map ? [t.map] : []);

/** Подходит ли квест под фильтр карты: '' — все, ANY_MAP — без локаций, иначе — квест бывает на этой карте */
export function onMap(t: MapTask, map: string): boolean {
  if (!map) return true;
  const m = questMaps(t);
  return map === ANY_MAP ? m.length === 0 : m.includes(map);
}

/** Все локации квестов по алфавиту */
export function allMaps(tasks: MapTask[]): string[] {
  const set = new Set<string>();
  for (const t of tasks) for (const m of questMaps(t)) set.add(m);
  return [...set].sort((a, b) => a.localeCompare(b, 'ru'));
}

/** Сохранённое значение фильтра, которого больше нет среди локаций, считаем «Все» ('') */
export function validMap(map: string, maps: string[]): string {
  return !map || map === ANY_MAP || maps.includes(map) ? map : '';
}

/** Сколько квестов на каждой локации (квест на нескольких картах считается на каждой) и сколько без локаций */
export function countByMap(tasks: MapTask[]): { byMap: Map<string, number>; any: number } {
  const byMap = new Map<string, number>();
  let any = 0;
  for (const t of tasks) {
    const m = questMaps(t);
    if (!m.length) any++;
    for (const x of m) byMap.set(x, (byMap.get(x) || 0) + 1);
  }
  return { byMap, any };
}

export type MapChip = { value: string; label: string; count: number };

/** Чипы карт для «Открытых сейчас»: локации по алфавиту (порядок не прыгает от отметок), без нулевых,
 *  кроме выбранной; «Любая карта» — в конце, если такие квесты есть или она выбрана. «Все» рисует страница. */
export function mapChips(counts: { byMap: Map<string, number>; any: number }, maps: string[], selected: string): MapChip[] {
  const out: MapChip[] = maps
    .map((m) => ({ value: m, label: m, count: counts.byMap.get(m) || 0 }))
    .filter((c) => c.count > 0 || c.value === selected);
  if (counts.any > 0 || selected === ANY_MAP) out.push({ value: ANY_MAP, label: mapLabel(ANY_MAP), count: counts.any });
  return out;
}
