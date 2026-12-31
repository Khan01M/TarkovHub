import { describe, expect, it } from 'vitest';
import { holidayYear, isHoliday, untilNewYear } from './holiday';

describe('новогоднее оформление', () => {
  it('только с 15 декабря по 14 января', () => {
    expect(isHoliday(new Date(2026, 11, 14, 23, 59))).toBe(false);
    expect(isHoliday(new Date(2026, 11, 15))).toBe(true);
    expect(isHoliday(new Date(2027, 0, 14, 23, 59))).toBe(true);
    expect(isHoliday(new Date(2027, 0, 15))).toBe(false);
    expect(isHoliday(new Date(2027, 6, 1))).toBe(false);
  });
  it('год не меняется при переходе через полночь', () => {
    expect(holidayYear(new Date(2026, 11, 31, 23, 59, 59))).toBe(2027);
    expect(holidayYear(new Date(2027, 0, 1))).toBe(2027);
  });
  it('отсчёт: дни, часы, минуты, после полуночи пропадает', () => {
    expect(untilNewYear(new Date(2026, 11, 22, 18))).toBe('10 дней');
    expect(untilNewYear(new Date(2026, 11, 30, 23, 59))).toBe('2 дня');
    expect(untilNewYear(new Date(2026, 11, 31))).toBe('24 ч');
    expect(untilNewYear(new Date(2026, 11, 31, 18, 48))).toBe('5 ч 12 мин');
    expect(untilNewYear(new Date(2026, 11, 31, 23, 59, 40))).toBe('1 мин');
    expect(untilNewYear(new Date(2027, 0, 1))).toBeNull();
  });
});
