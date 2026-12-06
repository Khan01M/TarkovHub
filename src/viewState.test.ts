import { describe, expect, it } from 'vitest';
import { memoryStore, readKey } from './storage';
import { byDateDesc, doneQuestCount, guideDate, myPromoModes, oneOf, promoOrder, sameTag, topLootPerSlot } from './viewState';

describe('viewState', () => {
  it('oneOf: чужое значение читается как начальное', () => {
    const s = memoryStore();
    const c = oneOf(['flea', 'slot'] as const);
    s.setItem('k', 'slot');
    expect(readKey(s, 'k', 'flea', c)).toBe('slot');
    s.setItem('k', 'старое');
    expect(readKey(s, 'k', 'flea', c)).toBe('flea');
  });

  it('doneQuestCount считает только выполненные квесты', () => {
    expect(doneQuestCount({ q1: true, q2: true, 'a:q3': true, 'promo:X': true, 'lvl:15': true, 'h:st1': true })).toBe(2);
    expect(doneQuestCount({})).toBe(0);
  });

  it('мой режим промокодов', () => {
    expect(myPromoModes('regular')).toEqual(['pvp', 'season', 'unknown']);
    expect(myPromoModes('pve')).toEqual(['pve', 'unknown']);
  });

  it('promoOrder: активированные ниже, затем статус и дата', () => {
    const codes = [
      { code: 'A', status: 'active', added: '2026-10-01' },
      { code: 'B', status: 'check', added: '2026-11-01' },
      { code: 'C', status: 'active', added: '2026-11-20' },
      { code: 'D', status: 'active', added: '2026-12-01' },
    ];
    expect(promoOrder(codes, (c) => c === 'D').map((c) => c.code)).toEqual(['C', 'A', 'B', 'D']);
    expect(codes[0].code).toBe('A'); // исходный массив не трогаем
  });

  it('guideDate: день, месяц, мусор', () => {
    expect(guideDate('2026-11-26')).toBe('26 ноября 2026');
    expect(guideDate('2026-11')).toBe('ноябрь 2026');
    expect(guideDate('2026-03-05')).toBe('5 марта 2026');
    expect(guideDate('вчера')).toBe('вчера');
    expect(guideDate('2026-13')).toBe('2026-13');
    expect(guideDate()).toBe('');
  });

  it('byDateDesc: новые выше, месяц — раньше дней месяца, без даты — в конце', () => {
    const ds = [undefined, '2026-11', '2026-11-26', '2026-10-30', '2026-12'];
    expect([...ds].sort(byDateDesc)).toEqual(['2026-12', '2026-11-26', '2026-11', '2026-10-30', undefined]);
  });

  it('sameTag: тот же тег, без самого гайда, новые выше', () => {
    const all = [
      { id: 'a', tag: 'Карты', date: '2026-10' }, { id: 'b', tag: 'Карты', date: '2026-11-02' },
      { id: 'c', tag: 'Сезон' }, { id: 'd', tag: 'Карты' }, { id: 'e', tag: 'Карты', date: '2026-11' },
    ];
    expect(sameTag(all, all[0], 2).map((g) => g.id)).toEqual(['b', 'e']);
    expect(sameTag(all, all[2])).toEqual([]);
  });

  it('topLootPerSlot: бартер по цене за клетку', () => {
    const items = [
      { id: 'big', avg24hPrice: 400000, width: 2, height: 2, types: ['barter'] },
      { id: 'small', avg24hPrice: 150000, width: 1, height: 1, types: ['barter'] },
      { id: 'gun', avg24hPrice: 900000, width: 1, height: 1, types: ['gun'] },
      { id: 'noprice', avg24hPrice: 0, types: ['barter'] },
    ];
    const r = topLootPerSlot(items);
    expect(r.map((i) => i.id)).toEqual(['small', 'big']);
    expect(r[1].perSlot).toBe(100000);
    expect(r[1].slots).toBe(4);
  });
});
