import { describe, expect, it } from 'vitest';
import { holdId, NO_HELD, syncHeld } from './questsView';

describe('holdId / syncHeld', () => {
  it('копит отмеченные при тех же фильтрах', () => {
    let h = holdId(NO_HELD, 'open|', 'q1', false);
    h = holdId(h, 'open|', 'q2', true);
    expect([...syncHeld(h, 'open|').ids]).toEqual([['q1', false], ['q2', true]]);
  });
  it('повторная отметка не меняет запомненное «взят»', () => {
    let h = holdId(NO_HELD, 'k', 'q1', true);
    h = holdId(h, 'k', 'q1', false);
    expect(h.ids.get('q1')).toBe(true);
  });
  it('смена фильтров сбрасывает', () => {
    let h = holdId(NO_HELD, 'open|', 'q1', false);
    expect(syncHeld(h, 'all|')).toBe(NO_HELD);
    h = holdId(h, 'all|', 'q2', false);
    expect([...h.ids.keys()]).toEqual(['q2']);
  });
  it('«Открытые → Все → Открытые»: прежние отметки не воскресают', () => {
    let h = holdId(NO_HELD, 'open|', 'q1', false);
    h = syncHeld(h, 'all|'); // ушли на «Все»
    h = syncHeld(h, 'open|'); // вернулись
    expect(h.ids.size).toBe(0);
  });
  it('без отметок и при тех же фильтрах возвращает то же состояние (без лишних перерисовок)', () => {
    const h = holdId(NO_HELD, 'k', 'q1', false);
    expect(syncHeld(h, 'k')).toBe(h);
    expect(syncHeld(NO_HELD, 'k')).toBe(NO_HELD);
  });
  it('не меняет прежнее состояние', () => {
    const h1 = holdId(NO_HELD, 'k', 'q1', false);
    holdId(h1, 'k', 'q2', false);
    expect([...h1.ids.keys()]).toEqual(['q1']);
    expect(NO_HELD.ids.size).toBe(0);
  });
});
