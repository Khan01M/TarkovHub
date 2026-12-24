import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getGameMode, setGameMode } from './api';
import { otherTab, renderHook } from './hookHarness';
import { useShared } from './storage';

// Две вкладки: режим у каждой свой, а «есть» в убежище и метки на карте — общие
describe('баг 4: режим вкладки', () => {
  it('другая вкладка переключила режим — у нас остаётся наш', () => {
    setGameMode('pve');
    localStorage.setItem('gameMode', 'regular');
    expect(getGameMode()).toBe('pve');
  });

  it('хранилище недоступно — переключение всё равно действует', () => {
    setGameMode('regular');
    const s = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    setGameMode('pve');
    s.mockRestore();
    expect(getGameMode()).toBe('pve');
  });

  it('новая вкладка берёт последний выбранный режим', async () => {
    vi.resetModules();
    localStorage.setItem('gameMode', 'pve');
    const fresh = await import('./api');
    expect(fresh.getGameMode()).toBe('pve');
    localStorage.setItem('gameMode', 'regular');
    expect(fresh.getGameMode()).toBe('pve');
  });
});

describe('баг 5: «есть» в убежище и метки на карте', () => {
  const NONE = {};
  let unmount: (() => Promise<void>) | null = null;
  afterEach(async () => { await unmount?.(); unmount = null; vi.restoreAllMocks(); });
  const open = async (key: string) => {
    const h = await renderHook(() => useShared<Record<string, number>>(key, NONE));
    unmount = h.unmount;
    return h.out;
  };
  const stored = (key: string) => JSON.parse(localStorage.getItem(key) || 'null');

  it('правка не затирает то, что записала другая вкладка, даже если событие не дошло', async () => {
    const out = await open('have:pve');
    localStorage.setItem('have:pve', '{"other":2}');
    await act(async () => out.current[1]((h) => ({ ...h, mine: 1 })));
    expect(stored('have:pve')).toEqual({ other: 2, mine: 1 });
    expect(out.current[0]).toEqual({ other: 2, mine: 1 });
  });

  it('правка другой вкладки видна сразу', async () => {
    const out = await open('mapMyMarks');
    await act(async () => { otherTab('mapMyMarks', '{"a":1}'); });
    expect(out.current[0]).toEqual({ a: 1 });
  });

  it('не записалось — остаётся на экране и дописывается со следующей правкой', async () => {
    const out = await open('have:pve');
    const s = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    await act(async () => out.current[1]((h) => ({ ...h, a: 1 })));
    expect(out.current[0]).toEqual({ a: 1 });
    s.mockRestore();
    await act(async () => out.current[1]((h) => ({ ...h, b: 2 })));
    expect(stored('have:pve')).toEqual({ a: 1, b: 2 });
  });

  const full = () => vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
  /** Дописать несохранённое, чтобы оно не попало в следующий тест */
  const flushAll = async (out: { current: ReturnType<typeof useShared<Record<string, number>>> }) => {
    vi.restoreAllMocks(); await act(async () => out.current[2].retry());
  };

  it('не записалось — игрок видит признак, «Повторить» дописывает и снимает его', async () => {
    const out = await open('have:pve');
    expect(out.current[2].unsaved).toBe(false);
    const s = full();
    await act(async () => out.current[1]((h) => ({ ...h, a: 1 })));
    expect(out.current[2].unsaved).toBe(true);
    await act(async () => out.current[2].retry());
    expect(out.current[2].unsaved).toBe(true);
    s.mockRestore();
    await act(async () => out.current[2].retry());
    expect(out.current[2].unsaved).toBe(false);
    expect(stored('have:pve')).toEqual({ a: 1 });
  });

  it('не записалось и пришла правка другой вкладки — на экране обе', async () => {
    localStorage.setItem('have:pve', '{"gone":1}');
    const out = await open('have:pve');
    full();
    await act(async () => out.current[1](({ gone, ...h }) => ({ ...h, mine: 1 })));
    vi.restoreAllMocks();
    await otherTab('have:pve', '{"gone":1,"other":2}');
    expect(out.current[0]).toEqual({ other: 2, mine: 1 });
    expect(out.current[2].unsaved).toBe(true);
    await flushAll(out);
    expect(stored('have:pve')).toEqual({ other: 2, mine: 1 });
  });

  it('не записалось, ушли на другую страницу и вернулись — значение и признак на месте', async () => {
    const out = await open('have:pve');
    full();
    await act(async () => out.current[1]((h) => ({ ...h, a: 7 })));
    await unmount!();
    const back = await open('have:pve');
    expect(back.current[0]).toEqual({ a: 7 });
    expect(back.current[2].unsaved).toBe(true);
    await flushAll(back);
  });
});
