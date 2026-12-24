import { describe, expect, it } from 'vitest';
import type { Task } from './api';
import { canonMap, pointsOn, questMaps, questsByMap, questsOnMap } from './mapQuests';
import { allMaps, countByMap, mapChips, onMap } from './questFilters';
import { availabilityFor, forFaction, openTaskIds } from './questAvail';
import { myQuests } from './raidPlan';

const task = (id: string, maps: string[] | undefined, x: Partial<Task> = {}): Task => ({
  id, name: `Квест ${id}`, minPlayerLevel: 1, kappaRequired: false, trader: 'Прапор', map: maps?.[0] ?? null, maps, objectives: [], requires: [], reqs: [], ...x,
} as Task);

// Общие данные для всех страниц
const TASKS: Task[] = [
  task('main', ['Таможня']),
  task('multi', ['Таможня', 'Берег', 'Завод']),
  // Карта только у необязательной цели: taskMapNames такие карты тоже кладёт в maps
  task('optional', ['Лес', 'Таможня'], { objectives: [{ id: 'o1', description: '', optional: true }] as Task['objectives'] }),
  // Варианты карт — как в старых сохранённых данных
  task('night', ['Ночной Завод']),
  task('bothFactory', ['Завод', 'Ночной Завод']),
  task('gz21', ['Эпицентр 21+']),
  task('dark', ['Лаборатория (Dark)']),
  task('any', []),
  task('oldCache', undefined, { map: 'Таможня' }),
  task('bear', ['Таможня'], { faction: 'BEAR' }),
  task('usec', ['Таможня'], { faction: 'USEC' }),
  task('done', ['Таможня']),
  task('locked', ['Таможня'], { reqs: [{ id: 'main', status: ['complete'] }] }),
  task('taken', ['Таможня']),
];
const DONE: Record<string, boolean> = { done: true, 'a:taken': true, 'o:o1': true };

describe('все потребители — одно число', () => {
  for (const faction of ['', 'BEAR', 'USEC']) {
    it(`фракция: ${faction || 'не выбрана'}`, () => {
      const openIds = openTaskIds(TASKS, DONE, faction);
      const mineTasks = forFaction(TASKS, faction);
      const avail = availabilityFor(mineTasks, DONE);
      const openList = mineTasks.filter((t) => avail[t.id].state === 'open');
      const overview = questsByMap(TASKS, openIds);
      const chips = mapChips(countByMap(openList), allMaps(TASKS), '');
      const names = allMaps(TASKS);
      expect(names).toEqual(['Берег', 'Завод', 'Лаборатория', 'Лес', 'Таможня', 'Эпицентр']);
      for (const m of names) {
        const n = questsOnMap(TASKS, openIds, m).length; // «Карты»
        expect(n, m).toBeGreaterThan(0);
        expect(myQuests(mineTasks, avail, m).length, `Рейд: ${m}`).toBe(n);
        expect(chips.find((c) => c.value === m)?.count, `Квесты, чип: ${m}`).toBe(n);
        expect(openList.filter((t) => onMap(t, m)).length, `Квесты, список: ${m}`).toBe(n);
        expect(overview.maps.find((g) => g.map === m)?.tasks.length, `Главная: ${m}`).toBe(n);
      }
    });
  }

  it('Таможня: своя фракция, необязательная цель, взятый — да; выполненный, закрытый, чужая фракция — нет', () => {
    const ids = questsOnMap(TASKS, openTaskIds(TASKS, DONE, 'BEAR'), 'Таможня').map((t) => t.id);
    expect(ids).toEqual(['main', 'multi', 'optional', 'oldCache', 'bear', 'taken']);
  });

  it('вариант карты даёт то же, что основная', () => {
    const open = openTaskIds(TASKS, DONE, '');
    for (const [v, base] of [['Ночной Завод', 'Завод'], ['Эпицентр 21+', 'Эпицентр'], ['Лаборатория (Dark)', 'Лаборатория']]) {
      expect(questsOnMap(TASKS, open, v)).toEqual(questsOnMap(TASKS, open, base));
      expect(TASKS.filter((t) => onMap(t, v))).toEqual(TASKS.filter((t) => onMap(t, base)));
    }
    expect(questsOnMap(TASKS, open, 'Завод').map((t) => t.id)).toEqual(['multi', 'night', 'bothFactory']);
  });
});

describe('questMaps / questsByMap', () => {
  it('варианты и повторы сводятся, пустые названия пропускаются', () => {
    expect(questMaps({ map: null, maps: ['Завод', 'Ночной Завод', '', 'Берег'] })).toEqual(['Завод', 'Берег']);
    expect(questMaps({ map: 'Эпицентр 21+' })).toEqual(['Эпицентр']);
    expect(canonMap('')).toBe('');
  });
  it('больше квестов — выше, при равенстве по алфавиту; без карты — отдельно', () => {
    const t = [task('1', ['Лес']), task('2', ['Берег']), task('3', ['Таможня', 'Лес']), task('4', []), task('5', ['Маяк'])];
    const g = questsByMap(t, new Set(['1', '2', '3', '4']));
    expect(g.maps.map((x) => `${x.map} ${x.tasks.length}`)).toEqual(['Лес 2', 'Берег 1', 'Таможня 1']);
    expect(g.any.map((x) => x.id)).toEqual(['4']);
  });
  it('пустая карта — пусто', () => {
    expect(questsOnMap(TASKS, new Set(['main']), '')).toEqual([]);
  });
});

describe('pointsOn — точки на схеме карты', () => {
  const p = (map: string, x: number, y?: number) => ({ map, pos: { x, z: 0, y } });
  it('точка, записанная на оба варианта, — одна; точка только варианта — тоже на схеме', () => {
    const pts = [p('day', 1), p('night', 1), p('night', 2), p('shore', 3)];
    const v = new Set(['day', 'night']);
    expect(pointsOn(pts, 'day', v)).toEqual([p('day', 1), p('night', 2)]);
    expect(pointsOn(pts, 'night', v)).toEqual([p('night', 1), p('night', 2)]);
  });
  it('этаж над этажом — разные точки', () => {
    expect(pointsOn([p('day', 1, 0), p('night', 1, 5)], 'day', new Set(['day', 'night']))).toHaveLength(2);
  });
});
