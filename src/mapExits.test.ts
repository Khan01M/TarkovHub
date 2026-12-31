import { describe, expect, it } from 'vitest';
import { isUnExit, mergeExits } from './mapExits';

const E = (name: string, faction: string, x: number, z: number) => ({ name, faction, position: { x, z } });

describe('isUnExit', () => {
  it('находит ООН отдельным словом', () => {
    for (const n of ['Блокпост ООН', 'А-выход ООН у общаги', 'Южный пост ООН', 'UN Roadblock']) expect(isUnExit(n)).toBe(true);
    for (const n of ['Районный склад', 'Unknown', 'Туннель', 'Sun Pier', 'Блокпост ВС РФ']) expect(isUnExit(n)).toBe(false);
  });
});

describe('mergeExits', () => {
  it('одно место, одно имя у ЧВК и Дикого — одна метка с двумя сторонами', () => {
    const [m, ...rest] = mergeExits([E('ЗБ-1011', 'scav', 10, 10), E('ЗБ-1011', 'pmc', 14, 10)]);
    expect(rest).toEqual([]);
    expect(m.factions).toEqual(['pmc', 'scav']);
    expect(m.rows).toEqual([{ name: 'ЗБ-1011', factions: ['pmc', 'scav'] }]);
  });
  it('разные имена в одной точке — две строки, у каждой свои стороны', () => {
    const [m] = mergeExits([E('Блокпост ООН', 'pmc', -859, 0), E('Дорога на Таможню', 'scav', -859, 0)]);
    expect(m.un).toBe(true);
    expect(m.rows).toEqual([{ name: 'Блокпост ООН', factions: ['pmc'] }, { name: 'Дорога на Таможню', factions: ['scav'] }]);
  });
  it('имена отличаются только «ООН» — одна строка с «ООН», оба имени сохранены', () => {
    const [m] = mergeExits([E('А-Выход дорога на север', 'pmc', -543, -379), E('А-выход ООН Дорога на север', 'pmc', -543, -379)]);
    expect(m.rows).toEqual([{ name: 'А-выход ООН Дорога на север', factions: ['pmc'] }]);
    expect(m.names).toHaveLength(2);
  });
  it('разные выходы рядом не объединяет', () => expect(mergeExits([E('Спуск со скалы', 'pmc', 0, 0), E('Тропа альпиниста', 'pmc', 5, 0)])).toHaveLength(2));
  it('без координат — пропускает', () => expect(mergeExits([{ name: 'А', faction: 'pmc' }])).toEqual([]));
});
