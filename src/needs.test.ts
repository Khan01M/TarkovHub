import { describe, expect, it } from 'vitest';
import type { Station, Task } from './api';
import { builtLevel, computeNeeds, needSummary, needVerdict, needWhere } from './needs';

const RUB = '5449016a4bdc2d6f028b456f';

const task = (id: string, give: { oid: string; items: string[]; count: number; fir?: boolean }[], faction?: 'BEAR' | 'USEC'): Task => ({
  id, name: 'Квест ' + id, minPlayerLevel: 1, kappaRequired: false, trader: 'Прапор', map: null, requires: [], reqs: [],
  loyalty: 1, traderReqs: [], maps: [], faction,
  objectives: give.map((g) => ({ id: g.oid, description: 'Сдать ' + g.oid, optional: false, give: { items: g.items, count: g.count, fir: !!g.fir } })),
});

const station = (id: string, levels: { id: string; items: { id: string; count: number; fir?: boolean }[] }[]): Station => ({
  id, name: 'Модуль ' + id,
  levels: levels.map((l, i) => ({ id: l.id, level: i + 1, time: 0, stations: [], traders: [], skills: [], items: l.items.map((r) => ({ ...r, fir: !!r.fir })) })),
});

const tasks = [
  task('q1', [{ oid: 'o1', items: ['gpu'], count: 2, fir: true }, { oid: 'o2', items: ['bolts'], count: 1 }]),
  task('q2', [{ oid: 'o3', items: ['gpu'], count: 1 }]),
  task('q3', [{ oid: 'o4', items: ['a', 'b'], count: 3 }]),
  task('qb', [{ oid: 'o5', items: ['bear'], count: 1 }], 'BEAR'),
];
const stations = [
  station('med', [
    { id: 'm1', items: [{ id: 'bolts', count: 2 }, { id: RUB, count: 5000 }] },
    { id: 'm2', items: [{ id: 'gpu', count: 1, fir: true }] },
    { id: 'm3', items: [{ id: 'ledx', count: 1 }] },
  ]),
];

describe('builtLevel', () => {
  it('считает уровни подряд с первого', () => {
    expect(builtLevel(stations[0], {})).toBe(0);
    expect(builtLevel(stations[0], { 'h:m1': true, 'h:m2': true })).toBe(2);
    expect(builtLevel(stations[0], { 'h:m2': true })).toBe(0); // без первого уровня — не построен
  });
});

