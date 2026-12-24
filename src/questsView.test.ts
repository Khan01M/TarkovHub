import { describe, expect, it } from 'vitest';
import type { Task } from './api';
import { availabilityFor, forFaction } from './questAvail';
import { holdId, listInexact, matchQuest, NO_HELD, outsideFilters, PAGE, portion, questNorm, runs, statusNote, syncHeld } from './questsView';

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

const task = (id: string, name: string, o: Partial<Task> = {}): Task => ({
  id, name, minPlayerLevel: 1, kappaRequired: false, trader: 'Прапор', map: null, maps: [], objectives: [], requires: [], reqs: [], loyalty: 1, traderReqs: [], ...o,
});
const goal = (description: string) => [{ id: 'o1', description }] as unknown as Task['objectives'];

describe('поиск по всем квестам', () => {
  const all = [
    task('done', 'Груз Х'),
    task('open', 'Дебют', { objectives: goal('Передать груз Прапору') }),
    task('lock', 'Груз на берегу', { minPlayerLevel: 15, reqs: [{ id: 'open', status: ['complete'] }] }),
    task('bear', 'Груз медведя', { faction: 'BEAR' }),
    task('gate', 'Пачка: груз', { gate: { v: 'v', n: 3 } }),
    task('gate0', 'Начало', { gate: { v: 'v', n: 1 } }),
  ];
  const done = { done: true };
  const mine = forFaction(all, 'USEC');
  const avail = availabilityFor(mine, done);
  const shown = (nq: string) => mine.filter((t) => avail[t.id].state === 'open' && matchQuest(t, nq));
  const note = (id: string) => statusNote(all.find((t) => t.id === id)!, avail[id], 'USEC');

  it('находит выполненный, закрытый и чужой фракции; уже показанные не повторяет', () => {
    expect(shown('груз').map((t) => t.id)).toEqual(['open']);
    expect(outsideFilters(all, shown('груз'), 'груз').map((t) => t.id).sort()).toEqual(['bear', 'done', 'gate', 'lock']);
  });
  it('«х» кириллицей и латиницей — одно и то же', () => {
    for (const q of ['груз x', 'Груз Х']) {
      expect(matchQuest(task('a', 'Груз Х'), questNorm(q))).toBe(true);
      expect(matchQuest(task('b', 'Груз X. Часть 3'), questNorm(q))).toBe(true);
    }
  });
  it('совпадения в названии — раньше совпадений в целях', () => {
    expect(outsideFilters(all, [], 'груз').pop()!.id).toBe('open');
  });
  it('пустой ввод: список прежний, лишнего блока нет', () => {
    expect(shown('').map((t) => t.id)).toEqual(['open', 'gate0']);
    expect(outsideFilters(all, shown(''), '')).toEqual([]);
  });
  it('подписи: выполнен, закрыт с причиной, чужая фракция, открытый — без подписи', () => {
    expect(note('done')).toBe('выполнен');
    expect(note('lock')).toBe('закрыт: нужен 15 ур. ЧВК и ещё условий: 1');
    expect(note('gate')).toBe('закрыт: нужно выполнить ещё 2 кв. из текущей пачки у торговца Прапор');
    expect(note('bear')).toBe('закрыт: нужно играть за BEAR');
    expect(note('open')).toBe('');
  });
  it('фракция не выбрана — квест фракции как обычный', () => {
    expect(statusNote(all[3], availabilityFor(all, done).bear, '')).toBe('');
  });
});

describe('portion — первая порция списка', () => {
  const many = Array.from({ length: 120 }, (_, i) => ({ id: `q${i}`, name: `Квест ${i}` }));
  it('короткий список — целиком, длинный — первые limit', () => {
    expect(portion(many.slice(0, 50), PAGE, '', null)).toHaveLength(50);
    expect(portion(many, PAGE, '', null).map((t) => t.id)).toEqual(many.slice(0, PAGE).map((t) => t.id));
    expect(portion(many, 2 * PAGE, '', null)).toHaveLength(100);
    expect(portion(many, 3 * PAGE, '', null)).toHaveLength(120);
  });
  it('квест с названием ровно как запрос не теряется за порцией', () => {
    const r = portion(many, PAGE, questNorm('Квест 99'), null);
    expect(r).toHaveLength(PAGE + 1);
    expect(r[PAGE].id).toBe('q99');
  });
  it('раскрытый квест остаётся на экране', () => {
    expect(portion(many, PAGE, '', 'q70')[PAGE].id).toBe('q70');
  });
});

describe('runs — ступени пути', () => {
  it('соседние с одним ключом вместе, порядок прежний', () => {
    expect(runs([1, 1, 2, 3, 3], String).map((r) => [r.key, r.items.length])).toEqual([['1', 2], ['2', 1], ['3', 2]]);
    expect(runs([], String)).toEqual([]);
  });
});

describe('listInexact', () => {
  const tasks = [{ id: 'q1' }];
  it('без отметок список неточный; отметка цели или лояльности уровня не заменяет', () => {
    expect(listInexact(tasks, {})).toBe(true);
    expect(listInexact(tasks, { 'o:x': true, 'll:Прапор:2': true })).toBe(true);
  });
  it('уровень, выполненный, взятый или проваленный квест — плашки нет', () => {
    for (const k of ['lvl:5', 'q1', 'a:q1', 'f:q1']) expect(listInexact(tasks, { [k]: true })).toBe(false);
  });
});
