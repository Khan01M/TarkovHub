import { describe, it, expect, vi, afterEach } from 'vitest';
import { toneOf, parseStatus, serviceName, fetchServerStatus } from './serverStatus';

describe('toneOf', () => {
  it('известные значения', () => {
    expect(toneOf('OK', 0)).toBe('ok');
    expect(toneOf('Updating', 1)).toBe('maint');
    expect(toneOf('Unstable')).toBe('warn');
    expect(toneOf('Issues')).toBe('bad');
  });
  it('по числу, если нет кода', () => { expect(toneOf(undefined, 0)).toBe('ok'); expect(toneOf(undefined, 2)).toBe('bad'); });
  it('неизвестное — нейтрально', () => {
    expect(toneOf('Weird', 0)).toBe('unknown');
    expect(toneOf(undefined, 42)).toBe('unknown');
    expect(toneOf()).toBe('unknown');
  });
});

describe('parseStatus', () => {
  const json = { data: {
    generalStatus: { name: 'Global', message: '', status: 0, statusCode: 'OK' },
    currentStatuses: [
      { name: 'Trading', status: 0, statusCode: 'OK' },
      { name: 'Matchmaking', status: 2, statusCode: 'Issues' },
      { name: 'Something new', status: 9, statusCode: 'X' },
      { name: 'Global', status: 0, statusCode: 'OK' },
    ],
  } };
  it('общий статус и русские названия, Global отброшен', () => {
    const r = parseStatus(json)!;
    expect(r.general).toEqual({ tone: 'ok', label: 'Всё работает', message: '' });
    expect(r.services.map((s) => s.name)).toEqual(['Торговля', 'Подбор рейда', 'Something new']);
    expect(r.services.map((s) => s.tone)).toEqual(['ok', 'bad', 'unknown']);
  });
  it('мусор — null', () => { expect(parseStatus(null)).toBeNull(); expect(parseStatus({ data: {} })).toBeNull(); });
  it('неизвестное имя остаётся как есть', () => expect(serviceName('Foo')).toBe('Foo'));
});

// Без сети service worker отдаёт сохранённую копию /status с заголовком X-TH-Cache: 1 (public/sw.js).
// Старый статус нельзя показывать как текущий: fetchServerStatus бросает ошибку, компонент пишет «нет данных».
describe('fetchServerStatus: копия из кэша service worker', () => {
  const g = globalThis as any;
  const realFetch = g.fetch;
  afterEach(() => { g.fetch = realFetch; });
  const body = { data: { generalStatus: { status: 0, statusCode: 'OK' }, currentStatuses: [{ name: 'Website', status: 0 }] } };
  const reply = (headers: Record<string, string>) => vi.fn(async () => ({ ok: true, status: 200, headers: new Headers(headers), json: async () => body }));

  it('свежий ответ разбирается', async () => {
    g.fetch = reply({});
    expect((await fetchServerStatus())?.general.tone).toBe('ok');
  });
  it('ответ с X-TH-Cache: 1 — ошибка, а не прежнее «Всё работает»', async () => {
    g.fetch = reply({ 'X-TH-Cache': '1' });
    await expect(fetchServerStatus()).rejects.toThrow();
  });
});

describe('since', () => {
  it('берёт свежее нерешённое сообщение при сбое', async () => {
    const { parseStatus, sinceText } = await import('./serverStatus');
    const r = parseStatus({ data: { generalStatus: { status: 1, statusCode: 'Updating', message: '' }, currentStatuses: [],
      messages: [{ time: '2026-12-13T20:08:13+03:00' }, { time: '2026-12-09T10:37:16+03:00', solveTime: '2026-12-09T13:29:43+03:00' }, { time: '2026-12-14T09:00:00+03:00', solveTime: 'x' }] } })!;
    expect(r.general.since).toBe('2026-12-13T20:08:13+03:00');
    expect(sinceText(r.general.since!, Date.parse('2026-12-14T15:08:13+03:00'))).toMatch(/\(19 ч\)$/);
  });
  it('нет since, когда всё работает', async () => {
    const { parseStatus } = await import('./serverStatus');
    expect(parseStatus({ data: { generalStatus: { status: 0, statusCode: 'OK' }, currentStatuses: [], messages: [{ time: '2026-12-13T20:08:13+03:00' }] } })!.general.since).toBeUndefined();
  });
});
