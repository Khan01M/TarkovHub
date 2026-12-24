import { describe, expect, it } from 'vitest';
import type { Station, Task } from './api';
import { assignHave, computeKeepList, purposeLabel, rowLeft, rowPrice, rowWhen, sortRows, summarizeRows, viewRow, viewRows } from './keepList';
import { computeNeeds } from './needs';
import type { KeepRow } from './keepList';

const RUB = '5449016a4bdc2d6f028b456f';

type G = { oid: string; items: string[]; count: number; fir?: boolean };
const task = (id: string, give: G[], o: Partial<Task> = {}): Task => ({
  id, name: 'Квест ' + id, minPlayerLevel: 1, kappaRequired: false, trader: 'Прапор', map: null, maps: [], requires: [], reqs: [],
  loyalty: 1, traderReqs: [], ...o,
  objectives: give.map((g) => ({ id: g.oid, description: 'Сдать ' + g.oid, optional: false, give: { items: g.items, count: g.count, fir: !!g.fir } })),
});

const station = (id: string, levels: { id: string; items: { id: string; count: number; fir?: boolean }[] }[]): Station => ({
  id, name: 'Модуль ' + id,
  levels: levels.map((l, i) => ({ id: l.id, level: i + 1, time: 0, stations: [], traders: [], skills: [], items: l.items.map((r) => ({ ...r, fir: !!r.fir })) })),
});

const tasks = [
  task('q1', [{ oid: 'o1', items: ['gpu'], count: 2, fir: true }, { oid: 'o2', items: ['bolts'], count: 1 }], { kappaRequired: true }),
  task('q2', [{ oid: 'o3', items: ['gpu'], count: 1 }], { trader: 'Терапевт' }),
  task('q3', [{ oid: 'o4', items: ['a', 'b', 'a'], count: 3, fir: true }]),
  task('qb', [{ oid: 'o5', items: ['bear'], count: 1 }], { faction: 'BEAR' }),
];
const stations = [
  station('med', [
    { id: 'm1', items: [{ id: 'bolts', count: 2 }, { id: RUB, count: 5000 }] },
    { id: 'm2', items: [{ id: 'gpu', count: 1, fir: true }] },
    { id: 'm3', items: [{ id: 'ledx', count: 1 }] },
  ]),
];

const row = (r: KeepRow[], key: string) => r.find((x) => x.key === key);

