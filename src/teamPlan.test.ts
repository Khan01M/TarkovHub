import { describe, expect, it } from 'vitest';
import { groupByMap, hasLevel, hasQuestMarks, marksSig, pickMates, taskMaps, teamPlan, type PlanTask } from './teamPlan';

const s = (...keys: string[]) => new Set(keys);
const maps = { customs: 'Таможня', woods: 'Лес' };
const t = (id: string, ...ms: string[]): PlanTask => ({ id, name: 'Квест ' + id, objectives: [{ optional: false, maps: ms }] });
const tasks = [t('q1', 'customs'), t('q2', 'customs'), t('q3', 'woods'), t('q4'), t('q5', 'customs', 'woods')];

describe('taskMaps', () => {
  it('только обязательные цели и известные карты, без повторов', () => {
    const x: PlanTask = { id: 'x', name: 'x', objectives: [
      { optional: false, maps: ['customs', 'customs', 'lab'] }, { optional: true, maps: ['woods'] }] };
    expect(taskMaps(x, maps)).toEqual(['customs']);
  });
});

describe('groupByMap', () => {
  it('больше квестов — выше, «Любая карта» в конце, квест на двух картах — в обеих', () => {
    const g = groupByMap(tasks, s('q1', 'q3', 'q4', 'q5'), maps);
    expect(g.map((x) => [x.name, x.tasks.length])).toEqual([['Лес', 2], ['Таможня', 2], ['Любая карта', 1]]);
    expect(g[2].mapId).toBe('');
  });
  it('пусто — пустой список', () => {
    expect(groupByMap(tasks, s(), maps)).toEqual([]);
  });
});

describe('teamPlan', () => {
  const me = s('a:q1', 'a:q2', 'a:q3');
  it('главное — взятые у меня и у всех выбранных', () => {
    const p = teamPlan(tasks, me, [s('a:q1', 'a:q3'), s('a:q1')], null, maps);
    expect(p.togetherCount).toBe(1);
    expect(p.together.map((g) => g.name)).toEqual(['Таможня']);
  });
  it('вторично — открытые у меня, не выполненные и не проваленные ни у кого из выбранных, без уже общих', () => {
    const open = s('q1', 'q2', 'q3', 'q4', 'q5');
    const p = teamPlan(tasks, me, [s('a:q1', 'q2', 'f:q4')], open, maps);
    expect(p.togetherCount).toBe(1);
    expect(p.laterCount).toBe(2); // q3 и q5; q1 — уже общий, q2 выполнен, q4 провален у тиммейта
    expect(p.later.map((g) => [g.name, g.tasks.map((x) => x.id)])).toEqual([['Лес', ['q3', 'q5']], ['Таможня', ['q5']]]);
  });
  it('без тиммейтов — пусто', () => {
    const p = teamPlan(tasks, me, [], s('q1'), maps);
    expect(p.togetherCount + p.laterCount).toBe(0);
  });
  it('открытые ещё не посчитаны — вторичного списка нет', () => {
    expect(teamPlan(tasks, me, [s()], null, maps).laterCount).toBe(0);
  });
});

describe('hasQuestMarks / hasLevel', () => {
  it('отметки квестов — выполненные или взятые; служебные не считаются', () => {
    expect(hasQuestMarks(s('lvl:20', 't:pass'), ['q1'])).toBe(false);
    expect(hasQuestMarks(s('a:q1'), ['q1'])).toBe(true);
    expect(hasQuestMarks(s('q1'), ['q1'])).toBe(true);
  });
  it('уровень — отметка lvl:', () => {
    expect(hasLevel(s('q1', 'lvl:15'))).toBe(true);
    expect(hasLevel(s('q1', 'll:Прапор:2'))).toBe(false);
  });
});

describe('pickMates', () => {
  const mates = [{ userId: 'a' }, { userId: 'b' }, { userId: 'c' }];
  it('выбранные из сохранённой строки', () => {
    expect(pickMates('b,zz', mates).map((m) => m.userId)).toEqual(['b']);
  });
  it('никто не выбран (или выбранных нет в команде) — все', () => {
    expect(pickMates('', mates)).toHaveLength(3);
    expect(pickMates('zz', mates)).toHaveLength(3);
  });
});

describe('marksSig', () => {
  it('не зависит от порядка и от объекта', () => {
    expect(marksSig(s('a', 'b', 'c'))).toBe(marksSig(['c', 'a', 'b']));
  });
  it('меняется при добавлении и замене', () => {
    expect(marksSig(s('a', 'b'))).not.toBe(marksSig(s('a', 'b', 'c')));
    expect(marksSig(s('a:q1'))).not.toBe(marksSig(s('q1')));
  });
});
