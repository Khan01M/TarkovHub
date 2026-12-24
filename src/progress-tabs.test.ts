import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, settle } from './hookHarness';

// Две вкладки с одним аккаунтом: у каждой своя копия модуля progress, а localStorage и сервер общие.
// Клиент Supabase подменён, сети нет.
const fake = vi.hoisted(() => ({
  auth: { status: 'signedOut' } as { status: string; userId?: string },
  rows: new Set<string>(),
  gate: null as Promise<void> | null,
  fail: false,
}));

vi.mock('./auth', () => ({
  useAuth: () => fake.auth,
  getAuth: () => fake.auth,
  onAuth: () => () => {},
  getClient: async () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: fake.auth.userId } } } }) },
    from: () => ({
      select() {
        const f: Record<string, string> = {};
        const q = {
          eq(c: string, v: string) { f[c] = v; return q; },
          order() { return q; },
          async range() {
            const p = `${f.user_id}|${f.mode}|`;
            return { data: [...fake.rows].filter((r) => r.startsWith(p)).map((r) => ({ quest_id: r.slice(p.length) })), error: null };
          },
        };
        return q;
      },
      async upsert(rows: { user_id: string; mode: string; quest_id: string }[]) {
        const { fail, gate } = fake;
        if (gate) await gate;
        if (fail) return { error: { message: 'сеть' }, status: 0 };
        rows.forEach((r) => fake.rows.add(`${r.user_id}|${r.mode}|${r.quest_id}`));
        return { error: null, status: 201 };
      },
      delete() {
        const f: Record<string, string> = {};
        const q = {
          eq(c: string, v: string) { f[c] = v; return q; },
          async in(_c: string, ids: string[]) {
            const { fail, gate } = fake;
            if (gate) await gate;
            if (fail) return { error: { message: 'сеть' }, status: 0 };
            ids.forEach((id) => fake.rows.delete(`${f.user_id}|${f.mode}|${id}`));
            return { error: null, status: 204 };
          },
        };
        return q;
      },
    }),
  }),
}));

import { commitMarks, queueSnapshot, useProgress, useSaveState } from './progress';

type Tab = typeof import('./progress');
/** Новая вкладка (или та же после F5): память пустая, хранилище общее */
const openTab = async (): Promise<Tab> => { vi.resetModules(); return import('./progress'); };
/** Что вкладка отправит на сервер, если открыть сайт прямо сейчас */
const afterReload = async (u: string) => (await openTab()).queueSnapshot('pve', u).pending;

let n = 0;
const login = () => { const u = 'tabs' + ++n; fake.auth = { status: 'allowed', userId: u }; return u; };
const row = (u: string, id: string) => `${u}|pve|${id}`;
const deferred = () => { let open!: () => void; const p = new Promise<void>((r) => { open = r; }); return { p, open }; };
const quiet = (p: Promise<unknown>) => { p.catch(() => {}); };
const isPending = (k: string) => k.startsWith('pending:');
const breakStorage = () => vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });

beforeEach(() => { fake.auth = { status: 'signedOut' }; fake.rows.clear(); fake.gate = null; fake.fail = false; });
afterEach(() => { vi.restoreAllMocks(); });

describe('несохранённое двух вкладок не затирает друг друга', () => {
  it('вторая вкладка поставила отметку, пока первая убирала подтверждённую, — отметка второй остаётся', async () => {
    const u = login();
    const a = await openTab(), b = await openTab();
    const g = deferred(); fake.gate = g.p;
    const first = a.commitMarks('pve', u, {}, { X: true });
    await vi.waitFor(() => expect(a.queueSnapshot('pve', u).tried.has('X')).toBe(true));
    fake.gate = null;
    // Ровно между «прочитал список» и «записал список» первой вкладки
    const get = localStorage.getItem.bind(localStorage);
    let other = () => { fake.fail = true; quiet(b.commitMarks('pve', u, { X: true }, { Y: true }).saved); };
    vi.spyOn(localStorage, 'getItem').mockImplementation((k) => {
      const v = get(k);
      if (isPending(k)) { const f = other; other = () => {}; f(); }
      return v;
    });
    g.open();
    await first.saved;
    vi.restoreAllMocks();
    expect(await afterReload(u)).toEqual({ Y: true });
  });

  it('вторая вкладка видит список с опозданием — подтверждённая отметка в него не возвращается', async () => {
    const u = login();
    const a = await openTab(), b = await openTab();
    const g = deferred(); fake.gate = g.p;
    const first = a.commitMarks('pve', u, {}, { X: true });
    const old = new Map<string, string | null>();
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; old.set(k, localStorage.getItem(k)); }
    g.open(); fake.gate = null;
    await first.saved;
    // Вкладки — разные процессы: до второй ещё не дошло, что X подтверждён
    const get = localStorage.getItem.bind(localStorage);
    const spy = vi.spyOn(localStorage, 'getItem').mockImplementation((k) => (isPending(k) && old.has(k) ? old.get(k)! : get(k)));
    const h = deferred(); fake.gate = h.p;
    const second = b.commitMarks('pve', u, { X: true }, { Y: true });
    spy.mockRestore();
    expect(await afterReload(u)).toEqual({ Y: true });
    h.open(); fake.gate = null;
    await second.saved;
    expect(await afterReload(u)).toEqual({});
    // Сняли на другом устройстве — после F5 отметка не возвращается
    fake.rows.delete(row(u, 'X'));
    await (await openTab()).commitMarks('pve', u, {}, { Z: true }).saved;
    expect(fake.rows.has(row(u, 'X'))).toBe(false);
  });

  it('у каждой вкладки остаются свои неотправленные', async () => {
    const u = login();
    const a = await openTab(), b = await openTab();
    fake.fail = true;
    await a.commitMarks('pve', u, {}, { X: true, 'o:1:2': false }).saved.catch(() => {});
    await a.commitMarks('pve', u, { 'o:1:2': true }, { 'o:1:2': false }).saved.catch(() => {});
    await b.commitMarks('pve', u, {}, { Y: true }).saved.catch(() => {});
    expect(await afterReload(u)).toEqual({ X: true, 'o:1:2': false, Y: true });
  });
});

