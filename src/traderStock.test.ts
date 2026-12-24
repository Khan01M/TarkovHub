import { describe, expect, it } from 'vitest';
import type { Barter, Craft, Item, Station, Task, Trader } from './api';
import { craftStations, stationCrafts } from './crafts';
import { buyPrice, createPlayer, fleaFee, sellPrice, traderStock, type Marks } from './traderStock';

const ROUBLE = '5449016a4bdc2d6f028b456f';
const item = (id: string, extra: Partial<Item> = {}): Item => ({ id, name: id, shortName: id, types: [], width: 1, height: 1, sellFor: [], buyFor: [], ...extra });
const cash = (trader: string, priceRUB: number, level = 1, task?: string) => ({ trader, price: priceRUB, currency: 'RUB' as const, priceRUB, level, task });
const task = (id: string, trader: string, extra: Partial<Task> = {}): Task => ({
  id, name: 'Квест ' + id, minPlayerLevel: 1, kappaRequired: false, trader, map: null, maps: [], objectives: [], requires: [], reqs: [], loyalty: 1, traderReqs: [], ...extra,
});
const trader = (id: string, name: string): Trader => ({
  id, slug: id, name, currency: 'RUB', order: 0,
  levels: [1, 2, 3].map((level) => ({ level, playerLevel: [1, 12, 26][level - 1], reputation: level / 10, commerce: 0 })),
});
const traders = [trader('mech', 'Механик'), trader('jag', 'Егерь')];
const tasks = [
  task('q1', 'Механик'), task('q2', 'Механик', { loyalty: 2, minPlayerLevel: 14 }),
  task('qs', 'Механик', { unlocks: [{ id: 'x', start: true }, { id: 'y' }] }),
  task('qb', 'Механик', { faction: 'BEAR' }), task('j1', 'Егерь', { traderUnlock: 'q1' }),
];
const player = (done: Marks = {}, faction = '') => createPlayer({ done, tasks, traders, faction });
const one = (done: Marks, level: number, t?: string, tr = 'mech') =>
  traderStock(tr, { items: [item('x', { offers: [cash(tr, 100, level, t)] })], barters: [] }, player(done))[0];

describe('доступ к товару', () => {
  it('ЛЛ1 без условий — доступен всегда', () => {
    expect(one({}, 1)).toMatchObject({ access: 'ok', reqs: [] });
  });

  it('ЛЛ не указан — неизвестно, а не доступно', () => {
    expect(one({}, 2)).toMatchObject({
      access: 'unknown',
      reqs: [{ kind: 'loyalty', ok: null, trader: 'Механик', level: 2, current: null, playerLevel: 12, playerLevelOk: null, reputation: 0.2 }],
    });
    // уровень ЧВК хватает, но репутация неизвестна
    expect(one({ 'lvl:30': true }, 2)).toMatchObject({ access: 'unknown', reqs: [{ playerLevelOk: true }] });
  });

  it('ЛЛ указан — по нему; уровень ЧВК мал — точно закрыто', () => {
    expect(one({ 'll:Механик:2': true }, 2).access).toBe('ok');
    expect(one({ 'll:Механик:2': true }, 3)).toMatchObject({ access: 'locked', reqs: [{ ok: false, current: 2 }] });
    expect(one({ 'lvl:5': true }, 2)).toMatchObject({ access: 'locked', reqs: [{ playerLevelOk: false }] });
    expect(one({ 'll:Егерь:3': true }, 2).access).toBe('unknown');
  });

  it('взятый квест доказывает лояльность и уровень', () => {
    expect(one({ 'a:q2': true }, 2)).toMatchObject({ access: 'ok', reqs: [{ current: 2, playerLevelOk: true }] });
    expect(one({ 'a:q2': true }, 3).access).toBe('unknown');
  });

  it('товар за квест: закрыт, пока не сдан; часть открывается при взятии', () => {
    expect(one({}, 1, 'q1')).toMatchObject({ access: 'locked', reqs: [{ kind: 'quest', ok: false, id: 'q1', name: 'Квест q1', active: false }] });
    expect(one({ 'a:q1': true }, 1, 'q1')).toMatchObject({ access: 'locked', reqs: [{ active: true, onStart: false }] });
    expect(one({ q1: true }, 1, 'q1').access).toBe('ok');
    expect(one({ 'a:qs': true }, 1, 'qs')).toMatchObject({ access: 'ok', reqs: [{ onStart: true }] });
    expect(one({}, 1, 'нет такого')).toMatchObject({ access: 'locked', reqs: [{ name: 'Квест' }] });
  });

  it('закрытый торговец (Егерь): первым делом — квест, который его открывает', () => {
    expect(one({}, 1, undefined, 'jag')).toMatchObject({ access: 'locked', reqs: [{ kind: 'quest', id: 'q1', opensTrader: true, ok: false }] });
    expect(one({ q1: true }, 1, undefined, 'jag').access).toBe('ok');
    expect(one({ 'a:j1': true }, 1, undefined, 'jag').access).toBe('ok');
    expect(one({ 'll:Егерь:1': true }, 1, undefined, 'jag').access).toBe('ok');
  });
});

