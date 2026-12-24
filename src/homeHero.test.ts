import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { homeVisitor, newsLine } from './homeHero';
import type { NewsEvent, NewsFile } from './news';

describe('homeVisitor', () => {
  const v = (done: Record<string, boolean>, userId?: string, ready = true) => homeVisitor({ ready, userId, done });

  it('отметки ещё не загружены — ничего не решаем', () => {
    expect(v({}, undefined, false)).toBe('wait');
    expect(v({ q1: true }, 'u1', false)).toBe('wait');
  });

  it('новичок: ни отметок, ни входа; уровень и снятые отметки не в счёт', () => {
    expect(v({})).toBe('novice');
    expect(v({ 'lvl:12': true })).toBe('novice');
    expect(v({ q1: false })).toBe('novice');
  });

  it('вошёл или отмечал другое, но квестов нет — «квесты не отмечены»', () => {
    expect(v({}, 'u1')).toBe('empty');
    expect(v({ 'h:gen:1': true })).toBe('empty');
    expect(v({ 'lvl:5': true }, 'u1')).toBe('empty');
  });

  it('есть выполненный, взятый или проваленный квест — игрок', () => {
    expect(v({ q1: true })).toBe('player');
    expect(v({ 'a:q1': true })).toBe('player');
    expect(v({ 'f:q1': true }, 'u1')).toBe('player');
  });
});

describe('newsLine', () => {
  const H = 3600_000, D = 24 * H;
  const now = Date.UTC(2026, 11, 24, 12);
  const ev = (title: string, start: number, end: number | null) => ({ title, start, end, kind: 'event', summary: '' }) as unknown as NewsEvent;
  const file = (p: Partial<NewsFile>): NewsFile => ({ updated: '2026-12-24', events: [], patches: [], upcoming: [], ...p });
  const patch = { version: '1.0', date: now - 5 * D, title: 'Зимний патч', summary: '' };

  it('идущий ивент важнее всего остального', () => {
    const n = file({ events: [ev('Будет', now + D, now + 2 * D), ev('Идёт', now - D, now + 5 * H)], patches: [patch] });
    expect(newsLine(n, now)).toMatchObject({ tag: 'Идёт сейчас', title: 'Идёт' });
    expect(newsLine(n, now)!.when).toMatch(/^ещё /);
  });

  it('дальше — ближайший ивент, анонс, последний патч', () => {
    const soon = [ev('Будет', now + D, now + 2 * D)];
    const upcoming = [{ title: 'Вайп', date: null, note: '' }];
    const patches = [{ ...patch, version: '0.9', title: 'Старый', date: now - 50 * D }, patch];
    expect(newsLine(file({ events: soon, upcoming, patches }), now)).toMatchObject({ tag: 'Скоро', title: 'Будет' });
    expect(newsLine(file({ upcoming, patches }), now)).toMatchObject({ tag: 'Анонс', title: 'Вайп', when: 'дата не объявлена' });
    expect(newsLine(file({ patches }), now)).toMatchObject({ tag: 'Патч', title: 'Зимний патч' });
  });

  it('новостей нет — строки нет', () => {
    expect(newsLine(null, now)).toBeNull();
    expect(newsLine(file({}), now)).toBeNull();
  });
});

describe('manifest.webmanifest', () => {
  const m = JSON.parse(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));
  it('ярлыки: Квесты, Цены, Сейчас — относительные адреса и иконка', () => {
    expect(m.shortcuts.map((s: { url: string }) => s.url)).toEqual(['./#/quests', './#/market', './#/home']);
    for (const s of m.shortcuts) {
      expect(s.name && s.short_name).toBeTruthy();
      expect(s.icons[0].src).toBe('./icons/icon-192.png');
    }
  });
});