describe('хранилище переполнено, а в нём старое значение отметки', () => {
  it('отметку сняли и сервер подтвердил — после F5 старое «выполнено» не отправляется', async () => {
    const u = login();
    const a = await openTab();
    fake.fail = true;
    const on = a.commitMarks('pve', u, {}, { X: true });
    await on.saved.catch(() => {});
    fake.fail = false;
    const spy = breakStorage();
    const off = a.commitMarks('pve', u, on.next, { X: false }, on.queued);
    expect(await off.saved).toBe(0);
    spy.mockRestore();
    expect(fake.rows.has(row(u, 'X'))).toBe(false);
    expect(await afterReload(u)).toEqual({});
  });

  it('после неудачной записи ту же отметку поменяла другая вкладка — побеждает она', async () => {
    const u = login();
    const a = await openTab(), b = await openTab();
    fake.fail = true;
    const spy = breakStorage();
    await a.commitMarks('pve', u, {}, { X: true }).saved.catch(() => {});
    spy.mockRestore();
    await b.commitMarks('pve', u, { X: true }, { X: false }).saved.catch(() => {});
    fake.fail = false;
    await a.commitMarks('pve', u, { X: true }, { Y: true }).saved;
    expect(fake.rows.has(row(u, 'X'))).toBe(false);
    expect(fake.rows.has(row(u, 'Y'))).toBe(true);
  });
});

describe('ответ «сохранено»', () => {
  it('часть отметок видна только как несохранённое другой вкладки — ждём и их', async () => {
    const u = login();
    queueSnapshot('pve', u); // эта вкладка открыта раньше правки второй, своего несохранённого у неё нет
    const b = await openTab();
    fake.fail = true;
    await b.commitMarks('pve', u, {}, { X: true }).saved.catch(() => {});
    const h = await renderHook(() => useSaveState('pve', u)); // увидели несохранённое второй вкладки
    const r = commitMarks('pve', u, { X: true }, { X: true, Y: true });
    await expect(r.saved).rejects.toThrow();
    fake.fail = false;
    const again = commitMarks('pve', u, { X: true }, { X: true, Y: true });
    expect(await again.saved).toBe(0);
    expect([...fake.rows].sort()).toEqual([row(u, 'X'), row(u, 'Y')]);
    expect(again.prev).toEqual([['Y', false]]); // откат этой правки X не касается
    await h.unmount();
  });
});

describe('сбой записи и в аккаунт, и на устройство', () => {
  it('useSaveState считает отметки, которых нет даже в хранилище', async () => {
    const u = login();
    fake.fail = true;
    await commitMarks('pve', u, {}, { X: true }).saved.catch(() => {});
    const h = await renderHook(() => useSaveState('pve', u));
    expect(h.out.current).toMatchObject({ unsaved: 1, volatile: 0 });
    breakStorage();
    await commitMarks('pve', u, { X: true }, { Y: true }).saved.catch(() => {});
    await settle();
    expect(h.out.current).toMatchObject({ unsaved: 2, volatile: 1 });
    await h.unmount();
  });
});

describe('сразу после входа', () => {
  it('ни одного кадра с правкой, пока прогресс аккаунта не прочитан', async () => {
    const h = await renderHook(() => useProgress('pve'));
    expect(h.out.current.canEdit).toBe(true);
    h.out.seen.length = 0;
    const u = login();
    fake.rows.add(row(u, 'S'));
    await h.rerender();
    await settle();
    const first = h.out.seen.findIndex((p) => p.canEdit);
    expect(h.out.current.canEdit).toBe(true);
    expect(h.out.seen[first].done).toEqual({ S: true });
    expect(h.out.seen.slice(0, first).every((p) => p.loading)).toBe(true);
    await h.unmount();
  });
});
