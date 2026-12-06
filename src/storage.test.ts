import { describe, expect, it } from 'vitest';
import { flag, json, memoryStore, num, readKey, str, writeKey } from './storage';

describe('storage', () => {
  it('пустая строка — это значение, а не «нет значения»', () => {
    const s = memoryStore();
    s.setItem('k', '');
    expect(readKey(s, 'k', 'init', str)).toBe('');
    expect(readKey(s, 'нет', 'init', str)).toBe('init');
  });

  it('повреждённое значение даёт начальное', () => {
    const s = memoryStore();
    s.setItem('j', '{bad');
    expect(readKey(s, 'j', [1], json((x): x is number[] => Array.isArray(x)))).toEqual([1]);
    s.setItem('n', 'abc');
    expect(readKey(s, 'n', 5, num)).toBe(5);
    s.setItem('f', 'yes');
    expect(readKey(s, 'f', false, flag)).toBe(false);
  });

  it('недоступное хранилище не роняет чтение и запись', () => {
    const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); } };
    expect(readKey(broken, 'k', 'init', str)).toBe('init');
    expect(() => writeKey(broken, 'k', 'v', 'init', str)).not.toThrow();
    expect(readKey(null, 'k', 7, num)).toBe(7);
  });

  it('значение, равное начальному, удаляется из хранилища', () => {
    const s = memoryStore();
    writeKey(s, 'k', 'v', 'init', str);
    expect(s.getItem('k')).toBe('v');
    writeKey(s, 'k', 'init', 'init', str);
    expect(s.getItem('k')).toBeNull();
    writeKey(s, 'b', true, false, flag);
    expect(s.getItem('b')).toBe('1');
    writeKey(s, 'b', false, false, flag);
    expect(s.getItem('b')).toBeNull();
  });
});
