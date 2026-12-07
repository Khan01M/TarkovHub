import { beforeEach, describe, expect, it, vi } from 'vitest';

// signOut: интерфейс «вышел» показываем, только если вход действительно снят на устройстве.
const fake = vi.hoisted(() => {
  // auth.ts читает location при загрузке модуля
  (globalThis as any).location ??= { protocol: 'https:', search: '', hash: '', origin: 'https://x', pathname: '/', href: 'https://x/' };
  return { results: [] as { error: { message: string } | null }[], scopes: [] as (string | undefined)[] };
});

vi.mock('./config', () => ({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'k' }));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      signOut: async (o?: { scope?: string }) => { fake.scopes.push(o?.scope); return fake.results.shift() ?? { error: null }; },
    },
  }),
}));

import { getAuth, signOut } from './auth';

beforeEach(() => { fake.results = []; fake.scopes = []; });

describe('signOut', () => {
  it('без ошибок — один вызов, вышли', async () => {
    expect(await signOut()).toBe(true);
    expect(fake.scopes).toEqual([undefined]);
    expect(getAuth().status).toBe('signedOut');
  });

  it('сервер не ответил, но локально сессия снята — вышли (scope local подтверждает)', async () => {
    fake.results = [{ error: { message: 'Failed to fetch' } }, { error: null }];
    expect(await signOut()).toBe(true);
    expect(fake.scopes).toEqual([undefined, 'local']);
    expect(getAuth().status).toBe('signedOut');
  });

  it('вход остался и на устройстве — false, «вышел» не показываем', async () => {
    const before = getAuth();
    fake.results = [{ error: { message: 'Failed to fetch' } }, { error: { message: 'Failed to fetch' } }];
    expect(await signOut()).toBe(false);
    expect(getAuth()).toBe(before);
  });
});
