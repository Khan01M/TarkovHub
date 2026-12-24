import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from './hookHarness';

// Проверка входа: сбой не должен выдавать игрока с сохранённой сессией за анонима и не должен блокировать навечно.
const fake = vi.hoisted(() => {
  const l = { protocol: 'https:', search: '', hash: '', origin: 'https://x', pathname: '/', href: 'https://x/' };
  (globalThis as any).location ??= l;
  return {
    session: null as any,           // что отдаёт клиент
    create: 'ok' as 'ok' | 'throw', // не загрузился сам клиент
    rpc: async (): Promise<any> => ({ data: true, error: null }),
    cb: null as any,
    options: null as any,
    initial: true,                  // клиент ответил на первую проверку
  };
});

vi.mock('./config', () => ({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'k' }));
vi.mock('@supabase/supabase-js', () => ({
  createClient: (_u: string, _k: string, options: any) => {
    fake.options = options;
    if (fake.create === 'throw') throw new Error('Failed to fetch dynamically imported module');
    return {
      rpc: () => fake.rpc(),
      auth: {
        getSession: async () => ({ data: { session: fake.session }, error: null }),
        onAuthStateChange: (cb: any) => { fake.cb = cb; if (fake.initial) queueMicrotask(() => cb('INITIAL_SESSION', fake.session)); },
      },
    };
  },
}));

const SESSION = { user: { id: 'u1', user_metadata: { full_name: 'Игрок 1' } } };
const saveSession = () => localStorage.setItem('sb-x-auth-token', JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: 1, ...SESSION }));

let unmount: (() => Promise<void>) | null = null;
const open = async () => {
  vi.resetModules();
  const auth = await import('./auth');
  const h = await renderHook(() => auth.useAuth());
  unmount = h.unmount;
  await tick(10);
  return { auth, h };
};
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  fake.session = null; fake.create = 'ok'; fake.initial = true; fake.rpc = async () => ({ data: true, error: null });
});
afterEach(async () => { await unmount?.(); unmount = null; vi.useRealTimers(); });

describe('баг 3: проверка входа', () => {
  it('аноним: клиент не загрузился (нет сети) — «не вошёл», править можно', async () => {
    fake.create = 'throw';
    const { auth } = await open();
    expect(auth.getAuth().status).toBe('signedOut');
  });

  it('сессия сохранена, клиент не загрузился — ошибка с известным игроком, а потом сам повторяет', async () => {
    saveSession(); fake.create = 'throw';
    const { auth } = await open();
    expect(auth.getAuth()).toMatchObject({ status: 'error', userId: 'u1' });
    fake.create = 'ok'; fake.session = SESSION;
    await tick(31_000);
    expect(auth.getAuth()).toMatchObject({ status: 'allowed', userId: 'u1' });
  });

  it('сессия сохранена, но не обновилась без сети (клиент отдал null) — это не аноним', async () => {
    saveSession();
    const { auth } = await open();
    expect(auth.getAuth()).toMatchObject({ status: 'error', userId: 'u1' });
  });

  it('проверка доступа упала — повторяется сама, пока не пройдёт', async () => {
    saveSession(); fake.session = SESSION;
    fake.rpc = async () => ({ data: null, error: { message: '503' } });
    const { auth } = await open();
    expect(auth.getAuth()).toMatchObject({ status: 'error', userId: 'u1' });
    await tick(31_000);
    expect(auth.getAuth().status).toBe('error');
    fake.rpc = async () => ({ data: true, error: null });
    await tick(31_000);
    expect(auth.getAuth()).toMatchObject({ status: 'allowed', userId: 'u1' });
  });

  it('проверка зависла — не вечная загрузка, а ошибка с повтором', async () => {
    saveSession(); fake.session = SESSION;
    fake.rpc = () => new Promise(() => {});
    const { auth } = await open();
    expect(auth.getAuth().status).toBe('loading');
    await tick(21_000);
    expect(auth.getAuth()).toMatchObject({ status: 'error', userId: 'u1' });
    fake.rpc = async () => ({ data: true, error: null });
    await tick(31_000);
    expect(auth.getAuth().status).toBe('allowed');
  });

  it('вышли в другой вкладке — «не вошёл», без ложной ошибки', async () => {
    saveSession(); fake.session = SESSION;
    const { auth } = await open();
    expect(auth.getAuth().status).toBe('allowed');
    localStorage.removeItem('sb-x-auth-token'); fake.session = null;
    fake.cb('SIGNED_OUT', null);
    await tick(10);
    expect(auth.getAuth().status).toBe('signedOut');
  });

  it('на устройстве вход другого проекта Supabase — для сайта это аноним', async () => {
    localStorage.setItem('sb-other-auth-token', JSON.stringify({ access_token: 'a', user: { id: 'чужой' } }));
    fake.create = 'throw';
    const { auth } = await open();
    expect(auth.getAuth()).toEqual({ status: 'signedOut' });
  });

  it('ключ входа задан клиенту явно и совпадает с тем, где он лежал раньше', async () => {
    await open();
    expect(fake.options.auth.storageKey).toBe('sb-x-auth-token');
  });

  /** Сервер лежит: сколько раз спросили доступ */
  const down = async () => {
    saveSession(); fake.session = SESSION;
    const calls = { n: 0 };
    fake.rpc = async () => { calls.n++; return { data: null, error: { message: '503' } }; };
    const o = await open();
    calls.n = 0;
    return { ...o, calls };
  };

  it('сервер лежит час — повторы всё реже, но не реже раза в 5 минут', async () => {
    const { auth, calls } = await down();
    await tick(3_600_000);
    expect(calls.n).toBeLessThan(20); // было 120
    calls.n = 0;
    await tick(331_000);
    expect(calls.n).toBeGreaterThan(0);
    fake.rpc = async () => ({ data: true, error: null });
    await tick(331_000);
    expect(auth.getAuth().status).toBe('allowed');
  });

  it('пауза длинная — «Повторить» и возвращение сети проверяют сразу', async () => {
    const { auth, calls } = await down();
    await tick(3_600_000);
    calls.n = 0;
    await act(async () => { await auth.recheckAuth(); });
    expect(calls.n).toBe(1);
    await tick(31_000); // после ручной попытки пауза снова короткая
    expect(calls.n).toBe(2);
    await tick(3_600_000);
    fake.rpc = async () => ({ data: true, error: null });
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await tick(10);
    expect(auth.getAuth().status).toBe('allowed');
  });

  it('вкладку открывают снова и снова — не чаще раза в 30 секунд', async () => {
    const { calls } = await down();
    await tick(31_000);
    calls.n = 0;
    for (let i = 0; i < 10; i++) { document.dispatchEvent(new Event('visibilitychange')); await tick(1000); }
    expect(calls.n).toBeLessThanOrEqual(1);
  });
});
