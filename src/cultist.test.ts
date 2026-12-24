import { describe, expect, it } from 'vitest';
import type { Item, Station, Task } from './api';
import {
  AMULET_ID, baseNeeded, basePriceOf, evaluateCircle, MAX_SLOTS, notAccepted, suggestSacrifice, wantItem, type CircleItem,
} from './cultist';
import { BASE_PRICE_FALLBACK, CIRCLE_RECIPES, NEVER_SIX_HOUR } from './cultistRecipes';

const item = (id: string, basePrice?: number, flea?: number, extra: Partial<Item> = {}): Item => ({
  id, name: id, shortName: id, types: ['barter'], width: 1, height: 1, sellFor: [], buyFor: [], basePrice,
  avg24hPrice: flea, fleaCount: flea ? 50 : undefined, ...extra,
});
const put = (...ids: string[]): CircleItem[] => ids.map((id) => ({ id, count: 1 }));
const evalBase = (base: number, amulet = false) => evaluateCircle(put('x'), { items: [item('x', base)], amulet, mode: 'pve' });

describe('круг: оценка', () => {
  it.each([[10_000, 2], [10_001, 3], [25_000, 3], [25_001, 4], [50_000, 4], [50_001, 5], [100_000, 5], [100_001, 8],
    [200_000, 8], [200_001, 12], [350_000, 12], [350_001, 14], [399_999, 14], [400_000, 14]])('%i → %i ч', (base, hours) => {
    expect(evalBase(base).hours).toBe(hours);
  });

  it('редкое с 350 001, шанс 6 ч — с 400 000', () => {
    expect(evalBase(350_000)).toMatchObject({ rare: false, sixHourChance: 0, toRare: { value: 1, base: 1 } });
    expect(evalBase(350_001)).toMatchObject({ rare: true, sixHourChance: 0, toRare: null, toSixHour: { value: 49_999, base: 49_999 } });
    expect(evalBase(400_000)).toMatchObject({ sixHourChance: 0.25, toSixHour: null });
  });

  it('амулет: +15 %, пороги на рубль', () => {
    expect(baseNeeded(400_000, true)).toBe(347_827);
    expect(baseNeeded(350_001, true)).toBe(304_349);
    expect(baseNeeded(400_000, false)).toBe(400_000);
    expect(evalBase(347_827, true)).toMatchObject({ value: 400_001, sixHourChance: 0.25 });
    expect(evalBase(347_826, true)).toMatchObject({ sixHourChance: 0, toSixHour: { value: 1, base: 1 } });
    expect(evalBase(304_349, true).rare).toBe(true);
    expect(evalBase(304_348, true).rare).toBe(false);
    // сколько сказали добавить — столько и хватает
    const e = evalBase(200_000, true);
    expect(evalBase(200_000 + e.toSixHour!.base, true).toSixHour).toBeNull();
  });

  it('пусто — времени нет; количество и повтор одной вещи складываются', () => {
    expect(evaluateCircle([], { items: [], amulet: true, mode: 'pve' })).toMatchObject({ base: 0, hours: null, slots: 0, recipe: null, problems: [] });
    const e = evaluateCircle([{ id: 'x', count: 2 }, { id: 'x', count: 1 }], { items: [item('x', 100)], amulet: false, mode: 'pve' });
    expect(e).toMatchObject({ base: 300, slots: 3 });
  });

  it('лишние слоты, стопка, не принимает, нет цены, примерная цена', () => {
    const items = [item('x', 10), item('pack', 10, 1, { stack: 60 }), item('gun', 1000, 1, { types: ['gun'] }), item('none')];
    const run = (p: CircleItem[]) => evaluateCircle(p, { items, amulet: false, mode: 'pve' });
    expect(run([{ id: 'x', count: 6 }]).problems).toEqual([{ kind: 'tooMany' }]);
    expect(run([{ id: 'pack', count: 61 }])).toMatchObject({ slots: 2, problems: [] });
    const e = run([...put('gun', 'none'), { id: AMULET_ID, count: 1 }]);
    expect(e.base).toBe(1000);
    expect(e.problems).toEqual([{ kind: 'notAccepted', ids: [AMULET_ID] }, { kind: 'noPrice', ids: ['none'] }, { kind: 'approximate', ids: ['gun'] }]);
  });

  it('старая копия кэша без новых полей не роняет', () => {
    const old = [{ id: 'x', name: 'x', shortName: 'x', types: [], width: 1, height: 1, sellFor: [], buyFor: [] } as Item];
    expect(evaluateCircle(put('x'), { items: old, amulet: false, mode: 'pve' }).problems).toEqual([{ kind: 'noPrice', ids: ['x'] }]);
    expect(suggestSacrifice({ items: old, amulet: false, mode: 'pve' })).toEqual([]);
  });

  it('нулевая цена pve берётся из запасной таблицы', () => {
    const [id, price] = Object.entries(BASE_PRICE_FALLBACK)[0];
    expect(basePriceOf(item(id))).toBe(price);
    expect(basePriceOf(item(id, 5))).toBe(5);
    expect(basePriceOf(undefined)).toBeNull();
  });
});

