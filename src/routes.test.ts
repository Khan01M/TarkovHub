import { describe, it, expect } from 'vitest';
import { ALIASES, ROUTES, GROUPS, Route, menuId, moreGroups, moreRoutes, resolveHash, routeById, shortName, TOP_MAX, TAB_MAX } from './routes';
import { ICON_NAMES } from './icons';
import { plural } from './components/PageHeader';

describe('ROUTES — разделы сайта', () => {
  it('id разделов не повторяются', () => {
    expect(new Set(ROUTES.map((r) => r.id)).size).toBe(ROUTES.length);
  });

  it('у каждого раздела есть иконка, у всех кроме Главной — группа', () => {
    for (const r of ROUTES) {
      expect(ICON_NAMES).toContain(r.icon);
      if (r.id !== 'home') expect(GROUPS[r.group!]).toBeTruthy();
    }
  });

  it('неизвестный адрес ведёт на Главную', () => {
    expect(routeById('nope').id).toBe('home');
    expect(routeById('quests').label).toBe('Квесты');
  });
});

// Меню одобрено Dukin 24.12.2026: «Обзор» ушёл, «Убежище» поднялось, «Коллекционер» и «Терминал» — внутри родителей.
// Состав и порядок заданы здесь целиком: любая правка меню должна быть осознанной.
describe('меню — правило трёх кликов', () => {
  const ids = (list: Route[]) => list.map((r) => r.id);
  const top = ids(ROUTES.filter((r) => r.top));
  const tab = ids(ROUTES.filter((r) => r.tab));

  it('лимиты: 8 пунктов сверху и 5 вкладок', () => {
    expect([TOP_MAX, TAB_MAX]).toEqual([8, 5]);
    expect(top.length).toBeLessThanOrEqual(TOP_MAX);
    expect(tab.length).toBeLessThanOrEqual(TAB_MAX);
  });

  it('компьютер: Рейд · Квесты · Карты · Цены · Нужное · Оружие · Боссы · Убежище', () => {
    expect(top).toEqual(['raid', 'quests', 'maps', 'market', 'needs', 'weapons', 'bosses', 'hideout']);
    expect(ROUTES.filter((r) => r.top).map(shortName)).toEqual(['Рейд', 'Квесты', 'Карты', 'Цены', 'Нужное', 'Оружие', 'Боссы', 'Убежище']);
  });

  it('компьютер, «Ещё»: Торговцы · Сюжет · Гайды · Промокоды · Новости', () => {
    expect(ids(moreRoutes('top'))).toEqual(['traders', 'story', 'guides', 'promo', 'news']);
  });

  it('телефон, вкладки: Главная · Рейд · Квесты · Карты · Цены', () => {
    expect(tab).toEqual(['home', 'raid', 'quests', 'maps', 'market']);
  });

  it('телефон, «Ещё»: три группы, вместе — ровно всё, чего нет во вкладках', () => {
    expect(moreGroups().map((g) => [g.title, ids(g.items)])).toEqual([
      ['Справочник', ['weapons', 'bosses', 'traders']],
      ['Моё', ['needs', 'hideout', 'story']],
      ['Прочее', ['guides', 'promo', 'news']],
    ]);
    expect(moreGroups().flatMap((g) => ids(g.items)).sort()).toEqual(ids(moreRoutes('tab')).sort());
  });

  it('каждый раздел достижим: из меню, через «Ещё» или через родителя', () => {
    for (const v of ['top', 'tab'] as const) {
      const menu = new Set<string>(['home', ...ids(ROUTES.filter((r) => r[v])), ...ids(moreRoutes(v))]); // home на ПК — логотип
      for (const r of ROUTES) expect(menu.has(menuId(r.id)), `${v}: ${r.id}`).toBe(true);
    }
  });

  it('имя раздела = имя в меню; короткое имя только у «Оружия и патронов»', () => {
    expect((['market', 'needs', 'maps'] as const).map((id) => routeById(id).label)).toEqual(['Цены', 'Нужное', 'Карты']);
    expect(ROUTES.filter((r) => r.short).map((r) => [r.label, r.short])).toEqual([['Оружие и патроны', 'Оружие']]);
  });
});

