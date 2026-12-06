// «Идём вместе» на «Обзоре»: какие квесты можно делать в одном рейде с выбранными тиммейтами.
// Главное — квесты, взятые у меня и у всех выбранных (together.takenByAll), по картам.
// Вторично — квесты, открытые у меня и не выполненные ни у кого из выбранных. Открыты ли они
// у тиммейтов, сайт не знает (фракция тиммейта не хранится, уровень часто не указан), поэтому
// доступность у них не считаем — только «ещё не сделали».
import { parsePicked, takenByAll } from './together';

type Marks = { has(key: string): boolean };
export type PlanTask = { id: string; name: string; objectives: { optional: boolean; maps: string[] }[] };
/** Квесты одной карты; mapId '' — задания без конкретной карты */
export type MapGroup = { mapId: string; name: string; tasks: { id: string; name: string }[] };
export type Plan = { together: MapGroup[]; togetherCount: number; later: MapGroup[]; laterCount: number };

/** Карты квеста по обязательным целям (только известные карты) */
export function taskMaps(t: PlanTask, mapNames: Record<string, string>): string[] {
  const out = new Set<string>();
  for (const o of t.objectives) if (!o.optional) for (const m of o.maps) if (mapNames[m]) out.add(m);
  return [...out];
}

/** Квесты из ids по картам: больше квестов — выше, «Любая карта» — в конце */
export function groupByMap(tasks: PlanTask[], ids: Set<string>, mapNames: Record<string, string>): MapGroup[] {
  const by: Record<string, MapGroup> = {};
  for (const t of tasks) {
    if (!ids.has(t.id)) continue;
    const ms = taskMaps(t, mapNames);
    for (const m of ms.length ? ms : ['']) (by[m] ||= { mapId: m, name: m ? mapNames[m] : 'Любая карта', tasks: [] }).tasks.push({ id: t.id, name: t.name });
  }
  return Object.values(by).sort((a, b) => (a.mapId ? 0 : 1) - (b.mapId ? 0 : 1) || b.tasks.length - a.tasks.length || a.name.localeCompare(b.name, 'ru'));
}

/** План на рейд с тиммейтами. myOpen — квесты, открытые у меня сейчас (null — ещё не посчитаны). */
export function teamPlan(tasks: PlanTask[], me: Marks, mates: Marks[], myOpen: Set<string> | null, mapNames: Record<string, string>): Plan {
  const ids = tasks.map((t) => t.id);
  const both = takenByAll(ids, me, mates);
  const later = new Set<string>();
  if (myOpen && mates.length) {
    for (const id of ids) if (myOpen.has(id) && !both.has(id) && mates.every((m) => !m.has(id) && !m.has('f:' + id))) later.add(id);
  }
  return { together: groupByMap(tasks, both, mapNames), togetherCount: both.size, later: groupByMap(tasks, later, mapNames), laterCount: later.size };
}

/** Есть ли у игрока хоть одна отметка квеста (выполнен или взят) */
export const hasQuestMarks = (m: Marks, taskIds: string[]) => taskIds.some((id) => m.has(id) || m.has('a:' + id));

/** Указан ли уровень ЧВК (отметка «lvl:N») */
export function hasLevel(m: Iterable<string>): boolean {
  for (const k of m) if (k.startsWith('lvl:')) return true;
  return false;
}

/** Кого берём: выбор из «Вместе с…» на «Квестах» (ключ questsTogether); никто не выбран — все тиммейты */
export function pickMates<T extends { userId: string }>(stored: string, mates: T[]): T[] {
  const ids = parsePicked(stored, mates.map((m) => m.userId));
  return ids.length ? mates.filter((m) => ids.includes(m.userId)) : mates;
}

/** Подпись набора отметок, не зависящая от порядка: для мемоизации, когда набор каждый раз новый объект */
export function marksSig(m: Iterable<string>): string {
  let n = 0, sum = 0, x = 0;
  for (const k of m) {
    let h = 0x811c9dc5;
    for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 0x01000193);
    sum = (sum + (h >>> 0)) >>> 0; x ^= h; n++;
  }
  return `${n}.${sum.toString(36)}.${(x >>> 0).toString(36)}`;
}
