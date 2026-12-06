import { describe, it, expect } from 'vitest';
import { ROUTES, GROUPS, routeById } from './routes';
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

describe('plural — «N гайдов»', () => {
  const f = (n: number) => plural(n, ['гайд', 'гайда', 'гайдов']);
  it('склоняет по числу', () => {
    expect([1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 101, 111].map(f))
      .toEqual(['гайд', 'гайда', 'гайда', 'гайдов', 'гайдов', 'гайдов', 'гайдов', 'гайд', 'гайда', 'гайдов', 'гайд', 'гайдов']);
  });
});
