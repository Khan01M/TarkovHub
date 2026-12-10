import { describe, expect, it } from 'vitest';
import { countAt, easeOutCubic } from './useCountUp';

describe('countAt — значение счётчика на Главной', () => {
  it('начинает с from и заканчивает ровно на to', () => {
    expect(countAt(0, 37, 0)).toBe(0);
    expect(countAt(0, 37, 1)).toBe(37);
    expect(countAt(12, 5, 1)).toBe(5);
  });
  it('за пределами 0…1 и при NaN не выходит за концы', () => {
    expect(countAt(0, 10, -1)).toBe(0);
    expect(countAt(0, 10, 2)).toBe(10);
    expect(countAt(0, 10, NaN)).toBe(10);
  });
  it('растёт монотонно и к середине уже прошёл больше половины пути', () => {
    let prev = -1;
    for (let i = 0; i <= 20; i++) {
      const v = countAt(0, 100, i / 20);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
    expect(countAt(0, 100, 0.5)).toBeGreaterThan(50);
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875);
  });
});
