// «Коллекционер» — квест Скупщика: сдать предметы стримеров, найденные в рейде. Чистый расчёт для #/collector.
// Список предметов берётся из самого квеста (данные tarkov.dev), отметка «нашёл» — отметка цели квеста `o:<id цели>`,
// та же, что на «Квестах»: синхронизируется с аккаунтом и сразу убирает предмет из «Нужных предметов».
import type { Task } from './api';

export const COLLECTOR_ID = '5c51aac186f77432ea65c552';

/** Квест «Коллекционер»: по id, на случай другого id — по ссылке на вики */
export const findCollector = (tasks: Task[]): Task | undefined =>
  tasks.find((t) => t.id === COLLECTOR_ID) || tasks.find((t) => /\/Collector$/i.test(t.wikiLink || ''));

export type CollectorRow = {
  /** id цели квеста — ключ отметки `o:<id>` */
  objId: string;
  /** Предмет (если вариантов несколько — первый) */
  itemId: string;
  count: number;
  fir: boolean;
  found: boolean;
};

export type CollectorView = 'left' | 'found' | 'all';

export function collectorRows(task: Task, done: Record<string, boolean | undefined>): CollectorRow[] {
  const all = !!done[task.id];
  return task.objectives
    .filter((o) => o.give && o.give.items.length)
    .map((o) => ({ objId: o.id, itemId: o.give!.items[0], count: o.give!.count, fir: o.give!.fir, found: all || !!done['o:' + o.id] }));
}

export const viewCollector = (rows: CollectorRow[], v: CollectorView) =>
  v === 'all' ? rows : rows.filter((r) => (v === 'found' ? r.found : !r.found));

/** Готовность к старту: какие из нужных квестов ещё не выполнены (по названиям) */
export function missingReqs(task: Task, tasks: Task[], done: Record<string, boolean | undefined>): string[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  return task.reqs.filter((r) => r.status.includes('complete') && !done[r.id]).map((r) => byId.get(r.id)?.name || r.id);
}

// Где искать — только то, что игроки подтверждают давно; точки меняются с патчами, остальное — по ссылке на вики.
// Ключ — id предмета.
export const COLLECTOR_HINTS: Record<string, string> = {
  '5bc9c049d4351e44f824d360': 'Сейфы',                                     // потрёпанная книга
  '5e54f62086f774219b0f1937': 'Сейфы',                                     // статуэтка ворона
  '5f745ee30acaeb0d490d8c5b': 'Сейфы',                                     // медиатор Veritas
  '66b37eb4acff495a29492407': 'Сейфы',                                     // кроссовка Viibiin
  '66b37ea4c5d72b0277488439': 'Сейфы',                                     // кунай Tamatthi
  '5bc9b355d4351e6d1509862a': 'Ящики технического обеспечения',            // #FireKlean
  '66b37f114410565a8f6789e2': 'Ящики технического обеспечения',            // ключ Inseq
  '5bc9bdb8d4351e003562b8a1': 'Лаборатория: арсенал охраны (красная карта), офис управляющего; сейфы',
  '5bc9b9ecd4351e3bac122519': 'Развязка: ТЭЦ, офисы OLI, стойка напротив IDEA',
  '5bc9b720d4351e450201234b': 'Развязка: магазины электроники, ТЭЦ',
  '5e54f6af86f7742199090bf3': 'Ящики с едой',                               // кофе Dr. Lupo's
  '5bc9be8fd4351e00334cae6e': 'Ящики с едой',                               // чай 42
};
