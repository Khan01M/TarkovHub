import { describe, expect, it } from 'vitest';
import { forceLabel, placeLabels, splitName, type LabelIn, type Rect } from './mapLabels';

const area: Rect = { x: 0, y: 0, w: 400, h: 300 };
const L = (id: string, x: number, y: number, prio = 1, w = 80): LabelIn => ({ id, x, y, r: 6, prio, sizes: [{ w, h: 14 }] });
const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('placeLabels', () => {
  it('свободная метка — подпись справа', () => {
    const [p] = placeLabels([L('a', 100, 100)], area);
    expect([p.x, p.y]).toEqual([110, 93]);
  });
  it('у правого края подпись уходит влево и не обрезается', () => {
    const [p] = placeLabels([L('a', 390, 100)], area);
    expect(p.x + p.w).toBeLessThanOrEqual(390);
  });
  it('у нижнего и верхнего края не вылезает из области', () => {
    for (const p of placeLabels([L('a', 200, 2, 1, 380), L('b', 200, 298, 1, 380)], area)) {
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y + p.h).toBeLessThanOrEqual(300);
    }
  });
  it('подписи соседних меток не пересекаются', () => {
    const got = placeLabels(Array.from({ length: 12 }, (_, i) => L('p' + i, 150 + (i % 4) * 20, 100 + Math.floor(i / 4) * 12)), area);
    for (const a of got) for (const b of got) if (a !== b) expect(hit(a, b)).toBe(false);
    expect(got.length).toBeGreaterThan(3);
    expect(got.length).toBeLessThan(12);
  });
  it('места на одну — остаётся та, что важнее', () => {
    const small = { x: 0, y: 0, w: 100, h: 20 };
    expect(placeLabels([L('a', 6, 10, 1), L('b', 7, 10, 5)], small).map((p) => p.id)).toEqual(['b']);
  });
  it('чужая метка и кнопки мешают, своя — нет', () => {
    const own = { x: 94, y: 94, w: 30, h: 12, own: 'a' };
    expect(placeLabels([L('a', 100, 100)], area, [own])[0].x).toBe(110);
    expect(placeLabels([L('a', 100, 100)], area, [{ ...own, own: 'b' }])[0].x).toBeLessThan(20);
  });
  it('мягкие препятствия обходит, если есть куда, иначе ставит поверх', () => {
    expect(placeLabels([L('a', 100, 100)], area, [], [{ x: 110, y: 90, w: 20, h: 20 }])[0].x).toBeLessThan(110);
    expect(placeLabels([L('a', 100, 100)], area, [], [area])).toHaveLength(1);
  });
  it('в одну строку не влезло — берёт вариант в две', () => {
    const l: LabelIn = { ...L('a', 60, 50), sizes: [{ w: 200, h: 14 }, { w: 90, h: 28 }] };
    expect(placeLabels([l], { x: 0, y: 0, w: 170, h: 100 })[0].size).toBe(1);
  });
  it('метка за краем карты подписи не получает', () => expect(placeLabels([L('a', -20, 50)], area)).toEqual([]));
});

describe('forceLabel', () => {
  it('показывает подпись, даже когда свободного места нет, и держит её в области', () => {
    const p = forceLabel(L('a', 395, 5), area, [area]);
    expect(p.x + p.w).toBeLessThanOrEqual(400);
    expect(p.y).toBeGreaterThanOrEqual(0);
  });
});

describe('splitName', () => {
  it('делит длинное имя примерно пополам', () => expect(splitName('А-выход ООН у общаги')).toEqual(['А-выход ООН', 'у общаги']));
  it('короткое и однословное не делит', () => { expect(splitName('Маяк')).toBeNull(); expect(splitName('Электростанция-1')).toBeNull(); });
});
