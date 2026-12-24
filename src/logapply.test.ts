import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, renderSilent, settle } from './hookHarness';

// Автоприменение логов целиком: папка → справочник режима → отметки в аккаунте → тост.
// Клиент Supabase, сеть и папка подменены.
const fake = vi.hoisted(() => ({
  auth: { status: 'signedOut' } as { status: string; userId?: string },
  rows: new Set<string>(),
  error: null as null | { status: number; code: string },
  gate: null as Promise<void> | null,
  sent: 0, // сколько раз писали в аккаунт
  toasts: [] as { msg: string; undo?: () => unknown }[],
}));

vi.mock('./components/Toast', () => ({ toast: (msg: string, o: any = {}) => { fake.toasts.push({ msg, undo: o.undo }); } }));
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
        fake.sent++;
        if (fake.gate) await fake.gate;
        if (fake.error) return { error: { message: 'отказ', code: fake.error.code }, status: fake.error.status };
        rows.forEach((r) => fake.rows.add(`${r.user_id}|${r.mode}|${r.quest_id}`));
        return { error: null, status: 201 };
      },
      delete() {
        const f: Record<string, string> = {};
        const q = {
          eq(c: string, v: string) { f[c] = v; return q; },
          async in(_c: string, ids: string[]) {
            if (fake.error) return { error: { message: 'отказ', code: fake.error.code }, status: fake.error.status };
            ids.forEach((id) => fake.rows.delete(`${f.user_id}|${f.mode}|${id}`));
            return { error: null, status: 204 };
          },
        };
        return q;
      },
    }),
  }),
}));

import { clearStoredData, setGameMode } from './api';
import LogWatchApplier from './components/LogWatchApplier';
import * as lw from './logwatch';
import { readLocal, useProgress } from './progress';

const A = 'a'.repeat(24), B = 'b'.repeat(24), C = 'c'.repeat(24);
const T0 = Math.floor(Date.now() / 1000) - 10_000;
const ev = (id: string, dt: number, type = 12) => `{ "message": { "type": ${type}, "dt": ${dt}, "templateId": "${id} successMessageText 0" } }\n`;

let logs: Record<string, { text: string; mtime: number }> = {};
const log = (name: string, text: string, dt: number) => { logs[name] = { text, mtime: dt * 1000 }; };
const dir = {
  kind: 'directory', name: 'Logs',
  queryPermission: async () => 'granted', requestPermission: async () => 'granted',
  async *values() {
    for (const [name, l] of Object.entries(logs)) yield {
      kind: 'directory', name,
      async *values() {
        yield { kind: 'file', name: 'application_000.log', getFile: async () => new File(['Session mode: Pve\n'], 'application_000.log', { lastModified: l.mtime }) };
        yield { kind: 'file', name: 'push-notifications_000.log', getFile: async () => new File([l.text], 'push-notifications_000.log', { lastModified: l.mtime }) };
      },
    };
  },
};

/** Квесты справочника по режимам (к ним — сотня посторонних, чтобы набор считался полным) */
let quests: Record<string, string[]>;
const reply = (path: string) => {
  const [mode, name] = path.split('/');
  if (name === 'tasks') {
    const ids = [...quests[mode], ...Array.from({ length: 101 }, (_, i) => 'x' + i)];
    return { data: { tasks: Object.fromEntries(ids.map((id) => [id, { id, name: id }])) } };
  }
  if (name === 'traders') return { data: Object.fromEntries([1, 2, 3, 4].map((i) => ['t' + i, { id: 't' + i, name: 't' + i, levels: [] }])) };
  return { data: {} };
};

