import { describe, it, expect, vi } from 'vitest';
vi.mock('./auth', () => ({ getClient: async () => null, useAuth: () => ({ status: 'signedOut' }) }));
import { fromDbKey, toDbKey } from './progress';
import { parseLogs, sessionMode } from './logimport';

describe('режим «Сезон»', () => {
  it('ключи в базе: приставка сезона не выходит наружу и не попадает в PvP', () => {
    expect(toDbKey('pvp-season', 'o:abc')).toBe('s2:o:abc');
    expect(toDbKey('regular', 'abc')).toBe('abc');
    expect(fromDbKey('pvp-season', 's2:o:abc')).toBe('o:abc');
    expect(fromDbKey('pvp-season', 'abc')).toBeNull();
    expect(fromDbKey('pvp-season', 's1:abc')).toBeNull(); // прошлый сезон
    expect(fromDbKey('regular', 's2:abc')).toBeNull();
    expect(fromDbKey('regular', 'st:tour:1')).toBe('st:tour:1'); // шаги сюжета — не сезон
    expect(toDbKey('pvp-season', 'o:' + 'a'.repeat(24)).length).toBeLessThanOrEqual(64);
  });
  it('режим из лога', () => {
    expect(['Pve', 'Regular', 'PvpSeason', 'Seasonal'].map(sessionMode)).toEqual(['pve', 'regular', 'pvp-season', 'pvp-season']);
  });
  it('квесты сезонного персонажа не идут в PvP', async () => {
    const id = 'a'.repeat(24);
    const app = new File(['2026-12-27 20:00:00.000|1.4.0.0|Info|application|Session mode: PvpSeason\n'], '1 application_000.log');
    const push = new File([`2026-12-27 20:10:00.000|1.4.0.0|Info|push|x\n{"type": 12, "dt": 1798384200, "templateId": "${id} 0"}\n`], '1 push-notifications_000.log');
    const r = await parseLogs([app, push], (f) => 'log_1/' + f.name);
    expect(r.map((x) => [x.mode, x.finished])).toEqual([['pvp-season', [id]]]);
  });
});
