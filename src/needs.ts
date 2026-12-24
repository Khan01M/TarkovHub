// Что нужно собрать для квестов и убежища: чистый расчёт по заданиям, модулям и отметкам прогресса.
// Его используют сводка во вкладке «Убежище» и окно предмета («продать или оставить»).
import type { Station, Task } from './api';

/** Деньги: в список предметов не попадают, считаются отдельно */
export const MONEY: Record<string, string> = { '5449016a4bdc2d6f028b456f': '₽', '5696686a4bdc2da3298b456a': '$', '569668774bdc2da2298b4568': '€' };

export type Use = { label: string; count: number; fir: boolean; kind: 'quest' | 'hideout' };
export type Need = { id: string; total: number; fir: number; uses: Use[] };
/** Цель «сдать любой из списка» — в общий счёт не идёт */
export type Choice = { key: string; label: string; text: string; count: number; fir: boolean; items: string[] };
export type NeedsResult = { needs: Record<string, Need>; choices: Choice[]; money: Record<string, number>; /** фракция, по которой считали; пусто — обе */ faction: string; /** отметки, по которым считали */ done?: Record<string, true> };

export type NeedsInput = {
  tasks: Task[];
  stations: Station[];
  /** Отметки прогресса: <id> выполнен, f:<id> провален, o:<id> цель, h:<id уровня> построен */
  done: Record<string, true>;
  /** Фракция из вкладки «Квесты»; пусто — квесты обеих фракций */
  faction?: string;
  /** all — квесты и убежище, quests — только квесты, hideout — только убежище */
  src?: string;
  /** next — только следующий уровень каждого модуля, all — все непостроенные */
  scope?: string;
};

/** Построенный уровень модуля: сколько уровней подряд отмечено с первого */
export function builtLevel(s: Station, done: Record<string, true>): number {
  let n = 0;
  for (const l of s.levels) { if (done['h:' + l.id]) n = l.level; else break; }
  return n;
}

/** Сколько каких предметов нужно. Квесты — все невыполненные (не только доступные сейчас): это план впрок. */
export function computeNeeds({ tasks, stations, done, faction = '', src = 'all', scope = 'next' }: NeedsInput): NeedsResult {
  const needs: Record<string, Need> = {};
  const money: Record<string, number> = {};
  const choices: Choice[] = [];
  const add = (id: string, count: number, fir: boolean, use: Use) => {
    if (MONEY[id]) { money[id] = (money[id] || 0) + count; return; }
    const n = (needs[id] ||= { id, total: 0, fir: 0, uses: [] });
    n.total += count; if (fir) n.fir += count; n.uses.push(use);
  };
  if (src !== 'hideout') {
    for (const t of tasks) {
      // выполненные, проваленные и квесты другой фракции предметов уже не требуют
      if (done[t.id] || done['f:' + t.id] || (faction && t.faction && t.faction !== faction)) continue;
      for (const o of t.objectives) {
        if (!o.give || done['o:' + o.id]) continue;
        const g = o.give;
        if (g.items.length === 1) add(g.items[0], g.count, g.fir, { label: t.name, count: g.count, fir: g.fir, kind: 'quest' });
        else choices.push({ key: o.id, label: t.name, text: o.description, count: g.count, fir: g.fir, items: g.items });
      }
    }
  }
  if (src !== 'quests') {
    for (const s of stations) {
      const b = builtLevel(s, done);
      for (const l of s.levels) {
        if (l.level <= b || (scope === 'next' && l.level > b + 1)) continue;
        for (const r of l.items) add(r.id, r.count, r.fir, { label: `${s.name} ${l.level}`, count: r.count, fir: r.fir, kind: 'hideout' });
      }
    }
  }
  return { needs, choices, money, faction, done };
}

/** Для чего нужен: «квестов», «убежища» или «квестов и убежища» */
export function needWhere(n: Need): string {
  const q = n.uses.some((u) => u.kind === 'quest'), h = n.uses.some((u) => u.kind === 'hideout');
  return q && h ? 'квестов и убежища' : h ? 'убежища' : 'квестов';
}

/** Вердикт для шапки окна предмета: «Нужен ×3 для квестов (найдено в рейде: 2)» или null, если не нужен */
export function needVerdict(n?: Need): string | null {
  if (!n || n.total <= 0) return null;
  return `Нужен ×${n.total} для ${needWhere(n)}${n.fir > 0 ? ` (найдено в рейде: ${n.fir})` : ''}`;
}

/** Короткая строка для окна предмета: «Нужно: 3 шт. (найдено в рейде: 2)» или null, если не нужен */
export function needSummary(n?: Need): string | null {
  if (!n || n.total <= 0) return null;
  return `Нужно: ${n.total} шт.${n.fir > 0 ? ` (найдено в рейде: ${n.fir})` : ''}`;
}