describe('computeKeepList', () => {
  it('суммирует квесты и все непостроенные уровни, найденное в рейде отдельно', () => {
    const { rows } = computeKeepList({ tasks, stations, done: {} });
    expect(row(rows, 'gpu')).toMatchObject({ items: ['gpu'], total: 4, fir: 3 });
    expect(row(rows, 'bolts')).toMatchObject({ total: 3, fir: 0 });
    expect(row(rows, 'ledx')?.total).toBe(1);
  });

  it('«на что»: квест с торговцем и Каппой, модуль с уровнем', () => {
    const uses = row(computeKeepList({ tasks, stations, done: {} }).rows, 'gpu')!.uses;
    expect(uses).toEqual([
      { kind: 'quest', id: 'q1', name: 'Квест q1', trader: 'Прапор', kappa: true, count: 2, fir: true },
      { kind: 'quest', id: 'q2', name: 'Квест q2', trader: 'Терапевт', kappa: false, count: 1, fir: false },
      { kind: 'hideout', id: 'm2', name: 'Модуль med', level: 2, count: 1, fir: true },
    ]);
    expect(uses.map(purposeLabel)).toEqual(['Квест q1 (Прапор)', 'Квест q2 (Терапевт)', 'Модуль med 2']);
  });

  it('выполненные и проваленные квесты, отмеченные цели не считаются', () => {
    const { rows } = computeKeepList({ tasks, stations: [], done: { q1: true, 'f:q2': true, 'o:o4': true } });
    expect(row(rows, 'gpu')).toBeUndefined();
    expect(row(rows, 'g:o4')).toBeUndefined();
    expect(row(rows, 'bear')?.total).toBe(1);
  });

  it('варианты «любой из» — одной группой, без дублей и без сложения в каждый вариант', () => {
    const { rows } = computeKeepList({ tasks, stations: [], done: {} });
    expect(row(rows, 'g:o4')).toMatchObject({ items: ['a', 'b'], total: 3, fir: 3 });
    expect(row(rows, 'a')).toBeUndefined();
    expect(row(rows, 'b')).toBeUndefined();
  });

  it('убежище по уровням: построенные пропускаются, остальные — все', () => {
    const { rows } = computeKeepList({ tasks: [], stations, done: { 'h:m1': true } });
    expect(row(rows, 'bolts')).toBeUndefined();
    expect(row(rows, 'gpu')!.uses).toEqual([expect.objectContaining({ kind: 'hideout', level: 2 })]);
    expect(row(rows, 'ledx')!.uses[0].level).toBe(3);
    const all = computeKeepList({ tasks: [], stations, done: { 'h:m1': true, 'h:m2': true, 'h:m3': true } });
    expect(all.rows).toEqual([]);
  });

  it('деньги — отдельно от предметов', () => {
    const r = computeKeepList({ tasks, stations, done: {} });
    expect(row(r.rows, RUB)).toBeUndefined();
    expect(r.money.hideout[RUB]).toBe(5000);
    expect(r.money.quest).toEqual({});
  });

  it('квест другой фракции пропускается', () => {
    expect(row(computeKeepList({ tasks, stations: [], done: {}, faction: 'USEC' }).rows, 'bear')).toBeUndefined();
    expect(row(computeKeepList({ tasks, stations: [], done: {}, faction: 'BEAR' }).rows, 'bear')?.total).toBe(1);
  });

  // «Обновка. Часть 1/2» в tarkov.dev — два квеста с одним названием: для BEAR и для USEC
  const twins = [
    task('ub', [{ oid: 'gb', items: ['tv115', 'berkut'], count: 50, fir: true }], { name: 'Обновка', faction: 'BEAR' }),
    task('uu', [{ oid: 'gu', items: ['berkut', 'tv115'], count: 50, fir: true }], { name: 'Обновка', faction: 'USEC' }),
  ];
  it('фракция не известна — у близнецов BEAR/USEC считается один', () => {
    const r = computeKeepList({ tasks: twins, stations: [], done: {} });
    expect(r.rows).toEqual([expect.objectContaining({ key: 'g:gb', total: 50, fir: 50 })]);
    expect(r.faction).toBe('');
  });
  it('фракция угадывается по выполненному квесту фракции', () => {
    const t = [...twins, task('pre', [], { faction: 'USEC' })];
    const r = computeKeepList({ tasks: t, stations: [], done: { pre: true } });
    expect(r.faction).toBe('USEC');
    expect(r.rows).toEqual([expect.objectContaining({ key: 'g:gu', uses: [expect.objectContaining({ id: 'uu' })] })]);
  });
  it('одинаковый набор вариантов в разных квестах — одна строка, количество складывается', () => {
    const t = [
      task('k1', [{ oid: 'c1', items: ['a', 'b'], count: 1 }]),
      task('k2', [{ oid: 'c2', items: ['b', 'a'], count: 2, fir: true }]),
      task('k3', [{ oid: 'c3', items: ['a', 'c'], count: 1 }]),
    ];
    const { rows } = computeKeepList({ tasks: t, stations: [], done: {} });
    expect(rows.map((r) => r.key)).toEqual(['g:c1', 'g:c3']);
    expect(row(rows, 'g:c1')).toMatchObject({ items: ['a', 'b'], total: 3, fir: 2 });
    expect(row(rows, 'g:c1')!.uses.map((u) => u.id)).toEqual(['k1', 'k2']);
  });
  it('цели без сдачи (стрелять, установить, найти) не считаются', () => {
    const t = task('s', [{ oid: 'g1', items: ['ammo'], count: 4500 }]);
    t.objectives.push({ id: 'shoot', description: 'Убить из оружия', optional: false });
    const { rows } = computeKeepList({ tasks: [t], stations: [], done: {} });
    expect(rows.map((r) => r.key)).toEqual(['ammo']);
    expect(rows[0].uses).toHaveLength(1);
  });

  it('несколько целей одного квеста на тот же предмет — одной строкой «на что»', () => {
    const t = [task('q', [{ oid: 'x1', items: ['gpu'], count: 1 }, { oid: 'x2', items: ['gpu'], count: 2 }])];
    expect(row(computeKeepList({ tasks: t, stations: [], done: {} }).rows, 'gpu')).toMatchObject({ total: 3, uses: [expect.objectContaining({ count: 3 })] });
  });
});

