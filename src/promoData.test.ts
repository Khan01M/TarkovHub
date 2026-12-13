import { describe, it, expect } from 'vitest';
import bundled from '../public/promocodes.json';
import { cleanPromo, promoCounts } from './promoData';

describe('cleanPromo — файл промокодов с сайта', () => {
  it('отбрасывает записи без кода, с чужим статусом или режимом и повторы', () => {
    const d = cleanPromo({ codes: [
      { code: 'A', mode: 'pve', status: 'active' },
      { code: 'A', mode: 'pve', status: 'check' },
      { code: ' ', mode: 'pve', status: 'active' },
      { code: 'B', mode: 'pve', status: 'working' },
      { code: 'C', mode: 'arena', status: 'active' },
      { code: 'D', mode: 'pvp', status: 'check', rewards: 5 },
    ] });
    expect(d?.codes.map((c) => c.code)).toEqual(['A', 'D']);
    expect(d?.codes[1].rewards).toBe('');
  });
  it('мусор вместо файла — null', () => {
    expect(cleanPromo(null)).toBeNull();
    expect(cleanPromo({ codes: 'x' })).toBeNull();
  });
  it('встроенная копия читается', () => {
    expect(cleanPromo(bundled)?.codes.length).toBeGreaterThan(0);
  });
});

describe('promoCounts — плитка «Промокоды» на Главной', () => {
  it('считает рабочие и «проверьте», истёкшие не считает', () => {
    const d = cleanPromo({ codes: [
      { code: 'A', mode: 'pve', status: 'active' },
      { code: 'B', mode: 'pvp', status: 'active' },
      { code: 'C', mode: 'pve', status: 'check' },
      { code: 'D', mode: 'pve', status: 'expired' },
    ] })!;
    expect(promoCounts(d.codes)).toEqual({ active: 2, check: 1 });
    expect(promoCounts([])).toEqual({ active: 0, check: 0 });
  });
});
