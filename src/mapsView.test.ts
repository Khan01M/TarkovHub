import { describe, expect, it } from 'vitest';
import { extraLayersOn, mapHash, mapSlug, pickerCounts, toggleExtracts, type Show } from './mapsView';

const show: Show = { pmc: true, shared: true, scav: true, spawns: false, quests: true, loot: false };

describe('extraLayersOn', () => {
  it('не считает выходы, квесты и боссов', () => expect(extraLayersOn(show, { boss: true }, { boss: 5 }, true)).toBe(0));
  it('считает включённые слои, у которых есть точки на карте', () =>
    expect(extraLayersOn({ ...show, spawns: true, loot: true }, { stash: true, lock: true, hazard: false }, { stash: 4, hazard: 2 }, true)).toBe(3));
  it('без картинки карты работает только «Появление»', () =>
    expect(extraLayersOn({ ...show, spawns: true, loot: true }, { stash: true }, { stash: 4 }, false)).toBe(1));
});

describe('toggleExtracts', () => {
  const fr = (s: Show) => [s.pmc, s.shared, s.scav];
  it('включена часть — выключает все', () => expect(fr(toggleExtracts({ ...show, scav: false }, []))).toEqual([false, false, false]));
  it('возвращает прошлый набор, остальные слои не трогает', () => {
    const off = { ...show, pmc: false, shared: false, scav: false, loot: true };
    expect(fr(toggleExtracts(off, ['pmc', 'shared']))).toEqual([true, true, false]);
    expect(fr(toggleExtracts(off, []))).toEqual([true, true, true]);
    expect(toggleExtracts(off, []).loot).toBe(true);
  });
});

describe('pickerCounts', () => {
  it('вариант карты получает число основной, пустая карта — ноль', () =>
    expect(pickerCounts(['Завод', 'Ночной Завод', 'Лес'], [{ map: 'Завод', tasks: [1, 2] }])).toEqual({ 'Завод': 2, 'Ночной Завод': 2, 'Лес': 0 }));
});

describe('адрес карты', () => {
  it('читает карту из адреса, трансляцию и другие страницы — нет', () => {
    expect(mapSlug('#/maps/woods')).toBe('woods');
    expect(mapSlug('#/maps/streets-of-tarkov/')).toBe('streets-of-tarkov');
    for (const h of ['', '#/maps', '#/maps/', '#/maps/live', '#/maps/live/ABC123', '#/bosses/killa', '#/maps/%E0%A4%A']) expect(mapSlug(h)).toBe('');
  });
  it('меняет адрес только на странице карт и только если он другой', () => {
    expect(mapHash('#/maps', 'woods')).toBe('#/maps/woods');
    expect(mapHash('#/maps/нет-такой', 'woods')).toBe('#/maps/woods');
    for (const h of ['#/maps/woods', '#/maps/live/ABC123', '#/maps/live', '#/home', '#/mapsx']) expect(mapHash(h, 'woods')).toBeNull();
  });
});
