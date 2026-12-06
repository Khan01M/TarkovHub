import { describe, expect, it } from 'vitest';
import { activeFilters, QuestFilterState } from './questFilters';

const base: QuestFilterState = { q: '', map: '', kappa: false, hideDone: false, trader: '', together: false, onlyOpen: true, byLoyalty: false };
const ids = (f: Partial<QuestFilterState>) => activeFilters({ ...base, ...f }).map((x) => x.id);
const panel = (f: Partial<QuestFilterState>) => activeFilters({ ...base, ...f }).filter((x) => x.panel).map((x) => x.id);

describe('activeFilters', () => {
  it('ничего не выбрано — фильтров нет', () => {
    expect(ids({})).toEqual([]);
    expect(ids({ q: '   ' })).toEqual([]);
  });

  it('карта и Каппа — в блоке фильтров', () => {
    expect(panel({ map: 'Берег', kappa: true })).toEqual(['map', 'kappa']);
  });

  it('«Скрыть выполненные» считается только во «Всех квестах»', () => {
    expect(ids({ hideDone: true, onlyOpen: true })).toEqual([]);
    expect(panel({ hideDone: true, onlyOpen: false })).toEqual(['hideDone']);
  });

  it('торговец: в «открытых» — фильтр, но не в блоке; «по лояльности» — не фильтр', () => {
    expect(ids({ trader: 'Прапор' })).toEqual(['trader']);
    expect(panel({ trader: 'Прапор' })).toEqual([]);
    expect(panel({ trader: 'Прапор', onlyOpen: false })).toEqual(['trader']);
    expect(ids({ trader: 'Прапор', onlyOpen: false, byLoyalty: true })).toEqual([]);
  });

  it('поиск и «вместе с» — активные, но не в счётчике блока', () => {
    const r = activeFilters({ ...base, q: ' ключ ', together: true });
    expect(r.map((x) => x.id)).toEqual(['q', 'together']);
    expect(r.every((x) => !x.panel)).toBe(true);
    expect(r[0].label).toBe('«ключ»');
  });
});
