import { describe, it, expect } from 'vitest';
import { ROUTES, GROUPS, routeById, moreRoutes, shortName, TOP_MAX, TAB_MAX } from './routes';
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

describe('меню — правило трёх кликов', () => {
  const top = ROUTES.filter((r) => r.top).map((r) => r.id);
  const tab = ROUTES.filter((r) => r.tab).map((r) => r.id);

  it('верхнее меню и вкладки не длиннее лимита', () => {
    expect(top.length).toBeLessThanOrEqual(TOP_MAX);
    expect(tab.length).toBeLessThanOrEqual(TAB_MAX);
  });

  it('порядок меню: Обзор · Рейд · Квесты · Карты · Цены · Нужное · Боссы · Оружие', () => {
    expect(top).toEqual(['overview', 'raid', 'quests', 'maps', 'market', 'needs', 'bosses', 'weapons']);
    expect(tab).toEqual(['overview', 'raid', 'quests', 'maps', 'market']);
  });

  it('Сюжет — в «Ещё» и карточкой на Главной, «Оружие и патроны» — в верхнем меню', () => {
    expect(moreRoutes('top').map((r) => r.id)).toContain('story');
    expect(routeById('story').card).toBeTruthy();
    expect(top).toContain('weapons');
  });

  it('Главная не в меню: на ПК — логотип, на телефоне — первая в «Ещё»', () => {
    expect(top).not.toContain('home');
    expect(tab).not.toContain('home');
    expect(moreRoutes('top').map((r) => r.id)).not.toContain('home');
    expect(moreRoutes('tab')[0].id).toBe('home');
  });

  it('каждый раздел достижим за один клик или через «Ещё»', () => {
    for (const r of ROUTES) {
      if (r.id === 'home') continue; // логотип
      expect(r.top || moreRoutes('top').includes(r)).toBe(true);
      expect(r.tab || moreRoutes('tab').includes(r)).toBe(true);
    }
  });

  it('один раздел — одно имя: «Цены», «Нужное», «Оружие и патроны»', () => {
    expect(routeById('market').label).toBe('Цены');
    expect(shortName(routeById('market'))).toBe('Цены');
    expect(shortName(routeById('needs'))).toBe('Нужное');
    expect(routeById('weapons').label).toBe('Оружие и патроны');
    expect(shortName(routeById('weapons'))).toBe('Оружие');
  });
});

describe('plural — «N гайдов»', () => {
  const f = (n: number) => plural(n, ['гайд', 'гайда', 'гайдов']);
  it('склоняет по числу', () => {
    expect([1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 101, 111].map(f))
      .toEqual(['гайд', 'гайда', 'гайда', 'гайдов', 'гайдов', 'гайдов', 'гайдов', 'гайд', 'гайда', 'гайдов', 'гайд', 'гайдов']);
  });
});