describe('viewRow — вкладки', () => {
  const { rows } = computeKeepList({ tasks, stations, done: {} });
  const gpu = row(rows, 'gpu')!;
  it('квесты, убежище, найдено в рейде, Каппа — счётчики пересчитаны', () => {
    expect(viewRow(gpu, 'all')).toBe(gpu);
    expect(viewRow(gpu, 'quests')).toMatchObject({ total: 3, fir: 2 });
    expect(viewRow(gpu, 'hideout')).toMatchObject({ total: 1, fir: 1 });
    expect(viewRow(gpu, 'fir')).toMatchObject({ total: 3, fir: 3 });
    expect(viewRow(gpu, 'kappa')).toMatchObject({ total: 2, uses: [expect.objectContaining({ id: 'q1' })] });
  });
  it('нет подходящих «на что» — строки нет', () => {
    expect(viewRow(row(rows, 'ledx')!, 'quests')).toBeNull();
    expect(viewRows(rows, 'kappa').map((r) => r.key).sort()).toEqual(['bolts', 'gpu']);
    expect(viewRows(rows, 'fir').map((r) => r.key).sort()).toEqual(['g:o4', 'gpu']);
  });
});

describe('цена и сортировка', () => {
  const prices: Record<string, number> = { a: 500, b: 300, gpu: 100000, bolts: 0, ledx: 1000000 };
  const price = (id: string) => prices[id] || 0;
  const names: Record<string, string> = { gpu: 'Видеокарта', bolts: 'Болты', ledx: 'LEDX', a: 'Альфа', b: 'Бета', bear: 'Медведь' };
  const name = (r: KeepRow) => names[r.items[0]];
  const { rows } = computeKeepList({ tasks, stations, done: {} });

  it('у группы — самый дешёвый вариант с ценой', () => {
    expect(rowPrice(row(rows, 'g:o4')!, price)).toBe(300);
    expect(rowPrice(row(rows, 'bolts')!, price)).toBe(0);
  });
  it('сводка считает только переданные строки (вкладка и поиск)', () => {
    // gpu ×4 по 100 000, группа a/b ×3 по 300 (самый дешёвый), bolts ×3 без цены
    const seen = ['gpu', 'g:o4', 'bolts'].map((k) => row(rows, k)!);
    expect(summarizeRows(seen, price)).toEqual({ rows: 3, pieces: seen.reduce((a, r) => a + r.total, 0), cost: 100000 * row(rows, 'gpu')!.total + 300 * 3 });
    expect(summarizeRows([row(rows, 'bolts')!], price)).toEqual({ rows: 1, pieces: row(rows, 'bolts')!.total, cost: 0 });
    expect(summarizeRows([], price)).toEqual({ rows: 0, pieces: 0, cost: 0 });
  });
  it('по количеству, по сумме, по алфавиту', () => {
    expect(sortRows(rows, 'count', name, price).map((r) => r.key)).toEqual(['gpu', 'g:o4', 'bolts', 'bear', 'ledx']);
    expect(sortRows(rows, 'price', name, price).map((r) => r.key).slice(0, 3)).toEqual(['ledx', 'gpu', 'g:o4']);
    expect(sortRows(rows, 'name', name, price).map((r) => r.key)).toEqual(['g:o4', 'bolts', 'gpu', 'bear', 'ledx']);
  });
});

