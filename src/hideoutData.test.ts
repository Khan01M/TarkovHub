import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStore } from './dataCache';

// Загрузчики крафтов, бартеров, торговцев и новые поля предметов: разбор сырых наборов tarkov.dev
const many = (n: number, f: (i: number) => any) => Object.fromEntries(Array.from({ length: n }, (_, i) => { const x = f(i); return [x.id, x]; }));
const traders = many(4, (i) => ({
  id: 'tr' + i, name: `tr${i} Nickname`, normalizedName: 'trader-' + i, currency: i ? 'RUB' : 'USD', imageLink: 'img',
  levels: [{ level: 1, requiredPlayerLevel: 0, requiredReputation: 0, requiredCommerce: 0 }, { level: 2, requiredPlayerLevel: 12, requiredReputation: 0.6, requiredCommerce: 5 }],
}));
const rawItems = {
  ...many(1001, (i) => ({ id: 'i' + i, name: 'n', shortName: 's', types: [], width: 1, height: 1 })),
  gun: {
    id: 'gun', name: 'gun Name', shortName: 's', types: ['noFlea'], width: 1, height: 1, normalizedName: 'the-gun', basePrice: 500, stackMaxSize: 1, lastOfferCount: 7,
    buyFromTrader: [{ trader: 'tr0', price: 10, priceRUB: 1200, currency: 'USD', minTraderLevel: 2, taskUnlock: 'q1', buyLimit: 3 }],
  },
  pack: { id: 'pack', name: 'n', shortName: 's', types: [], width: 1, height: 1, basePrice: 0, stackMaxSize: 60, lastOfferCount: 9, avg24hPrice: 5 },
};
const sets: Record<string, any> = {
  traders, traders_ru: { 'tr0 Nickname': 'Миротворец' },
  items: { items: rawItems, fleaMarket: { enabled: true } }, items_ru: {},
  tasks: {
    tasks: {
      ...many(101, (i) => ({ id: 't' + i, name: 'n' })),
      q1: { id: 'q1', name: 'n', startRewards: { craftUnlock: [{ item: 'a' }] }, finishRewards: { offerUnlock: [{ item: 'gun' }, { item: 'a' }] } },
    },
    questItems: { qi: { id: 'qi', name: 'qi Name', iconLink: 'icon' } },
  },
  tasks_ru: { 'qi Name': 'Письмо' }, maps_ru: {},
  crafts: [
    {
      id: 'c1', station: 'st', level: 2, duration: 600, gameEditions: ['eod'], taskUnlock: 'q1', productItem: { item: 'gun', count: 2 },
      requiredItems: [{ item: 'filter', count: 0.66, attributes: {} }, { item: 'saw', count: 1, attributes: { tool: true } }],
      requiredQuestItems: [{ item: 'qi', count: 1, consumed: true }, { item: 'zz' }],
    },
    { id: 'c2', station: 'st', level: 1, duration: 1, productItem: { item: 'x', count: 1 } },
  ],
  barters: [{
    id: 'b1', trader: 'tr1', taskUnlock: null, minTraderLevel: 3, buyLimit: 10, offeredItem: { item: 'gun', count: 1 },
    requiredItems: [{ item: 'tag', count: 5, attributes: { minLevel: 20 } }, { item: 'x', count: 1, attributes: {} }],
  }],
};
let asked: string[] = [];

async function fresh() {
  vi.resetModules();
  const api = await import('./api');
  api.setDataStore(memoryStore());
  return api;
}
beforeEach(() => {
  asked = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const name = url.split('/').pop()!;
    asked.push(name);
    return name in sets ? { ok: true, json: async () => ({ data: sets[name] }) } : { ok: false, status: 404 };
  });
});

describe('загрузчики живого убежища', () => {
  it('торговцы: имя, валюта, требования уровней', async () => {
    const { traders: list } = await (await fresh()).loadTraders();
    expect(list).toHaveLength(4);
    expect(list[0]).toEqual({
      id: 'tr0', slug: 'trader-0', name: 'Миротворец', image: 'img', currency: 'USD', order: 0,
      levels: [{ level: 1, playerLevel: 1, reputation: 0, commerce: 0 }, { level: 2, playerLevel: 12, reputation: 0.6, commerce: 5 }],
    });
  });

  it('предметы: базовая цена, стопка, предложения торговцев; нулей и лишнего нет', async () => {
    const { items } = await (await fresh()).loadItems();
    const gun = items.find((i) => i.id === 'gun')!, pack = items.find((i) => i.id === 'pack')!;
    expect(gun).toMatchObject({ slug: 'the-gun', basePrice: 500, stack: undefined, fleaCount: undefined });
    expect(gun.offers).toEqual([{ trader: 'tr0', price: 10, currency: 'USD', priceRUB: 1200, level: 2, task: 'q1', buyLimit: 3 }]);
    expect(gun.buyFor).toEqual([{ priceRUB: 1200, vendor: { name: 'Миротворец' }, level: 2, task: 'q1' }]);
    expect(pack).toMatchObject({ stack: 60, fleaCount: 9, offers: undefined, basePrice: undefined });
  });

  it('крафты: инструменты отдельно, сюжетные предметы с названием, перевод крафтов не запрашиваем', async () => {
    const { crafts } = await (await fresh()).loadCrafts();
    expect(crafts[0]).toEqual({
      id: 'c1', station: 'st', level: 2, duration: 600, product: { id: 'gun', count: 2 }, items: [{ id: 'filter', count: 0.66 }], tools: [{ id: 'saw', count: 1 }],
      questItems: [{ id: 'qi', name: 'Письмо', icon: 'icon', count: 1, consumed: true }, { id: 'zz', name: 'Сюжетный предмет', icon: undefined, count: 1, consumed: undefined }],
      task: 'q1', editions: ['eod'],
    });
    expect(crafts[1]).toMatchObject({ items: [], tools: [], questItems: [], task: undefined, editions: [] });
    expect(asked).not.toContain('crafts_ru');
  });

  it('бартеры: жетон с уровнем, ЛЛ, лимит; пустой набор — ошибка, а не «бартеров нет»', async () => {
    const { barters } = await (await fresh()).loadBarters();
    expect(barters).toEqual([{
      id: 'b1', trader: 'tr1', level: 3, task: undefined, buyLimit: 10, get: { id: 'gun', count: 1 },
      give: [{ id: 'tag', count: 5, minLevel: 20 }, { id: 'x', count: 1, minLevel: undefined }],
    }]);
    expect(asked).not.toContain('barters_ru');
    const keep = sets.barters;
    sets.barters = [];
    try { await expect((await fresh()).loadBarters()).rejects.toThrow('пустой'); } finally { sets.barters = keep; }
  });

  it('квест знает, что открывает; при взятии — с пометкой', async () => {
    const { tasks } = await (await fresh()).loadTasks();
    expect(tasks.find((t) => t.id === 'q1')!.unlocks).toEqual([{ id: 'a', start: true }, { id: 'gun' }]);
    expect(tasks.find((t) => t.id === 't0')!.unlocks).toBeUndefined();
  });
});