describe('круг: рецепты', () => {
  const asPut = (r: (typeof CIRCLE_RECIPES)[number]) => Object.entries(r.in).map(([id, count]) => ({ id, count }));
  const run = (p: CircleItem[], mode: 'pve' | 'regular' = 'pve') => evaluateCircle(p, { items: [], amulet: false, mode });

  it('каждый рецепт находит сам себя, лишняя вещь его ломает', () => {
    for (const r of CIRCLE_RECIPES.filter((x) => !x.modes)) {
      const e = run(asPut(r));
      expect(e.recipe?.recipe).toBe(r);
      expect(e.recipe?.seconds).toBe(r.sec);
      expect(e.problems.some((p) => p.kind === 'notAccepted')).toBe(false);
      expect(run([...asPut(r), { id: 'лишнее', count: 1 }]).recipe).toBeNull();
    }
  });

  it('количество должно совпасть', () => {
    const r = CIRCLE_RECIPES.find((x) => Object.values(x.in)[0] === 5 && !x.modes)!;
    const id = Object.keys(r.in)[0];
    expect(run([{ id, count: 5 }]).recipe?.recipe).toBe(r);
    expect(run([{ id, count: 4 }]).recipe?.recipe).not.toBe(r);
  });

  it('рецепт другого режима не считается', () => {
    const season = CIRCLE_RECIPES.find((x) => x.modes?.includes('pvp-season'))!;
    expect(run(asPut(season)).recipe).toBeNull();
    const pvp = CIRCLE_RECIPES.find((x) => x.modes?.includes('regular'))!;
    expect(run(asPut(pvp), 'pve').recipe?.recipe).not.toBe(pvp);
    expect(run(asPut(pvp), 'regular').recipe?.recipe).toBe(pvp);
  });
});

describe('круг: подбор', () => {
  const go = (items: Item[], o: Partial<Parameters<typeof suggestSacrifice>[0]> = {}) =>
    suggestSacrifice({ items, amulet: false, mode: 'pve', margin: 0, ...o });

  it('не больше 5 вещей, не меньше порога, и это действительно дешевле всех', () => {
    // Базовые цены кратны шагу перебора, поэтому ответ обязан совпасть с полным перебором
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let round = 0; round < 8; round++) {
      const items = Array.from({ length: 7 }, (_, i) => {
        const b = Math.round(300 + rnd() * 1500) * 100;
        return item('i' + i, b, Math.round(b * (0.4 + rnd())));
      });
      let best = Infinity;
      const walk = (from: number, n: number, base: number, cost: number) => {
        if (base >= 400_000) best = Math.min(best, cost);
        if (n < MAX_SLOTS) for (let i = from; i < items.length; i++) walk(i, n + 1, base + items[i].basePrice!, cost + items[i].avg24hPrice!);
      };
      walk(0, 0, 0, 0);
      const [plan] = go(items);
      if (best === Infinity) { expect(plan).toBeUndefined(); continue; }
      expect(plan.spend).toBe(best);
      expect(plan.base).toBeGreaterThanOrEqual(400_000);
      expect(plan.items.reduce((s, x) => s + x.count, 0)).toBeLessThanOrEqual(MAX_SLOTS);
    }
  });

  it('по умолчанию цель 400 000 с запасом 1 %, амулет снижает нужную сумму', () => {
    const items = [item('a', 1000, 1000), item('b', 101_000, 50_000), item('c', 90_000, 45_000)];
    const [p] = suggestSacrifice({ items, amulet: false, mode: 'pve' });
    expect(p.value).toBeGreaterThanOrEqual(404_000);
    const [q] = suggestSacrifice({ items, amulet: true, mode: 'pve' });
    expect(q.value).toBeGreaterThanOrEqual(404_000);
    expect(q.spend).toBeLessThan(p.spend);
    expect(suggestSacrifice({ items, amulet: false, mode: 'pve', target: 350_001 })[0].base).toBeGreaterThanOrEqual(353_502);
  });

  it('не хватает даже пяти — пусто', () => {
    expect(go([item('a', 79_999, 10)])).toEqual([]);
    expect(go([item('a', 80_000, 10)])[0]).toMatchObject({ base: 400_000, spend: 50 });
  });

  it('не предлагает оружие, броню, ключи, медицину, кейсы, непринимаемое, редкие лоты и вещи без цены', () => {
    const cheap = (id: string, x: Partial<Item>) => item(id, 400_000, 1, x);
    const items = [
      ...['gun', 'preset', 'armor', 'rig', 'keys', 'meds', 'container', 'ammo'].map((t) => cheap('t-' + t, { types: [t] })),
      cheap(AMULET_ID, {}), cheap('rare', { fleaCount: 2 }), item('noprice', 400_000), item('ok', 100_000, 70_000),
    ];
    const plans = go(items);
    expect(plans).toHaveLength(1);
    expect(plans[0].items.map((x) => x.id)).toEqual(['ok']);
  });

  it('набор, совпавший с рецептом, не предлагается', () => {
    const solo = CIRCLE_RECIPES.find((r) => !r.modes && Object.keys(r.in).length === 1 && Object.values(r.in)[0] === 1 && !notAccepted(Object.keys(r.in)[0]))!;
    const id = Object.keys(solo.in)[0];
    const plans = go([item(id, 400_000, 1), item('ok', 100_000, 70_000)]);
    expect(plans.map((p) => p.items[0].id)).toEqual(['ok']);
  });

  it('свои вещи бесплатны, но не больше, чем есть; покупать можно ту же', () => {
    const items = [item('mine', 100_000, 90_000), item('buy', 100_000, 50_000)];
    const [p] = go(items, { owned: { mine: 2 } });
    expect(p.spend).toBe(100_000);
    expect(p.items.find((x) => x.id === 'mine')).toMatchObject({ count: 2, owned: 2 });
    const [q] = go([items[0]], { owned: { mine: 1 } });
    expect(q).toMatchObject({ spend: 270_000, items: [{ count: 4, owned: 1 }] });
    expect(go([item('gift', 400_000)], { owned: { gift: 1 } })[0]).toMatchObject({ spend: 0, items: [{ price: null, owned: 1 }] });
  });

  it('exclude, разные варианты по возрастанию цены, лимит торговца', () => {
    const items = [item('a', 100_000, 10_000), item('b', 100_000, 20_000), item('c', 100_000, 30_000)];
    const plans = go(items);
    expect(plans.map((p) => p.items[0].id)).toEqual(['a', 'b', 'c']);
    expect(plans.map((p) => p.spend)).toEqual([40_000, 80_000, 120_000]);
    expect(go(items, { exclude: ['a'], limit: 1 }).map((p) => p.items[0].id)).toEqual(['b']);
    const limited = item('t', 100_000, undefined, { offers: [{ trader: 'p', price: 1, currency: 'RUB', priceRUB: 1, level: 1, buyLimit: 2 }] });
    expect(go([limited, items[0]])[0]).toMatchObject({ spend: 20_002 });
  });
});

