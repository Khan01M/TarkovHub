import { describe, it, expect } from 'vitest';
import { penClass, piercesClass, PEN_CHIPS, penChipTitle } from './ammoPen';

describe('penClass — класс брони по пробитию', () => {
  it('пробитие / 10, от 0 до 6', () => {
    expect([0, 9, 10, 29, 30, 39, 40, 59, 60, 75].map(penClass)).toEqual([0, 0, 1, 2, 3, 3, 4, 5, 6, 6]);
  });
  it('мусор в данных — 0', () => {
    expect(penClass(NaN)).toBe(0);
    expect(penClass(-5)).toBe(0);
  });
});

describe('piercesClass — чипы «Пробивает N класс»', () => {
  it('без фильтра проходят все', () => {
    expect(piercesClass(5, '')).toBe(true);
  });
  it('порог — 10 × класс', () => {
    expect(piercesClass(29, '3')).toBe(false);
    expect(piercesClass(30, '3')).toBe(true);
    expect(piercesClass(44, '4')).toBe(true);
    expect(piercesClass(49, '5')).toBe(false);
    expect(piercesClass(60, '6')).toBe(true);
    expect(piercesClass(80, '6')).toBe(true);
  });
  it('чипы 3–6 и понятная подсказка', () => {
    expect([...PEN_CHIPS]).toEqual(['3', '4', '5', '6']);
    expect(penChipTitle('4')).toContain('пробитием 40');
  });
});