describe('один расчёт на «Нужное» и вкладку убежища', () => {
  const slice = (done: Record<string, true>, scope?: 'next' | 'all') =>
    viewRows(computeKeepList({ tasks, stations, done, hideoutScope: scope }).rows, 'hideout');

  it('hideoutScope: next — только следующий уровень, по умолчанию все', () => {
    expect(slice({}, 'next').map((r) => r.key)).toEqual(['bolts']);
    expect(slice({ 'h:m1': true }, 'next').map((r) => r.key)).toEqual(['gpu']);
    expect(slice({}).map((r) => r.key).sort()).toEqual(['bolts', 'gpu', 'ledx']);
    // деньги — тоже только следующего уровня
    expect(computeKeepList({ tasks, stations, done: { 'h:m1': true }, hideoutScope: 'next' }).money.hideout).toEqual({});
    // квесты от уровней убежища не зависят
    expect(viewRows(computeKeepList({ tasks, stations, done: {}, hideoutScope: 'next' }).rows, 'quests'))
      .toEqual(viewRows(computeKeepList({ tasks, stations, done: {} }).rows, 'quests'));
  });
  it('раздел и вкладка дают одно число при одинаковом срезе', () => {
    const have = { bolts: 1, gpu: 5 };
    for (const done of [{}, { 'h:m1': true }, { 'h:m1': true, 'h:m2': true }] as Record<string, true>[]) {
      // раздел знает фракцию и открытые квесты, вкладка — нет: на срез убежища это не влияет
      const page = viewRows(computeKeepList({ tasks, stations, done, faction: 'USEC', open: new Set(['q1']), hideoutScope: 'next' }).rows, 'hideout');
      const tab = slice(done, 'next');
      const sum = (rows: KeepRow[]) => summarizeRows(rows, () => 1, assignHave(rows, have));
      expect(sum(page)).toEqual(sum(tab));
      // и то же, что считает окно предмета
      const n = computeNeeds({ tasks, stations, done, src: 'hideout', scope: 'next' }).needs;
      expect(Object.fromEntries(tab.map((r) => [r.key, r.total]))).toEqual(Object.fromEntries(Object.values(n).map((x) => [x.id, x.total])));
    }
  });
});

describe('запас «есть»', () => {
  const { rows } = computeKeepList({ tasks, stations, done: {} });
  it('остаток не меньше нуля, собранное выходит из сводки', () => {
    const got = assignHave(rows, { gpu: 1, bolts: 99 });
    expect(rowLeft(row(rows, 'gpu')!, got)).toBe(3);
    expect(rowLeft(row(rows, 'bolts')!, got)).toBe(0);
    const two = [row(rows, 'gpu')!, row(rows, 'bolts')!];
    expect(summarizeRows(two, () => 10, got)).toEqual({ rows: 1, pieces: 3, cost: 30 });
  });
  it('«любой из» — сумма вариантов, но не больше нужного', () => {
    const g = row(rows, 'g:o4')!;
    expect(assignHave([g], { a: 1, b: 1 })[g.key]).toBe(2);
    expect(assignHave([g], { a: 7, b: 1 })[g.key]).toBe(3);
  });
  it('один предмет не закрывает две строки: группе — только излишек', () => {
    const t = [
      task('k1', [{ oid: 'c1', items: ['a'], count: 2 }]),
      task('k2', [{ oid: 'c2', items: ['a', 'b'], count: 2 }]),
      task('k3', [{ oid: 'c3', items: ['a', 'c'], count: 2 }]),
    ];
    const r = computeKeepList({ tasks: t, stations: [], done: {} }).rows;
    expect(assignHave(r, { a: 2 })).toEqual({ a: 2, 'g:c2': 0, 'g:c3': 0 });
    expect(assignHave(r, { a: 5 })).toEqual({ a: 5, 'g:c2': 2, 'g:c3': 1 });
  });
});

describe('«нужно сейчас»', () => {
  const { rows } = computeKeepList({ tasks, stations, done: {}, open: new Set(['q2']) });
  const name = (r: KeepRow) => r.key;
  it('открытый квест и следующий уровень — сейчас, остальное — позже', () => {
    const got = assignHave(rows, {});
    expect(rowWhen(row(rows, 'gpu')!, got)).toBe('now');     // q2 открыт
    expect(rowWhen(row(rows, 'bolts')!, got)).toBe('now');   // первый уровень модуля
    expect(rowWhen(row(rows, 'ledx')!, got)).toBe('later');  // третий уровень
  });
  it('на сейчас уже хватает — позже; собрано всё — в конец', () => {
    expect(rowWhen(row(rows, 'gpu')!, assignHave(rows, { gpu: 1 }))).toBe('later');
    expect(rowWhen(row(rows, 'gpu')!, assignHave(rows, { gpu: 4 }))).toBe('got');
    const got = assignHave(rows, { gpu: 4 });
    for (const s of ['now', 'uses', 'count', 'price', 'name'] as const) expect(sortRows(rows, s, name, () => 1, got).slice(-1)[0]!.key).toBe('gpu');
  });
  it('порядок: сначала нужное сейчас, хотя позже нужно больше штук', () => {
    const list = sortRows(rows, 'now', name, () => 0, {}).map((r) => r.key);
    expect(list.slice(0, 2).sort()).toEqual(['bolts', 'gpu']);
    expect(list.indexOf('g:o4')).toBeGreaterThan(1);
  });
});
