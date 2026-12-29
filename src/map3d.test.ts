import { describe, expect, it } from 'vitest';
import { floorCells, floorPlates, groundAt, groundSamples, inside, pickGroups, quantile } from './map3d';
import { itemDepth, project3, slices } from './item3d';
import { boxCat, itemCat } from './lootCat';
import { imageRect, mapImage, projector } from './mapImages';

describe('рельеф 3D-карты', () => {
  it('верхние этажи не поднимают землю', () => {
    // Таможня, общежития: 2 и 3 этаж — по mapFloorsData
    const s = groundSamples('customs', [{ x: 200, y: 0.5, z: 150 }, { x: 201, y: 4, z: 151 }, { x: 201, y: 8, z: 151 }]);
    expect(s).toHaveLength(1);
    expect(s[0].y).toBe(0.5);
  });
  it('высота между точками — между их высотами, у точки — её', () => {
    const s = [{ x: 0, y: 0, z: 0 }, { x: 100, y: 20, z: 0 }];
    expect(groundAt(s, 50, 0)).toBeCloseTo(10);
    expect(groundAt(s, 100, 0)).toBeCloseTo(20, 1);
    expect(groundAt([], 0, 0)).toBe(0);
  });
  it('плита этажа без точек и без нижней границы не рисуется', () => {
    expect(floorPlates('customs', []).every((p) => Math.abs(p.y) < 500)).toBe(true);
  });
  it('карта без плана: пол только рядом с точками', () => {
    const c = floorCells('icebreaker', [{ x: 0, y: 10, z: 0 }]);
    expect(c.length).toBeGreaterThan(3);
    expect(c.every((q) => Math.hypot(q.x, q.z) <= 6)).toBe(true);
    expect(quantile([], 0.5)).toBe(0);
  });
  it('из SVG берутся только здания, со вложенными группами и без стилей', () => {
    const out = pickGroups('<svg><g id="G"><g id="Trees"><path d="t"/></g><g id="Buildings" style="x"><g id="a"><path d="b"/></g><g id="e"/></g><g id="Z"><path d="z"/></g></g></svg>', /^buildings$/i);
    expect(out).toContain('d="b"');
    expect(out).not.toMatch(/d="t"|d="z"|style/);
    expect(out.match(/<g/g)!.length).toBe(3);
  });
  it('точка внутри контура', () => {
    const p = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
    expect(inside(p, 2, 2)).toBe(true);
    expect(inside(p, 5, 2)).toBe(false);
  });
  it('углы карты совпадают с прямоугольником картинки', () => {
    const cfg = mapImage('customs')!, r = imageRect(cfg), [x, y] = projector(cfg.rotation)(698, -307);
    expect([r.x, r.x + r.w]).toContain(x); expect([r.y, r.y + r.h]).toContain(y);
    expect([r.w, r.h]).toEqual([1070, 544]);
  });
});

describe('3D предмета', () => {
  it('слои идут без щелей от середины до полной толщины', () => {
    const s = slices(0.2, 0.1, 9);
    expect(s[0].from).toBe(0);
    s.slice(1).forEach((l, i) => expect(l.from).toBeCloseTo(s[i].to));
    expect(s[8].to).toBeCloseTo(0.1);
  });
  it('прямо — картинка без искажений, сзади — зеркально', () => {
    expect(project3({ yaw: 0, pitch: 0, zoom: 1 })).toMatchObject({ a: 1, d: 1, dx: 0, front: 1 });
    expect(project3({ yaw: Math.PI, pitch: 0, zoom: 1 }).a).toBeCloseTo(-1);
  });
  it('постер тоньше рюкзака', () => {
    const d = (t: string) => itemDepth({ types: [t], width: 1, height: 1 }).depth;
    expect(d('poster')).toBeLessThan(d('backpack'));
  });
});

describe('виды лута', () => {
  const cats = { k: { normalizedName: 'key' }, e: { normalizedName: 'electronics' }, j: { normalizedName: 'jewelry' } };
  it('по категориям и типам', () => {
    expect(itemCat({ types: [], categories: ['k'] }, cats)).toBe('key');
    expect(itemCat({ types: ['barter'], categories: ['e'] }, cats)).toBe('elec');
    expect(itemCat({ types: ['barter'], categories: ['j'] }, cats)).toBe('val');
    expect(itemCat({ types: ['barter'] }, cats)).toBe('barter');
    expect(itemCat({ types: ['gun'] }, cats)).toBe('gun');
    expect(itemCat(undefined, cats)).toBe('other');
  });
  it('контейнеры', () => {
    expect(['Сейф', 'Медукладка', 'Черный оружейный ящик', 'Системный блок', 'Схрон Штурмана'].map(boxCat)).toEqual(['val', 'med', 'gun', 'elec', 'other']);
  });
});
