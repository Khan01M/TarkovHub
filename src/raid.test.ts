import { describe, it, expect } from 'vitest';
import { capList, extractGroups } from './raid';

describe('capList — «максимум N и ещё M»', () => {
  it('режет список и считает остаток', () => {
    expect(capList(['a', 'b', 'c', 'd', 'e'], 3)).toEqual({ shown: ['a', 'b', 'c'], rest: 2 });
  });
  it('короткий список — без остатка', () => {
    expect(capList(['a', 'b'], 3)).toEqual({ shown: ['a', 'b'], rest: 0 });
    expect(capList([], 3)).toEqual({ shown: [], rest: 0 });
  });
  it('отрицательный предел — ничего не показываем', () => {
    expect(capList(['a'], -1)).toEqual({ shown: [], rest: 1 });
  });
});

describe('extractGroups — выходы чипами по группам', () => {
  const ex = [
    { name: 'Тоннель', faction: 'pmc', position: { x: 1, y: 0, z: 2 } },
    { name: 'Дорога', faction: 'scav', position: null },
    { name: 'Лодка', faction: 'shared', position: { x: 5, y: 0, z: 6 } },
    { name: 'Тоннель', faction: 'pmc', position: { x: 9, y: 0, z: 9 } },
    { name: 'Без группы', faction: 'other' },
  ];
  it('порядок групп ЧВК → Общий → Дикий, повторы схлопнуты, чужие группы отброшены', () => {
    const g = extractGroups(ex, true);
    expect(g.map((x) => x.faction)).toEqual(['pmc', 'shared', 'scav']);
    expect(g[0].list).toEqual([{ name: 'Тоннель', pt: [1, 2] }]);
  });
  it('без координат — чип неактивный', () => {
    expect(extractGroups(ex, true)[2].list[0]).toEqual({ name: 'Дорога', pt: null });
  });
  it('карта без картинки — все чипы неактивные', () => {
    expect(extractGroups(ex, false).every((g) => g.list.every((c) => c.pt === null))).toBe(true);
  });
  it('пустые группы и пустые данные', () => {
    expect(extractGroups([{ name: 'A', faction: 'pmc' }], true).map((g) => g.faction)).toEqual(['pmc']);
    expect(extractGroups(undefined, true)).toEqual([]);
  });
});