describe('дочерние разделы (parent)', () => {
  const children = ROUTES.filter((r) => r.parent);

  it('«Коллекционер» — в «Нужном», «Терминал» — в «Сюжете»', () => {
    expect(Object.fromEntries(children.map((r) => [r.id, r.parent]))).toEqual({ collector: 'needs', terminal: 'story' });
  });

  it('в меню и в «Ещё» их нет, родитель существует и сам не дочерний', () => {
    for (const r of children) {
      expect(r.top || r.tab).toBeFalsy();
      expect([...moreRoutes('top'), ...moreRoutes('tab')]).not.toContain(r);
      expect(routeById(r.parent!).id).toBe(r.parent);
      expect(routeById(r.parent!).parent).toBeUndefined();
    }
  });

  it('подсвечен родитель, у обычного раздела — он сам', () => {
    expect(menuId('collector')).toBe('needs');
    expect(menuId('terminal')).toBe('story');
    expect(menuId('quests')).toBe('quests');
  });
});

describe('адреса', () => {
  // Все адреса, которые были на сайте до нового меню: ссылки у игроков, закладки, ярлыки приложения
  it.each([
    ['', 'home'], ['#', 'home'], ['#/', 'home'], ['#/home', 'home'],
    ['#/quests', 'quests'], ['#/raid', 'raid'], ['#/maps', 'maps'], ['#/market', 'market'], ['#/traders', 'traders'],
    ['#/weapons', 'weapons'], ['#/bosses', 'bosses'], ['#/hideout', 'hideout'], ['#/needs', 'needs'],
    ['#/collector', 'collector'], ['#/story', 'story'], ['#/terminal', 'terminal'], ['#/promo', 'promo'],
    ['#/guides', 'guides'], ['#/news', 'news'],
    ['#/bosses/killa', 'bosses'], ['#/guides/start', 'guides'], ['#/maps/live/ABC123', 'maps'], ['#/maps/woods', 'maps'], ['#/hideout/items', 'hideout'],
    ['#quests', 'quests'],
  ])('%s открывает %s, адрес не меняется', (hash, id) => {
    expect(resolveHash(hash)).toEqual({ id });
  });

  it('«Обзор» растворён в Главной: старый адрес открывает её и меняется на новый', () => {
    expect(resolveHash('#/overview')).toEqual({ id: 'home', redirect: '#/home' });
    expect(resolveHash('#overview')).toEqual({ id: 'home', redirect: '#/home' });
    expect(ROUTES.map((r) => r.id)).not.toContain('overview');
  });

  it('неизвестный адрес — Главная, хэш не трогаем (в нём может быть ответ входа)', () => {
    expect(resolveHash('#/nope')).toEqual({ id: 'home' });
    expect(resolveHash('#access_token=x&type=bearer')).toEqual({ id: 'home' });
    expect(resolveHash('#/constructor')).toEqual({ id: 'home' });
  });

  it('псевдоним открывает новый раздел и отдаёт новый адрес, хвост сохраняется', () => {
    const aliases = { overview: 'home', stash: 'needs' } as const;
    expect(resolveHash('#/overview', aliases)).toEqual({ id: 'home', redirect: '#/home' });
    expect(resolveHash('#overview', aliases)).toEqual({ id: 'home', redirect: '#/home' });
    expect(resolveHash('#/stash/a/b', aliases)).toEqual({ id: 'needs', redirect: '#/needs/a/b' });
    expect(resolveHash('#/overviews', aliases)).toEqual({ id: 'home' });
    expect(resolveHash('#/quests', aliases)).toEqual({ id: 'quests' });
  });

  it('псевдоним ведёт на живой раздел, а не на другой псевдоним', () => {
    for (const [from, to] of Object.entries(ALIASES)) {
      expect(routeById(to).id, from).toBe(to);
      expect(Object.keys(ALIASES)).not.toContain(to);
    }
  });
});

describe('plural — «N гайдов»', () => {
  const f = (n: number) => plural(n, ['гайд', 'гайда', 'гайдов']);
  it('склоняет по числу', () => {
    expect([1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 101, 111].map(f))
      .toEqual(['гайд', 'гайда', 'гайда', 'гайдов', 'гайдов', 'гайдов', 'гайдов', 'гайд', 'гайда', 'гайдов', 'гайд', 'гайдов']);
  });
});
