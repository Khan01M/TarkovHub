import { describe, it, expect } from 'vitest';
import bundled from '../public/news.json';
import {
  cleanNews, countdown, eventProgress, eventStatus, fmtDate, hasNews, relDay, safeUrl, sortEvents, sortPatches, sortUpcoming,
  OPEN_END_MAX, type NewsEvent,
} from './news';

const NOW = Date.parse('2026-12-10T12:00:00Z');
const H = 3_600_000, D = 24 * H;
const iso = (t: number) => new Date(t).toISOString();
const ev = (id: string, start: number, end: number | null, extra: Partial<NewsEvent> = {}): NewsEvent =>
  ({ id, title: id, kind: 'event', start, end, summary: '', modes: [], ...extra });

describe('cleanNews — разбор news.json', () => {
  it('берёт годные записи и отбрасывает кривые', () => {
    const n = cleanNews({
      updated: '2026-12-10T00:00:00Z',
      events: [
        { id: 'a', title: 'Новогодний ивент', kind: 'event', start: '2026-12-20T10:00:00Z', end: '2027-01-05T10:00:00Z', summary: 'Ёлки', modes: ['pvp', 'pve', 'pve', 'xxx'], source: 'https://example.org/a' },
        { id: 'b', title: 'Без вида', kind: 'party', start: '2026-12-20' },
        { id: 'c', title: 'Кривая дата', kind: 'event', start: 'завтра' },
        { id: 'd', title: 'Конец раньше начала', kind: 'sale', start: '2026-12-20', end: '2026-12-01' },
        { title: 'Без id, конец не объявлен', kind: 'wipe', start: '2026-12-25', end: null },
        { id: 'a', title: 'Повтор id', kind: 'event', start: '2026-12-20' },
        null, 5, 'строка',
      ],
      patches: [{ version: '0.16.9', date: '2026-12-01', title: 'Патч' }, { version: '', date: '2026-12-01' }, { version: '1', date: 'x' }],
      upcoming: [{ title: 'Вайп', date: null, note: 'слух' }, { title: 'Кривая дата', date: 'скоро' }, { date: '2026-12-31' }],
    })!;
    expect(n.events.map((e) => e.title)).toEqual(['Новогодний ивент', 'Без id, конец не объявлен']);
    expect(n.events[0].modes).toEqual(['pvp', 'pve']);
    expect(n.events[0].source).toBe('https://example.org/a');
    expect(n.events[1].end).toBeNull();
    expect(n.events[1].id).toBeTruthy();
    expect(n.patches.map((p) => p.version)).toEqual(['0.16.9']);
    expect(n.upcoming.map((u) => u.title)).toEqual(['Вайп']);
  });

  it('мусор вместо файла — null', () => {
    for (const d of [null, 1, 'x', [], {}, { events: 'нет' }]) expect(cleanNews(d)).toBeNull();
  });

  it('draft переносится только как true', () => {
    const n = cleanNews({ events: [
      { id: 'x', title: 'x', kind: 'event', start: iso(NOW), draft: true },
      { id: 'y', title: 'y', kind: 'event', start: iso(NOW), draft: 'да' },
    ] })!;
    expect(n.events.find((e) => e.id === 'x')?.draft).toBe(true);
    expect(n.events.find((e) => e.id === 'y')?.draft).toBeUndefined();
  });

  it('неподтверждённый анонс — без точной даты', () => {
    const n = cleanNews({ upcoming: [{ title: 'Сезон', date: '2026-12-21', note: 'слух', unverified: true }, { title: 'Патч', date: '2026-12-21' }] })!;
    expect(n.upcoming[0]).toMatchObject({ title: 'Сезон', date: null, unverified: true });
    expect(n.upcoming[1].date).not.toBeNull();
    expect(n.upcoming[1].unverified).toBeUndefined();
  });

  it('только день без часа — полночь по местному времени, конец — до конца дня, allDay', () => {
    const n = cleanNews({ events: [
      { id: 'd', title: 'd', kind: 'twitch', start: '2026-12-11', end: '2026-12-18' },
      { id: 't', title: 't', kind: 'event', start: '2026-12-11T10:00:00Z', end: '2026-12-12T10:00:00Z' },
    ] })!;
    expect(n.events[0].start).toBe(new Date(2026, 11, 11).getTime());
    expect(n.events[0].end).toBe(new Date(2026, 11, 19).getTime() - 1);
    expect(n.events[0].allDay).toBe(true);
    expect(n.events[1].allDay).toBeUndefined();
    // однодневный ивент «2026-12-11 — 2026-12-11» годен: конец в конце того же дня
    expect(cleanNews({ events: [{ id: 'x', title: 'x', kind: 'event', start: '2026-12-11', end: '2026-12-11' }] })!.events).toHaveLength(1);
  });

  it('ссылки — только https', () => {
    expect(safeUrl('https://example.org/x')).toBe('https://example.org/x');
    for (const u of ['javascript:alert(1)', 'http://example.org', 'data:text/html,1', '//example.org', 'не ссылка', 5]) expect(safeUrl(u)).toBeUndefined();
  });

  it('public/news.json разбирается без потерь', () => {
    const n = cleanNews(bundled)!;
    expect(n).not.toBeNull();
    const raw = bundled as any;
    expect(n.events.length).toBe(raw.events.length);
    expect(n.patches.length).toBe(raw.patches.length);
    expect(n.upcoming.length).toBe(raw.upcoming.length);
  });
});

