import { beforeEach, describe, expect, it, vi } from 'vitest';

// Кэш прогресса команды чистится по смене входа (onAuth), а не только кнопкой «Выйти».
const fake = vi.hoisted(() => ({
  auth: { status: 'allowed', userId: 'u1' } as { status: string; userId?: string },
  listeners: new Set<(s: any) => void>(),
  selects: 0,   // запросов прогресса команды
  profiles: 0,  // записей профиля
}));

const emit = (s: { status: string; userId?: string }) => { fake.auth = s; fake.listeners.forEach((l) => l(s)); };

vi.mock('./auth', () => ({
  useAuth: () => fake.auth,
  getAuth: () => fake.auth,
  onAuth: (l: (s: any) => void) => { fake.listeners.add(l); return () => fake.listeners.delete(l); },
  getClient: async () => ({
    from: (t: string) => ({
      upsert: async () => { fake.profiles++; return { error: null }; },
      select: () => {
        if (t === 'players') return Promise.resolve({ data: [{ user_id: fake.auth.userId, name: 'Я' }], error: null });
        fake.selects++;
        const q: any = { eq: () => q, order: () => q, range: async () => ({ data: [], error: null }) };
        return q;
      },
    }),
  }),
}));

import { loadTeam } from './progress';

beforeEach(() => { fake.selects = 0; fake.profiles = 0; });

describe('кэш команды и смена входа', () => {
  it('выход в любом виде (другая вкладка, отзыв входа) чистит кэш; после выхода в сеть не ходим', async () => {
    emit({ status: 'allowed', userId: 'u1' });
    await loadTeam('pve', 'u1', 'Я');
    await loadTeam('pve', 'u1', 'Я');
    expect(fake.selects).toBe(1);           // второй раз — из кэша
    expect(fake.profiles).toBe(1);
    emit({ status: 'signedOut' });          // SIGNED_OUT из другой вкладки → applySession(null)
    expect(await loadTeam('pve', 'u1', 'Я')).toEqual([]); // смонтированная страница по visibilitychange
    expect(fake.selects).toBe(1);
    emit({ status: 'allowed', userId: 'u1' });
    await loadTeam('pve', 'u1', 'Я');
    expect(fake.selects).toBe(2);           // кэш пуст — запрос заново
    expect(fake.profiles).toBe(2);          // и профиль записывается снова
  });

  it('смена игрока или исключение из списка тоже чистят кэш', async () => {
    emit({ status: 'allowed', userId: 'u1' });
    await loadTeam('pve', 'u1', 'Я');
    const before = fake.selects;
    emit({ status: 'denied', userId: 'u1' });
    expect(await loadTeam('pve', 'u1', 'Я')).toEqual([]);
    emit({ status: 'allowed', userId: 'u2' });
    await loadTeam('pve', 'u2', 'Он');
    expect(await loadTeam('pve', 'u1', 'Я')).toEqual([]); // под чужим входом не отдаём
    emit({ status: 'allowed', userId: 'u1' });
    await loadTeam('pve', 'u1', 'Я');
    expect(fake.selects).toBe(before + 2);
  });

  it('повтор того же состояния (обновление токена) кэш не трогает', async () => {
    emit({ status: 'allowed', userId: 'u1' });
    await loadTeam('pve', 'u1', 'Я');
    const before = fake.selects;
    emit({ status: 'allowed', userId: 'u1' });
    await loadTeam('pve', 'u1', 'Я');
    expect(fake.selects).toBe(before);
  });
});
