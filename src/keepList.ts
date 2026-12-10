// «Нужные предметы» («что не продавать»): по каждому предмету — сколько ещё нужно для невыполненных квестов
// и непостроенных уровней убежища, из них FiR, и на что именно. Чистый расчёт; правила пропуска — как в needs.ts
// (выполненные/проваленные квесты, отмеченные цели, чужая фракция, построенные уровни).
import type { Station, Task } from './api';
import { MONEY, builtLevel } from './needs';

/** На что нужен: квест (с торговцем и признаком Каппы) или уровень модуля убежища */
export type KeepUse = {
  kind: 'quest' | 'hideout';
  /** id квеста или уровня модуля */
  id: string;
  /** Название квеста или модуля */
  name: string;
  trader?: string;
  kappa?: boolean;
  level?: number;
  count: number;
  fir: boolean;
};

/** Строка списка: один предмет или группа «любой из» (цель квеста с вариантами). items — варианты, у предмета один. */
export type KeepRow = { key: string; items: string[]; total: number; fir: number; uses: KeepUse[] };

export type KeepResult = {
  rows: KeepRow[];
  /** Деньги отдельно от предметов: по видам (квесты/убежище) и валютам */
  money: { quest: Record<string, number>; hideout: Record<string, number> };
  /** Фракция, по которой считали: выбранная, иначе угаданная по выполненным квестам; пусто — не известна */
  faction: string;
};

export type KeepView = 'all' | 'quests' | 'fir' | 'hideout' | 'kappa';
export type KeepSort = 'count' | 'price' | 'name';

export type KeepInput = {
  tasks: Task[];
  stations: Station[];
  done: Record<string, true>;
  /** Фракция из вкладки «Квесты»; пусто — угадываем по выполненным квестам, иначе из пары BEAR/USEC берём один */
  faction?: string;
};

/** Фракция по отметкам: выполнен или провален квест только для BEAR или только для USEC */
export function guessFaction(tasks: Task[], done: Record<string, true>): string {
  const t = tasks.find((x) => x.faction && (done[x.id] || done['f:' + x.id]));
  return t?.faction || '';
}

const sumRow = (key: string, items: string[], uses: KeepUse[]): KeepRow => ({
  key, items, uses,
  total: uses.reduce((a, u) => a + u.count, 0),
  fir: uses.reduce((a, u) => a + (u.fir ? u.count : 0), 0),
});

/** Все предметы, что ещё понадобятся: квесты — все невыполненные, убежище — все непостроенные уровни */
export function computeKeepList({ tasks, stations, done, faction = '' }: KeepInput): KeepResult {
  const fac = faction || guessFaction(tasks, done);
  const single: Record<string, KeepUse[]> = {};
  // Группы «любой из» с одинаковым набором вариантов (одна и та же сдача в разных квестах) — одной строкой
  const groups = new Map<string, KeepRow>();
  // Фракция не известна: у квестов-близнецов BEAR/USEC (одно название и торговец) считаем только первый
  const pair: Record<string, string> = {};
  const money: KeepResult['money'] = { quest: {}, hideout: {} };
  const add = (id: string, use: KeepUse) => {
    if (MONEY[id]) { const m = money[use.kind]; m[id] = (m[id] || 0) + use.count; return; }
    const list = (single[id] ||= []);
    // Тот же квест или уровень с тем же FiR — одной строкой «на что»
    const same = list.find((u) => u.kind === use.kind && u.id === use.id && u.fir === use.fir);
    if (same) same.count += use.count; else list.push({ ...use });
  };
  for (const t of tasks) {
    if (done[t.id] || done['f:' + t.id] || (fac && t.faction && t.faction !== fac)) continue;
    if (!fac && t.faction) {
      const k = t.name + '|' + t.trader;
      if ((pair[k] ||= t.faction) !== t.faction) continue;
    }
    for (const o of t.objectives) {
      if (!o.give || done['o:' + o.id]) continue;
      const g = o.give;
      const use: KeepUse = { kind: 'quest', id: t.id, name: t.name, trader: t.trader, kappa: t.kappaRequired, count: g.count, fir: g.fir };
      const items = [...new Set(g.items)];
      if (items.length === 1) add(items[0], use);
      else if (items.length > 1) {
        const set = [...items].sort().join(',');
        const g0 = groups.get(set);
        groups.set(set, g0 ? sumRow(g0.key, g0.items, [...g0.uses, use]) : sumRow('g:' + o.id, items, [use]));
      }
    }
  }
  for (const s of stations) {
    const b = builtLevel(s, done);
    for (const l of s.levels) {
      if (l.level <= b) continue;
      for (const r of l.items) add(r.id, { kind: 'hideout', id: l.id, name: s.name, level: l.level, count: r.count, fir: r.fir });
    }
  }
  const rows = Object.entries(single).map(([id, uses]) => sumRow(id, [id], uses));
  return { rows: [...rows, ...groups.values()], money, faction: fac };
}

const VIEW_USE: Record<KeepView, (u: KeepUse) => boolean> = {
  all: () => true,
  quests: (u) => u.kind === 'quest',
  fir: (u) => u.fir,
  hideout: (u) => u.kind === 'hideout',
  kappa: (u) => u.kind === 'quest' && !!u.kappa,
};

/** Строка в разрезе вкладки: только подходящие «на что», счётчики пересчитаны; ничего не осталось — null */
export function viewRow(row: KeepRow, view: KeepView): KeepRow | null {
  if (view === 'all') return row;
  const uses = row.uses.filter(VIEW_USE[view]);
  return uses.length ? sumRow(row.key, row.items, uses) : null;
}

export const viewRows = (rows: KeepRow[], view: KeepView): KeepRow[] =>
  rows.map((r) => viewRow(r, view)).filter((r): r is KeepRow => !!r);

/** Цена за штуку для строки: у группы — самый дешёвый вариант с ценой; нет цены — 0 */
export function rowPrice(row: KeepRow, price: (id: string) => number): number {
  const p = row.items.map(price).filter((x) => x > 0);
  return p.length ? Math.min(...p) : 0;
}

/** Сводка по строкам, которые видны на экране (после вкладки и поиска): сколько строк, штук и во сколько обойдётся по барахолке */
export function summarizeRows(rows: KeepRow[], price: (id: string) => number): { rows: number; pieces: number; cost: number } {
  let pieces = 0, cost = 0;
  for (const r of rows) { pieces += r.total; cost += rowPrice(r, price) * r.total; }
  return { rows: rows.length, pieces, cost };
}

/** Сортировка: по количеству, по сумме (цена × нужно) или по алфавиту; при равенстве — по названию */
export function sortRows(rows: KeepRow[], sort: KeepSort, name: (row: KeepRow) => string, price: (id: string) => number): KeepRow[] {
  const byName = (a: KeepRow, b: KeepRow) => name(a).localeCompare(name(b), 'ru');
  const cost = (r: KeepRow) => rowPrice(r, price) * r.total;
  return [...rows].sort((a, b) => {
    const d = sort === 'count' ? b.total - a.total : sort === 'price' ? cost(b) - cost(a) : 0;
    return d || byName(a, b);
  });
}

/** Подпись «на что» одной строкой: «Квест (Прапор)», «Медблок 2» */
export const purposeLabel = (u: KeepUse) => (u.kind === 'quest' ? `${u.name}${u.trader ? ` (${u.trader})` : ''}` : `${u.name} ${u.level}`);
