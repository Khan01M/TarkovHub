import { describe, expect, it, vi } from 'vitest';

// progress.ts тянет за собой клиент Supabase — здесь он не нужен: проверяем чистые функции без сети
vi.mock('./auth', () => ({ getClient: async () => null, useAuth: () => ({ status: 'signedOut' }) }));

import { createCache, diffMarks, undoChanges } from './progress';
import { withSideMarks } from './questAvail';

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('createCache — кэш запроса команды', () => {
  const setup = (ttl = 45_000) => {
    let t = 1000;
    const cache = createCache<string[]>(ttl, () => t);
    let calls = 0;
    const load = vi.fn(async () => { calls++; return ['v' + calls]; });
    return { cache, load, advance: (ms: number) => { t += ms; }, calls: () => calls };
  };

  it('одновременные запросы получают один промис (один поход в сеть)', async () => {
    const { cache, load } = setup();
    const a = cache.get('pve|u1', load);
    const b = cache.get('pve|u1', load);
    expect(a).toBe(b);
    expect(await a).toEqual(['v1']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('свежий ответ отдаётся из кэша тем же объектом, после TTL — новый запрос', async () => {
    const { cache, load, advance } = setup();
    const first = await cache.get('k', load);
    advance(44_000);
    expect(cache.fresh('k')).toBe(true);
    expect(await cache.get('k', load)).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
    advance(2_000);
    expect(cache.fresh('k')).toBe(false);
    expect(await cache.get('k', load)).toEqual(['v2']);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('force обходит свежий кэш, но не плодит второй запрос, пока первый в пути', async () => {
    const { cache, load } = setup();
    const p = cache.get('k', load);
    expect(cache.get('k', load, true)).toBe(p);
    await p;
    expect(await cache.get('k', load, true)).toEqual(['v2']);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('режимы и игроки — разные ключи', async () => {
    const { cache, load } = setup();
    await cache.get('pve|u1', load);
    await cache.get('regular|u1', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('ошибка не кэшируется; прежний ответ остаётся для показа', async () => {
    const { cache, advance } = setup();
    await cache.get('k', async () => ['old']);
    advance(50_000);
    const bad = cache.get('k', async () => { throw new Error('сеть'); });
    expect(cache.peek('k')).toEqual(['old']); // пока идёт обновление — показываем прежнее
    await expect(bad).rejects.toThrow('сеть');
    expect(cache.peek('k')).toEqual(['old']);
    expect(await cache.get('k', async () => ['new'])).toEqual(['new']);
  });

  it('без прежнего ответа ошибка оставляет кэш пустым — следующий вызов идёт в сеть', async () => {
    const { cache } = setup();
    await expect(cache.get('k', async () => { throw new Error('x'); })).rejects.toThrow('x');
    expect(cache.peek('k')).toBeUndefined();
    const load = vi.fn(async () => ['ok']);
    await cache.get('k', load);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('TTL = Infinity — один раз за сессию (профиль игрока)', async () => {
    const { cache, load, advance } = setup(Infinity);
    await cache.get('u1|Ник|', load);
    advance(10 * 3600_000);
    await cache.get('u1|Ник|', load);
    expect(load).toHaveBeenCalledTimes(1);
    await cache.get('u1|Новый ник|', load); // профиль поменялся — пишем снова
    expect(load).toHaveBeenCalledTimes(2);
    await tick();
  });
});

describe('diffMarks / undoChanges — откат отметок', () => {
  it('в diff попадают только реально изменённые ключи, включая побочные', () => {
    const cur = { q1: true, 'a:q1': true, 'o:x': true } as Record<string, true>;
    const { next, real, prev } = diffMarks(cur, withSideMarks({ q1: false }));
    expect(next).toEqual({ 'o:x': true });
    expect(real).toEqual([['q1', false], ['a:q1', false]]); // f:q1 не было — не трогаем
    expect(prev).toEqual([['q1', true], ['a:q1', true]]);
    // откат возвращает и квест, и «взят»
    expect(undoChanges(next, prev)).toEqual({ q1: true, 'a:q1': true });
  });

  it('уровни убежища: снятие стирает старшие, откат возвращает их', () => {
    const cur = { 'h:w1': true, 'h:w2': true, 'h:w3': true } as Record<string, true>;
    const { next, prev } = diffMarks(cur, { 'h:w1': true, 'h:w2': false, 'h:w3': false });
    expect(next).toEqual({ 'h:w1': true });
    expect(prev).toEqual([['h:w2', true], ['h:w3', true]]);
    expect(diffMarks(next, undoChanges(next, prev)).next).toEqual(cur);
  });

  it('ключ, который после правки поменяли ещё раз, откат не трогает', () => {
    const prev: [string, boolean][] = [['h:w2', true], ['h:w3', true]];
    // w2 уже вернули руками — откатывать нечего; w3 по-прежнему снят
    expect(undoChanges({ 'h:w1': true, 'h:w2': true }, prev)).toEqual({ 'h:w3': true });
  });

  it('ничего не поменялось — пустой diff', () => {
    const { real, prev } = diffMarks({ q1: true }, { q1: true, q2: false });
    expect(real).toEqual([]);
    expect(prev).toEqual([]);
  });
});