describe('computeNeeds', () => {
  it('суммирует квесты и следующий уровень модулей, найденное в рейде отдельно', () => {
    const r = computeNeeds({ tasks, stations, done: {} });
    expect(r.needs.gpu).toMatchObject({ total: 3, fir: 2 });
    expect(r.needs.gpu.uses.map((u) => u.label)).toEqual(['Квест q1', 'Квест q2']);
    expect(r.needs.bolts).toMatchObject({ total: 3, fir: 0 });
    expect(r.needs.bolts.uses.map((u) => u.kind)).toEqual(['quest', 'hideout']);
    expect(r.needs.ledx).toBeUndefined(); // уровень 3 — не следующий
  });
  it('деньги — отдельно, «любой из списка» — в choices', () => {
    const r = computeNeeds({ tasks, stations, done: {} });
    expect(r.needs[RUB]).toBeUndefined();
    expect(r.money[RUB]).toBe(5000);
    expect(r.choices).toEqual([expect.objectContaining({ key: 'o4', items: ['a', 'b'], count: 3 })]);
  });
  it('выполненные, проваленные квесты и отмеченные цели не считаются', () => {
    const r = computeNeeds({ tasks, stations: [], done: { q1: true, 'f:q2': true, 'o:o4': true } });
    expect(r.needs.gpu).toBeUndefined();
    expect(r.choices).toEqual([]);
  });
  it('цель отмечена — остальные цели квеста считаются', () => {
    const r = computeNeeds({ tasks, stations: [], done: { 'o:o1': true } });
    expect(r.needs.gpu).toMatchObject({ total: 1, fir: 0 });
    expect(r.needs.bolts.total).toBe(1);
  });
  it('квест другой фракции пропускается, без фракции — считаются все', () => {
    expect(computeNeeds({ tasks, stations: [], done: {}, faction: 'USEC' }).needs.bear).toBeUndefined();
    expect(computeNeeds({ tasks, stations: [], done: {}, faction: 'BEAR' }).needs.bear?.total).toBe(1);
    expect(computeNeeds({ tasks, stations: [], done: {} }).needs.bear?.total).toBe(1);
  });
  it('scope all — все непостроенные уровни; построенные не считаются', () => {
    const r = computeNeeds({ tasks: [], stations, done: { 'h:m1': true }, scope: 'all' });
    expect(r.needs.bolts).toBeUndefined();
    expect(r.needs.gpu.uses[0]).toMatchObject({ label: 'Модуль med 2', kind: 'hideout', fir: true });
    expect(r.needs.ledx.total).toBe(1);
  });
  it('src: только квесты или только убежище', () => {
    expect(computeNeeds({ tasks, stations, done: {}, src: 'quests' }).needs.bolts.total).toBe(1);
    const h = computeNeeds({ tasks, stations, done: {}, src: 'hideout' });
    expect(h.needs.bolts.total).toBe(2);
    expect(h.needs.gpu).toBeUndefined();
    expect(h.choices).toEqual([]);
  });
});

describe('оружие и патроны в giveItem', () => {
  // В needs.ts нет фильтра по типу предмета: квест «сдать оружие/патроны» считается как любой другой предмет.
  // Раньше окно предмета само прятало блок для оружия и патронов — эти тесты держат расчёт, окно больше не прячет.
  const gunTasks = [
    task('gq', [{ oid: 'g1', items: ['ak74'], count: 1, fir: true }]),
    task('aq', [{ oid: 'a1', items: ['ammo545bs'], count: 120 }]),
  ];
  it('оружие и патроны для сдачи попадают в потребность', () => {
    const r = computeNeeds({ tasks: gunTasks, stations: [], done: {} });
    expect(r.needs.ak74).toMatchObject({ total: 1, fir: 1 });
    expect(r.needs.ammo545bs).toMatchObject({ total: 120, fir: 0 });
    expect(needVerdict(r.needs.ak74)).toBe('Нужен ×1 для квестов (найдено в рейде: 1)');
    expect(needVerdict(r.needs.ammo545bs)).toBe('Нужен ×120 для квестов');
  });
  it('после выполнения квеста патроны больше не нужны', () => {
    expect(computeNeeds({ tasks: gunTasks, stations: [], done: { aq: true } }).needs.ammo545bs).toBeUndefined();
  });
});

describe('needVerdict и needWhere', () => {
  it('для чего нужен', () => {
    const r = computeNeeds({ tasks, stations, done: {}, scope: 'all' });
    expect(needWhere(r.needs.bolts)).toBe('квестов и убежища');
    expect(needWhere(r.needs.ledx)).toBe('убежища');
    expect(needVerdict(r.needs.gpu)).toBe('Нужен ×4 для квестов и убежища (найдено в рейде: 3)');
    expect(needVerdict(undefined)).toBeNull();
    expect(needVerdict({ id: 'x', total: 0, fir: 0, uses: [] })).toBeNull();
  });
});

describe('needSummary', () => {
  it('строка для окна предмета', () => {
    expect(needSummary(undefined)).toBeNull();
    expect(needSummary({ id: 'x', total: 3, fir: 2, uses: [] })).toBe('Нужно: 3 шт. (найдено в рейде: 2)');
    expect(needSummary({ id: 'x', total: 1, fir: 0, uses: [] })).toBe('Нужно: 1 шт.');
  });
});
