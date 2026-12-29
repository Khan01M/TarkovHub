import { describe, it, expect } from 'vitest';
import { searchAll, score, tokens, flatHits, LIMITS } from './search';
import { ROUTES } from './routes';

const src = {
  routes: ROUTES,
  items: [
    { id: 'i1', name: 'Солевой раствор', shortName: 'Соль' },
    { id: 'i2', name: 'Пачка соли', shortName: 'NaCl' },
    { id: 'i3', name: 'Графическая видеокарта', shortName: 'GPU' },
    { id: 'i4', name: 'Ёмкость с топливом', shortName: 'Топливо' },
  ],
  quests: [{ id: 'q1', name: 'Дебют', trader: 'Прапор' }, { id: 'q2', name: 'Проверка на вшивость', trader: 'Прапор' }],
  maps: [{ id: 'm1', name: 'Таможня', normalizedName: 'customs' }, { id: 'm2', name: 'Развязка', normalizedName: 'interchange' }],
  traders: [{ id: 't1', name: 'Прапор', slug: 'prapor' }],
  bosses: [{ name: 'Решала', normalizedName: 'reshala' }, { name: 'Решала', normalizedName: 'reshala' }, { name: 'Килла', normalizedName: 'killa' }],
  guides: [{ id: 'start', title: 'Первые рейды: как не терять всё', tag: 'Новичкам', summary: 'Что брать в рейд' }],
};

describe('score — насколько текст подходит', () => {
  it('начало текста лучше начала слова, начало слова лучше середины', () => {
    const w = tokens('соль');
    expect(score('Соль', w)).toBe(0);
    expect(score('Пачка соли', w)).toBe(1);
    expect(score('Фасоль', w)).toBe(2);
    expect(score('Сахар', w)).toBeNull();
  });
  it('окончание слова не мешает: «соль» находит «соли», «таможня» — «таможне»', () => {
    expect(tokens('соль')).toEqual(['сол']);
    expect(tokens('таможня дебют')).toEqual(['таможн', 'дебют']);
    expect(tokens('ак')).toEqual(['ак']);
  });
  it('все слова запроса должны встретиться; ё = е, регистр не важен', () => {
    expect(score('Проверка на вшивость', tokens('вшив провер'))).toBe(1);
    expect(score('Проверка на вшивость', tokens('вшив дебют'))).toBeNull();
    expect(score('Ёмкость с топливом', tokens('емкость'))).toBe(0);
  });
  it('спецсимволы в запросе не ломают поиск', () => {
    expect(score('M4A1 (5.56)', tokens('(5'))).toBe(1);
    expect(score('a+b', ['+b'])).toBe(2);
  });
});

describe('searchAll — поиск по сайту', () => {
  it('пустой запрос — ничего', () => {
    expect(searchAll('   ', src)).toEqual([]);
  });

  it('один символ — только разделы', () => {
    const g = searchAll('р', src);
    expect(g.map((x) => x.kind)).toEqual(['route']);
  });

  it('находит предметы и сортирует по точности', () => {
    const items = searchAll('соль', src).find((g) => g.kind === 'item')!;
    expect(items.hits.map((h) => h.id)).toEqual(['i1', 'i2']);
    expect(items.hits[0].href).toBeUndefined(); // предмет открывается окном, не адресом
  });

  it('квесты, карты, боссы и гайды ведут по адресам', () => {
    expect(flatHits(searchAll('дебют', src)).find((h) => h.kind === 'quest')).toMatchObject({ id: 'q1', sub: 'Прапор', href: '#/quests' });
    expect(flatHits(searchAll('таможня', src)).find((h) => h.kind === 'map')).toMatchObject({ id: 'm1', href: '#/maps' });
    expect(flatHits(searchAll('customs', src)).find((h) => h.kind === 'map')?.id).toBe('m1');
    expect(flatHits(searchAll('первые рейды', src)).find((h) => h.kind === 'guide')?.href).toBe('#/guides/start');
  });

  it('босс без повторов', () => {
    const b = searchAll('решала', src).find((g) => g.kind === 'boss')!;
    expect(b.hits).toHaveLength(1);
    expect(b.hits[0].href).toBe('#/bosses/reshala');
  });

  it('разделы ищутся по названию и подсказке', () => {
    expect(flatHits(searchAll('цены', src)).find((h) => h.kind === 'route')?.id).toBe('market');
    expect(flatHits(searchAll('нужное', src)).find((h) => h.kind === 'route')?.id).toBe('needs');
  });

  it('данные ещё не загружены — ищем по тому, что есть', () => {
    const g = searchAll('соль', { routes: ROUTES });
    expect(g.find((x) => x.kind === 'item')).toBeUndefined();
  });

  it('не больше лимита в группе', () => {
    const many = Array.from({ length: 30 }, (_, k) => ({ id: 'x' + k, name: 'Патрон ' + k, shortName: 'П' + k }));
    const g = searchAll('патрон', { routes: [], items: many });
    expect(g[0].hits).toHaveLength(LIMITS.item);
  });
});