describe('ассортимент', () => {
  const barter = (id: string, extra: Partial<Barter> = {}): Barter => ({ id, trader: 'mech', level: 1, give: [{ id: 'a', count: 2 }], get: { id: 'x', count: 3 }, ...extra });
  const items = [
    item('x', { offers: [{ trader: 'mech', price: 10, currency: 'USD', priceRUB: 1200, level: 2, buyLimit: 4 }, cash('jag', 5)] }),
    item('a', { avg24hPrice: 500 }), item('none'),
  ];

  it('деньги и бартер одним списком по ЛЛ, чужие торговцы не попадают', () => {
    const s = traderStock('mech', { items, barters: [barter('b1'), barter('b2', { trader: 'jag' })] }, player());
    expect(s).toHaveLength(2);
    expect(s[0]).toMatchObject({ kind: 'barter', itemId: 'x', count: 3, price: null, cost: 1000, buyLimit: null, access: 'ok' });
    expect(s[1]).toMatchObject({ kind: 'cash', price: { amount: 10, currency: 'USD' }, cost: 1200, buyLimit: 4, give: [], level: 2 });
    expect(new Set(s.map((x) => x.key)).size).toBe(2);
  });

  it('нет цены у отдаваемого или нужен жетон с уровнем — стоимость null, а не 0', () => {
    const cost = (give: Barter['give']) => traderStock('mech', { items, barters: [barter('b', { give })] }, player()).find((x) => x.kind === 'barter')!.cost;
    expect(cost([{ id: 'a', count: 1 }, { id: 'none', count: 1 }])).toBeNull();
    expect(cost([{ id: 'none', count: 1 }, { id: 'a', count: 1 }])).toBeNull();
    expect(cost([{ id: 'a', count: 1, minLevel: 20 }])).toBeNull();
    expect(cost([])).toBeNull();
  });

  it('товар за квест чужой фракции не показываем', () => {
    const d = { items: [], barters: [barter('b', { task: 'qb' })] };
    expect(traderStock('mech', d, player({}, 'USEC'))).toHaveLength(0);
    expect(traderStock('mech', d, player({}, 'BEAR'))).toHaveLength(1);
    expect(traderStock('mech', d, player())).toHaveLength(1);
  });
});

describe('цены', () => {
  it('покупка: дешевле из барахолки и доступных торговцев', () => {
    const x = item('x', { avg24hPrice: 1000, offers: [cash('mech', 700, 2), cash('mech', 100, 1, 'q1')] });
    expect(buyPrice(x)).toMatchObject({ price: 700, via: 'trader', traderId: 'mech' });
    expect(buyPrice(x, player())).toMatchObject({ price: 1000, via: 'flea' });
    expect(buyPrice(x, player({ q1: true }))?.price).toBe(100);
    // до 15 уровня барахолки нет
    expect(buyPrice(x, player({ 'lvl:10': true }))).toBeNull();
    expect(buyPrice(item('none'))).toBeNull();
    expect(buyPrice(undefined)).toBeNull();
    expect(buyPrice(item(ROUBLE))?.price).toBe(1);
  });

  it('комиссия: 10 % при цене, равной базовой, дальше растёт', () => {
    expect(fleaFee(10_000, 10_000)).toBe(1000);
    expect(fleaFee(10_000, 30_000)).toBeGreaterThan(3000);
    expect(fleaFee(0, 30_000)).toBe(0);
  });

  it('продажа: выгоднее на руки, а не по ценнику', () => {
    const sellFor = [{ priceRUB: 10_000, vendor: { name: 'Барахолка' } }, { priceRUB: 9500, vendor: { name: 'Терапевт' } }];
    expect(sellPrice(item('x', { basePrice: 10_000, lastLowPrice: 10_000, sellFor }))).toEqual({ price: 9500, net: 9500, via: 'trader', vendor: 'Терапевт' });
    expect(sellPrice(item('x', { basePrice: 10_000, lastLowPrice: 10_000, sellFor: sellFor.slice(0, 1) }))).toEqual({ price: 10_000, net: 9000, via: 'flea', vendor: 'Барахолка' });
    expect(sellPrice(item('x', { basePrice: 10_000, lastLowPrice: 90_000, avg24hPrice: 10_000, sellFor }))?.via).toBe('trader');
    expect(sellPrice(item('x'))).toBeNull();
  });
});

