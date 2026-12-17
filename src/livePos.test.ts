import { describe, it, expect } from 'vitest';
import { vi } from 'vitest';
vi.mock('./config', () => ({ SUPABASE_URL: '', SUPABASE_PUBLISHABLE_KEY: '' }));
import { newCode, normCode, parseMsg, msgToPos, CODE_RE } from './livePos';

describe('livePos', () => {
  it('код: 6 символов без похожих букв', () => {
    for (let i = 0; i < 50; i++) { const c = newCode(); expect(c).toMatch(CODE_RE); expect(c).not.toMatch(/[01OIL]/); }
  });
  it('normCode чистит ввод', () => { expect(normCode(' k7m-q2x ')).toBe('K7MQ2X'); });
  it('parseMsg отбрасывает мусор', () => {
    expect(parseMsg(null)).toBeNull();
    expect(parseMsg({ map: '<script>' })).toBeNull();
    expect(parseMsg({ map: 'reserve', x: 'a', z: 1 })).toEqual({ map: 'reserve', t: expect.any(Number) });
    expect(parseMsg({ map: 'reserve', x: 1e9, z: 1 })!.x).toBeUndefined();
  });
  it('позиция из сообщения', () => {
    const m = parseMsg({ map: 'customs', x: -198.7, y: 2.5, z: -73.9, yaw: 1.2, t: 5 })!;
    expect(msgToPos(m)).toEqual({ x: -198.7, y: 2.5, z: -73.9, yaw: 1.2, time: 5 });
    expect(msgToPos({ map: 'customs', t: 1 })).toBeNull();
  });
});
