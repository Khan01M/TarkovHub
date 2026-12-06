import { describe, expect, it } from 'vitest';
import { isTaken, parsePicked, takenByAll, togglePicked } from './together';

const s = (...keys: string[]) => new Set(keys);

describe('isTaken', () => {
  it('взят — есть «a:», нет выполнения', () => {
    expect(isTaken(s('a:q1'), 'q1')).toBe(true);
    expect(isTaken(s('q1'), 'q1')).toBe(false);
    expect(isTaken(s(), 'q1')).toBe(false);
  });
  it('выполненный с забытой «a:» взятым не считается', () => {
    expect(isTaken(s('a:q1', 'q1'), 'q1')).toBe(false);
  });
});

describe('takenByAll', () => {
  const ids = ['q1', 'q2', 'q3', 'q4'];
  it('только квесты, взятые у меня и у тиммейта', () => {
    const me = s('a:q1', 'a:q2', 'a:q4', 'q3');
    const mate = s('a:q1', 'a:q3', 'a:q4', 'q4');
    expect([...takenByAll(ids, me, [mate])]).toEqual(['q1']);
  });
  it('несколько тиммейтов — квест взят у всех', () => {
    const me = s('a:q1', 'a:q2');
    expect([...takenByAll(ids, me, [s('a:q1', 'a:q2'), s('a:q2')])]).toEqual(['q2']);
  });
  it('без тиммейтов — пусто, а не «все мои взятые»', () => {
    expect(takenByAll(ids, s('a:q1'), []).size).toBe(0);
  });
  it('квесты вне списка (другая фракция) не попадают', () => {
    expect([...takenByAll(['q1'], s('a:q1', 'a:q9'), [s('a:q1', 'a:q9')])]).toEqual(['q1']);
  });
});

describe('выбор тиммейтов', () => {
  const mates = ['u1', 'u2'];
  it('ушедшие из команды и мусор отбрасываются, дубли тоже', () => {
    expect(parsePicked('u1,gone,,u1, u2', mates)).toEqual(['u1', 'u2']);
    expect(parsePicked('', mates)).toEqual([]);
  });
  it('переключение добавляет и убирает', () => {
    expect(togglePicked('', 'u1', mates)).toBe('u1');
    expect(togglePicked('u1', 'u2', mates)).toBe('u1,u2');
    expect(togglePicked('u1,u2', 'u1', mates)).toBe('u2');
    expect(togglePicked('gone', 'u2', mates)).toBe('u2');
  });
});
