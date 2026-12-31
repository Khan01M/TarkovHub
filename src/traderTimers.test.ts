import { describe, it, expect } from 'vitest';
import { parseTimers, formatLeft, needsRefresh } from './traderTimers';

const MIN = 60000, H = 60 * MIN;
const T0 = Date.parse('2026-12-10T00:00:00.000Z');

describe('formatLeft', () => {
  it('часы и минуты', () => expect(formatLeft(T0 + 2 * H + 15 * MIN, T0)).toBe('2 ч 15 мин'));
  it('только минуты', () => expect(formatLeft(T0 + 15 * MIN + 59000, T0)).toBe('15 мин'));
  it('ровно часы', () => expect(formatLeft(T0 + 3 * H, T0)).toBe('3 ч'));
  it('меньше минуты', () => expect(formatLeft(T0 + 30000, T0)).toBe('меньше минуты'));
  it('сутки', () => expect(formatLeft(T0 + 26 * H, T0)).toBe('1 д 2 ч'));
  it('время вышло — не отрицательный таймер', () => {
    expect(formatLeft(T0, T0)).toBe('обновляется…');
    expect(formatLeft(T0 - 5 * H, T0)).toBe('обновляется…');
  });
});

describe('parseTimers', () => {
  const data = {
    a: { id: 'a', name: 'a Nickname', normalizedName: 'prapor', resetTime: '2026-12-10T02:00:00.000Z' },
    b: { id: 'b', name: 'b Nickname', normalizedName: 'fence', resetTime: '2026-12-10T01:00:00.000Z' },
    c: { id: 'c', name: 'c Nickname', normalizedName: 'x' },
    d: { id: 'd', name: 'd Nickname', normalizedName: 'y', resetTime: 'мусор' },
  };
  it('берёт названия из перевода, сортирует, пропускает без времени', () => {
    const t = parseTimers(data, { 'a Nickname': 'Прапор' });
    expect(t.map((x) => x.name)).toEqual(['fence', 'Прапор']);
    expect(t[0].resetAt).toBe(Date.parse('2026-12-10T01:00:00.000Z'));
  });
  it('пустой набор не падает', () => expect(parseTimers(undefined, {})).toEqual([]));
});

describe('needsRefresh', () => {
  const past = [{ id: 'a', name: 'a', resetAt: T0 - MIN }];
  const future = [{ id: 'a', name: 'a', resetAt: T0 + MIN }];
  it('нет прошедших — не нужно', () => expect(needsRefresh(future, T0, 0)).toBe(false));
  it('первая загрузка не удалась, данных нет — пробуем ещё, но не чаще раза в минуту', () => {
    expect(needsRefresh([], T0, T0 - 60000)).toBe(true);
    expect(needsRefresh([], T0, T0 - 30000)).toBe(false);
  });
  it('есть прошедшее — нужно', () => expect(needsRefresh(past, T0, 0)).toBe(true));
  it('не чаще раза в минуту', () => {
    expect(needsRefresh(past, T0, T0 - 30000)).toBe(false);
    expect(needsRefresh(past, T0, T0 - 60000)).toBe(true);
  });
});
