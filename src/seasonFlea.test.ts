import { describe, it, expect } from 'vitest';
import { euroRate, fixSeasonFlea } from './seasonFlea';

const NOW = Date.parse('2027-01-10T12:00:00Z');
const set = () => ({
  '569668774bdc2da2298b4568': { buyFromTrader: [{ currency: 'USD', price: 1, priceRUB: 252 }, { currency: 'RUB', price: 184, priceRUB: 184 }] },
  fresh: { lastScan: '2027-01-10T10:00:00Z', avg24hPrice: 100, lastLowPrice: 90, lastOfferCount: 3 },
  old: { lastScan: '2026-12-26T22:00:00Z', avg24hPrice: 840, lastLowPrice: 800, lastOfferCount: 1 },
}) as Record<string, any>;

describe('барахолка сезона', () => {
  it('курс — за рубли, а не через доллар', () => expect(euroRate(set())).toBe(184));
  it('свежие цены — в рублях, старые убираем; повторный вызов ничего не меняет', () => {
    const s = set();
    fixSeasonFlea(s, NOW); fixSeasonFlea(s, NOW);
    expect(s.fresh).toMatchObject({ avg24hPrice: 18400, lastLowPrice: 16560, lastOfferCount: 3 });
    expect(s.old).toMatchObject({ avg24hPrice: null, lastLowPrice: null, lastOfferCount: null });
  });
});