describe('searchAll — обычные слова игрока', () => {
  const first = (q: string) => flatHits(searchAll(q, src))[0];

  it.each([
    ['таймер', 'timers', '#/home'],
    ['обновление торговца', 'timers', '#/home'],
    ['торговцы', 'traders', '#/traders'],
    ['торговец', 'traders', '#/traders'],
    ['таймеры торговцев', 'timers', '#/home'],
    ['нужные предметы', 'needs', '#/needs'],
    ['друзья', 'raid', '#/raid'],
    ['настройки', 'theme', undefined],
    ['тема', 'theme', undefined],
    ['крафт', 'hideout', '#/hideout'],
    ['кочевники', 'goons', '#/bosses/knight'],
    ['гуны', 'goons', '#/bosses/knight'],
    ['гунны', 'goons', '#/bosses/knight'],
    ['goons', 'goons', '#/bosses/knight'],
    ['рыцарь', 'goons', '#/bosses/knight'],
    ['найт', 'goons', '#/bosses/knight'],
    ['биг пайп', 'goons', '#/bosses/knight'],
    ['верстак', 'hideout', '#/hideout'],
    ['лояльность', 'traders', '#/traders'],
    ['прапор', 'trader-t1', '#/traders/prapor'],
    ['что продать', 'market', '#/market'],
    ['выходы на Таможне', 'exits-m1', '#/maps'],
    ['пробивает 5 класс', 'pen5', '#/weapons'],
    ['5 класс', 'pen5', '#/weapons'],
    ['сервер', 'servers', '#/home'],
    ['логи', 'logs', '#/quests'],
    ['импорт', 'logs', '#/quests'],
  ])('«%s» первым ведёт в %s', (q, id, href) => {
    expect(first(q)).toMatchObject({ id });
    expect(first(q).href).toBe(href);
  });

  it('«обзор» — раздел растворён, ведёт на Главную', () => {
    expect(first('обзор')).toMatchObject({ kind: 'route', id: 'home', href: '#/home' });
    expect(first('куда идти')).toMatchObject({ kind: 'route', id: 'home' });
  });

  it('«уровень» находит и квесты, и убежище', () => {
    const ids = flatHits(searchAll('уровень', src)).map((h) => h.id);
    expect(ids).toEqual(expect.arrayContaining(['quests', 'hideout']));
  });

  it('действие выше предметов с тем же словом', () => {
    const items = [{ id: 'x', name: 'Модуль памяти сервера', shortName: 'Сервер' }];
    expect(flatHits(searchAll('сервер', { routes: ROUTES, items })).map((h) => h.id)).toEqual(['servers', 'x']);
  });

  it('название карты и «патрон» не поднимают действия', () => {
    expect(searchAll('таможня', src).map((g) => g.kind)).not.toContain('action');
    expect(searchAll('патрон', src).map((g) => g.kind)).not.toContain('action');
  });

  it('середина слова не вызывает действие', () => {
    expect(searchAll('порт', src).map((g) => g.kind)).not.toContain('action');
  });
});
