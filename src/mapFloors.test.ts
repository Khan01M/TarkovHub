import { describe, it, expect } from 'vitest';
import { floorOf, floorList, floorName, floorSpread, floorsOf, mapKey } from './mapFloors';
import { FLOORS } from './mapFloorsData';
import { dropLayers } from './components/MapView';

// Точки взяты по границам из maps.json tarkov.dev (mapFloorsData.ts):
// общага Таможни — прямоугольник [243, 190] … [165, 125]; 2 этаж — высота 2,7–6,5, 3 этаж — от 5,7.
describe('floorOf', () => {
  it('общага Таможни: этаж по высоте', () => {
    expect(floorOf('customs', 200, 1, 150)).toBe('');              // первый этаж
    expect(floorOf('customs', 200, 4, 150)).toBe('Second_Floor');
    expect(floorOf('customs', 200, 8, 150)).toBe('Third_Floor');
  });
  it('диапазоны пересекаются (5,7–6,5) — берётся первый подходящий этаж, как у tarkov.dev', () => {
    expect(floorOf('customs', 200, 6, 150)).toBe('Second_Floor');
  });
  it('та же высота вне зданий этажа — земля (холм, а не второй этаж)', () => {
    expect(floorOf('customs', 0, 4, 0)).toBe('');
  });
  it('подвал под рубильником Таможни', () => {
    expect(floorOf('customs', 330, -1, -50)).toBe('Underground_Level');
  });
  it('верхняя граница не входит в этаж, нижняя входит', () => {
    expect(floorOf('factory', 0, 3, 0)).toBe('Second_Floor');
    expect(floorOf('factory', 0, 6, 0)).toBe('Third_Floor');
    expect(floorOf('factory', 0, 2.99, 0)).toBe('');
  });
  it('Завод без прямоугольников: подвал, 2 и 3 этаж по одной высоте', () => {
    expect(floorOf('factory', 10, -2, 10)).toBe('Basement');
    expect(floorOf('factory', 10, 4, 10)).toBe('Second_Floor');
    expect(floorOf('factory', 10, 1, 10)).toBe('');
  });
  it('варианты карт с той же местностью (ночной Завод, тёмная Лаборатория)', () => {
    expect(mapKey('night-factory')).toBe('factory');
    expect(floorOf('night-factory', 10, -2, 10)).toBe('Basement');
    expect(floorOf('the-lab-dark', -150, 5, -300)).toBe('2nd');
  });
  it('Ледокол: палуба по высоте, лазарет — основа', () => {
    expect(floorOf('icebreaker', 0, 19, 0)).toBe('');
    expect(floorOf('icebreaker', 0, 33, 0)).toBe('5_cabins');
    expect(floorOf('icebreaker', 0, 16, 0)).toBe('-1_storage_security');
    expect(floorOf('icebreaker', 0, 14, 0)).toBe('-2_fuel_pumps');
    // 5,7–12,9 есть и у машинного отделения, и у насосов — берётся первое, как у tarkov.dev
    expect(floorOf('icebreaker', 0, 10, 0)).toBe('-3_engine_room');
  });
  it('без высоты или на карте без этажей — земля', () => {
    expect(floorOf('customs', 200, undefined, 150)).toBe('');
    expect(floorOf('customs', 200, NaN, 150)).toBe('');
    expect(floorOf('woods', 0, 50, 0)).toBe('');
    expect(floorOf('unknown-map', 0, 50, 0)).toBe('');
  });
});

describe('названия и порядок этажей', () => {
  it('в списке сначала подземный уровень, потом снизу вверх', () => {
    expect(floorList('factory').map((f) => f.short)).toEqual(['−1', '2', '3']);
    expect(floorList('customs').map((f) => f.short)).toEqual(['−1', '2', '3', '4']);
    expect(floorList('icebreaker').map((f) => f.short)).toEqual(['−3', '−2', '−1', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
    expect(floorList('woods')).toEqual([]);
  });
  it('земля называется по карте, этаж — по-русски', () => {
    expect(floorName('customs', '')).toBe('1 этаж и улица');
    expect(floorName('factory', '')).toBe('1 этаж');
    expect(floorName('the-lab', '')).toBe('1 уровень');
    expect(floorName('customs', 'Second_Floor')).toBe('2 этаж');
    expect(floorName('reserve', 'Bunkers')).toBe('Бункеры');
  });
  it('у Развязки 2 этаж — слой First_Floor (так в SVG Shebuka), у Таможни — Second_Floor', () => {
    expect(floorsOf('interchange')!.floors.find((f) => f.short === '2')!.id).toBe('First_Floor');
    expect(floorsOf('customs')!.floors.find((f) => f.short === '2')!.id).toBe('Second_Floor');
  });
  it('разброс точек квеста: земля первой, затем этажи по порядку', () => {
    expect(floorSpread('customs', ['Third_Floor', '', 'Second_Floor', 'Third_Floor'])).toEqual([
      { id: '', name: '1 этаж и улица', n: 1 },
      { id: 'Second_Floor', name: '2 этаж', n: 1 },
      { id: 'Third_Floor', name: '3 этаж', n: 2 },
    ]);
    expect(floorSpread('woods', ['', ''])).toEqual([]);
  });
});

describe('данные этажей', () => {
  it('у каждого этажа есть высоты, метки на карте не повторяются, у Лаборатории и Ледокола — плитки', () => {
    for (const [key, mf] of Object.entries(FLOORS)) {
      const shorts = mf.floors.map((f) => f.short);
      expect(new Set(shorts).size, key).toBe(shorts.length);
      for (const f of mf.floors) {
        expect(f.ext.length, `${key} ${f.name}`).toBeGreaterThan(0);
        for (const e of f.ext) expect(e.h[0], `${key} ${f.name}`).toBeLessThan(e.h[1]);
        if (key === 'the-lab' || key === 'icebreaker') expect(f.url).toMatch(/\{z\}\/\{x\}\/\{y\}\.png$/);
      }
    }
  });
});

describe('dropLayers', () => {
  const svg = '<svg><g id="Ground_Level"><path/></g><g id="First_Floor"><g id="Floor-1"/></g><g id="Second_Floor"><path/></g><g id="Third_Floor"></g></svg>';
  it('прячет только скрытые этажи, интерьеры первого этажа остаются', () => {
    const out = dropLayers(svg, ['Second_Floor']);
    expect(out).toContain('id="Ground_Level"');
    expect(out).toContain('id="First_Floor"');
    expect(out).toContain('id="Floor-1"');
    expect(out).not.toContain('id="Second_Floor"');
    expect(out).toContain('id="Third_Floor"');
  });
  it('вырезает скрипты и обработчики', () => {
    const out = dropLayers('<svg onload="x()"><script>x()</script><g id="A"/></svg>', []);
    expect(out).not.toMatch(/script|onload/);
  });
});