let n = 0;
/** Прошёл час: сырые ответы сети в памяти (api.ts) устарели, справочник спросят заново */
let clock = Date.now();
const hourLater = () => { clock += 3_600_000; vi.setSystemTime(clock); };
const login = () => { const userId = 'apply' + ++n; fake.auth = { status: 'allowed', userId }; return userId; };
const row = (u: string, id: string) => `${u}|pve|${id}`;
let h: Awaited<ReturnType<typeof renderSilent>>;
const long = async () => { for (let i = 0; i < 4; i++) await settle(); };
const poll = async () => { vi.setSystemTime(clock += 60_000); await act(async () => { await lw.checkNow(); }); await long(); };
/** Открыть сайт, выбрать папку, где выполнен A, и закрыть окно первого чтения */
async function start() {
  log('log_1', ev(A, T0), T0);
  h = await renderSilent(LogWatchApplier, { siteMode: 'regular' as const });
  await long();
  await act(async () => { await lw.pickFolder(); });
  await act(async () => { lw.closeReview(lw.getWatchState().review![0]); });
  await long();
}
const relogin = async (auth: typeof fake.auth) => { fake.auth = auth; await h.rerender(); await long(); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); hourLater();
  logs = {}; quests = { regular: [A, B, C], pve: [A, B, C] };
  fake.auth = { status: 'signedOut' }; fake.rows.clear(); fake.error = null; fake.gate = null; fake.toasts = [];
  (globalThis as any).showDirectoryPicker = async () => dir;
  vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(reply(String(url).replace('https://json.tarkov.dev/', '').split('?')[0]))));
  await clearStoredData();
  setGameMode('regular');
});
afterEach(async () => { await h.unmount(); await lw.disconnectWatch(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('автоприменение логов', () => {
  it('баг 1: на сайте PvP, в логе PvE — квест сверяется со справочником PvE и попадает в PvE', async () => {
    quests = { regular: [A], pve: [A, B] };
    const u = login();
    await start();
    log('log_2', ev(B, T0 + 10), T0 + 10);
    await poll();
    expect([...fake.rows]).toEqual([row(u, B)]);
    expect(fake.toasts.map((t) => t.msg)).toEqual(['По логам (PvE): +1 выполнено']);
  });

  it('баг 12: сеть отказала — отметка «применено» стоит, тоста нет; следующий опрос досылает и сообщает один раз', async () => {
    const u = login();
    await start();
    fake.error = { status: 0, code: '' };
    log('log_2', ev(B, T0 + 10), T0 + 10);
    await poll();
    expect(lw.getSince('pve')).toBe(T0);
    expect(fake.toasts).toEqual([]);
    fake.error = null;
    await poll();
    expect(fake.rows.has(row(u, B))).toBe(true);
    expect(lw.getSince('pve')).toBe(T0 + 10);
    expect(fake.toasts.map((t) => t.msg)).toEqual(['По логам (PvE): +1 выполнено']);
    await act(async () => { expect(fake.toasts[0].undo!()).toBe('ok'); });
    await long();
    expect(fake.rows.has(row(u, B))).toBe(false);
    await poll();
    expect(fake.rows.has(row(u, B))).toBe(false); // отменённое не возвращается
  });

  it('баг 12: сервер отклонил насовсем — говорим честно и не повторяем вечно', async () => {
    login();
    await start();
    fake.error = { status: 422, code: '' };
    log('log_2', ev(B, T0 + 10), T0 + 10);
    await poll();
    expect(fake.toasts.map((t) => t.msg).join()).toMatch(/не принял отметок: 1/);
    expect(lw.getSince('pve')).toBe(T0 + 10);
    await poll();
    expect(fake.toasts).toHaveLength(1);
  });

  it('новое, пришедшее во время записи, применяется следом', async () => {
    const u = login();
    await start();
    let open!: () => void;
    fake.gate = new Promise<void>((r) => { open = r; });
    log('log_2', ev(B, T0 + 10), T0 + 10);
    await poll();
    log('log_3', ev(C, T0 + 20), T0 + 20);
    await poll();
    fake.gate = null; open();
    await long(); await long();
    expect([...fake.rows].sort()).toEqual([row(u, B), row(u, C)]);
    expect(lw.getSince('pve')).toBe(T0 + 20);
  });

  it('баг 8: пока сессия истекла, событие не ушло на устройство и не съедено — после входа оно в аккаунте', async () => {
    const u = login();
    await start();
    await relogin({ status: 'signedOut' });
    log('log_2', ev(B, T0 + 10), T0 + 10);
    await poll();
    expect(readLocal('pve')).toEqual({});
    await relogin({ status: 'allowed', userId: u });
    await poll();
    expect(fake.rows.has(row(u, B))).toBe(true);
  });

  it('вход сменился посреди записи — отметка «применено» ставится тому, кому записали', async () => {
    const u = login();
    await start();
    let open!: () => void;
    fake.gate = new Promise<void>((r) => { open = r; });
    log('log_2', ev(B, T0 + 10), T0 + 10);
    await poll();
    const u2 = login();
    await relogin(fake.auth);
    fake.gate = null; open();
    await long();
    expect(fake.rows.has(row(u, B))).toBe(true);
    expect(fake.rows.has(row(u2, B))).toBe(false);
    expect(lw.getSince('pve')).toBe(0); // у второго своя история: окно «Применить»
    expect(lw.getWatchState().review?.[0].finished).toContain(B);
    expect(fake.toasts).toEqual([]);
  });

  it('подозрение: вход подтвердился, когда квест уже отмечен на устройстве, — в аккаунт он всё равно попадает', async () => {
    const u = login();
    await start();
    localStorage.setItem('done:pve', JSON.stringify({ [B]: true }));
    await relogin({ status: 'loading' });
    log('log_2', ev(B, T0 + 10), T0 + 10);
    await poll();
    await relogin({ status: 'allowed', userId: u });
    await poll();
    expect(fake.rows.has(row(u, B))).toBe(true);
  });

  it('баг 9: квеста нет в справочнике — отметится, когда справочник обновится', async () => {
    quests.pve = [A];
    const u = login();
    await start();
    log('log_2', ev(B, T0 + 10), T0 + 10);
    await poll();
    expect([...fake.rows]).toEqual([]);
    quests.pve = [A, B];
    hourLater();
    await clearStoredData();
    await h.unmount(); // сайт открыли снова
    h = await renderSilent(LogWatchApplier, { siteMode: 'regular' as const });
    await long();
    expect([...fake.rows]).toEqual([row(u, B)]);
    expect(lw.getWatchState().later).toEqual([]);
  });

  it('баг 2: ручной импорт передаёт полный набор — и то, что уже на экране', () => {
    const task = (id: string, reqs: unknown[] = []) => ({ id, name: id, reqs }) as any;
    const r = { ...lw.NO_EVENTS('pve'), finished: [B, C] };
    expect(lw.importChanges(r, [task(A), task(B, [{ id: A, status: ['complete'] }])])).toEqual({
      ids: [B, A], all: { [A]: true, [B]: true, ['a:' + B]: false, ['f:' + B]: false },
    });
  });

  it('сервер лежит — попытки всё реже; поднялся — отметка доходит', async () => {
    const u = login();
    await start();
    fake.error = { status: 0, code: '' };
    log('log_2', ev(B, T0 + 10), T0 + 10);
    fake.sent = 0;
    for (let i = 0; i < 30; i++) await poll(); // полчаса
    expect(fake.sent).toBeGreaterThan(3);
    expect(fake.sent).toBeLessThan(12); // было 30
    fake.error = null;
    for (let i = 0; i < 6; i++) await poll();
    expect(fake.rows.has(row(u, B))).toBe(true);
    expect(fake.toasts.map((t) => t.msg)).toEqual(['По логам (PvE): +1 выполнено']);
  });

  it('пауза длинная — новое событие из лога применяется сразу', async () => {
    const u = login();
    await start();
    fake.error = { status: 0, code: '' };
    log('log_2', ev(B, T0 + 10), T0 + 10);
    for (let i = 0; i < 30; i++) await poll();
    fake.error = null;
    log('log_3', ev(C, T0 + 20), T0 + 20);
    await poll();
    expect([...fake.rows].sort()).toEqual([row(u, B), row(u, C)]);
  });

  it('пауза длинная — «Повторить» в панели прогресса удалось, применение завершается сразу, без опроса', async () => {
    const u = login();
    await start();
    const panel = await renderHook(() => useProgress('pve'));
    fake.error = { status: 0, code: '' };
    log('log_2', ev(B, T0 + 10), T0 + 10);
    for (let i = 0; i < 30; i++) await poll();
    expect(panel.out.current.saveError).toBeTruthy();
    fake.error = null;
    await act(async () => { panel.out.current.retry(); });
    await long();
    expect(fake.rows.has(row(u, B))).toBe(true);
    expect(lw.getSince('pve')).toBe(T0 + 10);
    expect(fake.toasts.map((t) => t.msg)).toEqual(['По логам (PvE): +1 выполнено']);
    await panel.unmount();
  });
});