describe('статус ивента', () => {
  it('идёт / скоро / прошёл', () => {
    expect(eventStatus(ev('a', NOW - D, NOW + 2 * D), NOW)).toEqual({ state: 'live', ms: 2 * D });
    expect(eventStatus(ev('b', NOW + 5 * D, NOW + 9 * D), NOW)).toEqual({ state: 'soon', ms: 5 * D });
    expect(eventStatus(ev('c', NOW - 9 * D, NOW - 3 * D), NOW)).toEqual({ state: 'past', ms: 3 * D });
  });
  it('граница: в момент конца — уже прошёл, в момент начала — уже идёт', () => {
    expect(eventStatus(ev('a', NOW - D, NOW), NOW).state).toBe('past');
    expect(eventStatus(ev('b', NOW, NOW + D), NOW).state).toBe('live');
  });
  it('конец не объявлен — идёт без отсчёта, но не дольше OPEN_END_MAX', () => {
    expect(eventStatus(ev('a', NOW - D, null), NOW)).toEqual({ state: 'live', ms: Infinity });
    expect(eventStatus(ev('b', NOW - OPEN_END_MAX - D, null), NOW).state).toBe('past');
  });
  it('доля прошедшего времени', () => {
    expect(eventProgress(ev('a', NOW - D, NOW + 3 * D), NOW)).toBeCloseTo(0.25);
    expect(eventProgress(ev('b', NOW - D, null), NOW)).toBeNull();
    expect(eventProgress(ev('c', NOW + D, NOW + 2 * D), NOW)).toBeNull();
  });
});

describe('сортировка', () => {
  it('идёт → скоро → прошло, старше 14 дней — скрыто', () => {
    const list = [
      ev('past-old', NOW - 40 * D, NOW - 20 * D),
      ev('past-recent', NOW - 10 * D, NOW - 2 * D),
      ev('past-older', NOW - 12 * D, NOW - 5 * D),
      ev('soon-far', NOW + 9 * D, NOW + 12 * D),
      ev('soon-near', NOW + D, NOW + 3 * D),
      ev('live-open', NOW - D, null),
      ev('live-ends-soon', NOW - D, NOW + H),
      ev('live-ends-later', NOW - D, NOW + 4 * D),
    ];
    expect(sortEvents(list, NOW).map((e) => e.id)).toEqual([
      'live-ends-soon', 'live-ends-later', 'live-open', 'soon-near', 'soon-far', 'past-recent', 'past-older',
    ]);
  });
  it('патчи — свежие сверху, анонсы — по дате, без даты в конце, старые скрыты', () => {
    expect(sortPatches([{ version: '1', date: 1, title: '', summary: '' }, { version: '2', date: 2, title: '', summary: '' }]).map((p) => p.version)).toEqual(['2', '1']);
    expect(sortUpcoming([
      { title: 'без даты', date: null, note: '' },
      { title: 'поздно', date: NOW + 9 * D, note: '' },
      { title: 'рано', date: NOW + D, note: '' },
      { title: 'давно', date: NOW - 30 * D, note: '' },
    ], NOW).map((u) => u.title)).toEqual(['рано', 'поздно', 'без даты']);
  });
  it('hasNews: только прошедшие ивенты и ни одного патча — показывать нечего', () => {
    const empty = { updated: '', events: [ev('p', NOW - 5 * D, NOW - D)], patches: [], upcoming: [] };
    expect(hasNews(empty, NOW)).toBe(false);
    expect(hasNews({ ...empty, events: [ev('s', NOW + D, null)] }, NOW)).toBe(true);
    expect(hasNews(null, NOW)).toBe(false);
  });
});

describe('тексты', () => {
  it('отсчёт', () => {
    expect(countdown(3 * D + 4 * H + 30 * 60_000)).toBe('3 д 4 ч');
    expect(countdown(2 * D + 10 * 60_000)).toBe('2 д');
    expect(countdown(5 * H + 12 * 60_000)).toBe('5 ч 12 мин');
    expect(countdown(5 * H)).toBe('5 ч');
    expect(countdown(12 * 60_000 + 59_000)).toBe('12 мин');
    expect(countdown(30_000)).toBe('меньше минуты');
  });
  it('дни относительно сегодня (по календарю, не по 24 ч)', () => {
    const today = new Date(2026, 11, 10, 23, 0).getTime();
    expect(relDay(new Date(2026, 11, 11, 1, 0).getTime(), today)).toBe('завтра');
    expect(relDay(new Date(2026, 11, 10, 1, 0).getTime(), today)).toBe('сегодня');
    expect(relDay(new Date(2026, 11, 15, 9, 0).getTime(), today)).toBe('через 5 дн.');
    expect(relDay(new Date(2026, 11, 9, 9, 0).getTime(), today)).toBe('вчера');
    expect(relDay(new Date(2026, 11, 3, 9, 0).getTime(), today)).toBe('7 дн. назад');
    expect(relDay(new Date(2027, 0, 2, 9, 0).getTime(), today)).toBe('через 23 дн.');
  });
  it('даты', () => {
    const now = new Date(2026, 11, 10).getTime();
    expect(fmtDate(new Date(2026, 11, 24, 18, 5).getTime(), now)).toBe('24 дек');
    expect(fmtDate(new Date(2026, 11, 24, 18, 5).getTime(), now, true)).toBe('24 дек, 18:05');
    expect(fmtDate(new Date(2027, 0, 3).getTime(), now)).toBe('3 янв 2027');
  });
});