describe('крафты станции', () => {
  const bench: Station = { id: 'wb', name: 'Верстак', levels: [1, 2].map((level) => ({ id: 'w' + level, level, time: 0, items: [], stations: [], traders: [], skills: [] })) };
  const craft = (id: string, extra: Partial<Craft> = {}): Craft => ({
    id, station: 'wb', level: 1, duration: 7200, product: { id: 'x', count: 2 }, items: [{ id: 'a', count: 1.5 }], tools: [{ id: 'tool', count: 1 }], questItems: [], editions: [], ...extra,
  });
  const items = [
    item('x', { sellFor: [{ priceRUB: 1000, vendor: { name: 'Терапевт' } }] }), item('y', { sellFor: [{ priceRUB: 1, vendor: { name: 'Терапевт' } }] }),
    item('a', { avg24hPrice: 200 }), item('tool', { avg24hPrice: 5000 }), item('none'),
  ];
  const run = (crafts: Craft[], done: Marks = {}, faction = '') => stationCrafts(bench, { crafts, items }, player(done, faction));
  const only = (c: Craft, done: Marks = { 'h:w1': true }) => run([c], done)[0].crafts[0];

  it('себестоимость без инструментов, прибыль и прибыль в час', () => {
    expect(only(craft('c'))).toMatchObject({ status: 'available', cost: 300, toolsCost: 5000, revenue: 2000, profit: 1700, profitPerHour: 850 });
  });

  it('нет цены — null, а не 0', () => {
    expect(only(craft('c', { items: [{ id: 'a', count: 1 }, { id: 'none', count: 1 }] }))).toMatchObject({ cost: null, revenue: 2000, profit: null, profitPerHour: null });
    expect(only(craft('c', { product: { id: 'none', count: 1 } }))).toMatchObject({ cost: 300, revenue: null, profit: null });
    expect(only(craft('c', { tools: [{ id: 'none', count: 1 }] }))).toMatchObject({ toolsCost: null, profit: 1700 });
    expect(only(craft('c', { items: [], tools: [] }))).toMatchObject({ approx: 'bitcoin', cost: null, profit: null });
    expect(only(craft('c', { questItems: [{ id: 'q', name: 'Q', count: 1 }] })).profit).toBeNull();
  });

  it('статусы: станция главнее квеста, квест при взятии, издание — неизвестно', () => {
    expect(only(craft('c', { level: 2, task: 'q1' }))).toMatchObject({ status: 'station', reqs: [{ kind: 'station', ok: false, level: 2, built: 1 }, { kind: 'quest', ok: false }] });
    expect(only(craft('c', { task: 'q1' })).status).toBe('quest');
    expect(only(craft('c', { task: 'q1' }), { 'h:w1': true, q1: true }).status).toBe('available');
    expect(only(craft('c', { task: 'qs' }), { 'h:w1': true, 'a:qs': true }).status).toBe('available');
    expect(only(craft('c', { task: 'qs', product: { id: 'y', count: 1 } }), { 'h:w1': true, 'a:qs': true }).status).toBe('quest');
    expect(only(craft('c', { editions: ['edge_of_darkness'] })).status).toBe('unknown');
  });

  it('группы по уровням, выгодные и доступные выше; чужая фракция и чужая станция не попадают', () => {
    const list = [craft('l2', { level: 2 }), craft('cheap', { product: { id: 'y', count: 1 } }), craft('locked', { task: 'q1' }), craft('best'), craft('other', { station: 'zz' }), craft('bear', { task: 'qb' })];
    const g = run(list, { 'h:w1': true }, 'USEC');
    expect(g.map((x) => [x.level, x.built])).toEqual([[1, true], [2, false]]);
    expect(g[0].crafts.map((x) => x.craft.id)).toEqual(['best', 'cheap', 'locked']);
    expect(craftStations(list, [bench, { ...bench, id: 'empty' }]).map((s) => s.id)).toEqual(['wb']);
    expect(run([])).toEqual([]);
  });
});