describe('круг: «хочу вещь»', () => {
  const task = (id: string, items: string[], extra: Partial<Task> = {}): Task => ({
    id, name: 'Квест ' + id, minPlayerLevel: 1, kappaRequired: false, trader: 'Прапор', map: null, maps: [],
    objectives: [{ id: 'o-' + id, description: '', optional: false, give: { items, count: 2, fir: true } }],
    requires: [], reqs: [], loyalty: 1, traderReqs: [], ...extra,
  });
  const station: Station = {
    id: 's', name: 'Верстак',
    levels: [1, 2].map((level) => ({ id: 'l' + level, level, time: 0, items: [{ id: 'part' + level, count: 3, fir: false }], stations: [], traders: [], skills: [] })),
  };
  const go = (id: string, done: Record<string, boolean> = {}, tasks: Task[] = []) => wantItem(id, { tasks, stations: [station], done, mode: 'pve' });

  it('рецепты, которые дают вещь', () => {
    const r = CIRCLE_RECIPES.find((x) => !x.modes && x.kind === 'all')!;
    const out = Object.keys(r.outputs[0])[0];
    expect(go(out).recipes.map((x) => x.recipe)).toContain(r);
    expect(go('нет такой')).toEqual({ recipes: [], sixHour: { possible: false, never: false, reasons: [] }, random: 'unknown' });
  });

  it('6 часов: взятый квест — да, открытый, но не взятый — ещё нет, выполненный — нет', () => {
    const q = [task('q', ['x'])];
    expect(go('x', { 'a:q': true }, q).sixHour).toMatchObject({ possible: true, reasons: [{ kind: 'quest', id: 'q', count: 2, fir: true, active: true }] });
    expect(go('x', {}, q).sixHour).toMatchObject({ possible: false, reasons: [{ active: false }] });
    expect(go('x', { q: true }, q).sixHour.reasons).toEqual([]);
    expect(go('x', { 'a:q': true, 'o:o-q': true }, q).sixHour.reasons).toEqual([]);
  });

  it('6 часов: только следующий уровень модуля', () => {
    expect(go('part1').sixHour).toMatchObject({ possible: true, reasons: [{ kind: 'hideout', name: 'Верстак', level: 1, count: 3 }] });
    expect(go('part2').sixHour.possible).toBe(false);
    expect(go('part2', { 'h:l1': true }).sixHour.possible).toBe(true);
  });

  it('из списка «никогда» — не выпадет, даже если нужна', () => {
    const id = [...NEVER_SIX_HOUR][0];
    expect(go(id, { 'a:q': true }, [task('q', [id])]).sixHour).toMatchObject({ possible: false, never: true, reasons: [{ active: true }] });
  });
});
