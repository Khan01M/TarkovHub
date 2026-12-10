import { describe, expect, it } from 'vitest';
import { activeFilters, allMaps, ANY_MAP, countByMap, doneByFriends, friendsDoneText, mapChips, onMap, QuestFilterState, questMaps, validMap } from './questFilters';
import { taskMapNames } from './api';

const base: QuestFilterState = { q: '', map: '', kappa: false, hideDone: false, trader: '', together: false, onlyOpen: true, byLoyalty: false };
const ids = (f: Partial<QuestFilterState>) => activeFilters({ ...base, ...f }).map((x) => x.id);
const panel = (f: Partial<QuestFilterState>) => activeFilters({ ...base, ...f }).filter((x) => x.panel).map((x) => x.id);

describe('activeFilters', () => {
  it('ничего не выбрано — фильтров нет', () => {
    expect(ids({})).toEqual([]);
    expect(ids({ q: '   ' })).toEqual([]);
  });

  it('карта и Каппа — в блоке фильтров во «Всех квестах»', () => {
    expect(panel({ map: 'Берег', kappa: true, onlyOpen: false })).toEqual(['map', 'kappa']);
  });

  it('карта: в «открытых» — фильтр, но чип сверху, не в блоке; «Любая карта» — своей подписью', () => {
    expect(ids({ map: 'Берег' })).toEqual(['map']);
    expect(panel({ map: 'Берег', kappa: true })).toEqual(['kappa']);
    expect(activeFilters({ ...base, map: ANY_MAP })[0].label).toBe('Любая карта');
  });

  it('«Скрыть выполненные» считается только во «Всех квестах»', () => {
    expect(ids({ hideDone: true, onlyOpen: true })).toEqual([]);
    expect(panel({ hideDone: true, onlyOpen: false })).toEqual(['hideDone']);
  });

  it('торговец: в «открытых» — фильтр, но не в блоке; «по лояльности» — не фильтр', () => {
    expect(ids({ trader: 'Прапор' })).toEqual(['trader']);
    expect(panel({ trader: 'Прапор' })).toEqual([]);
    expect(panel({ trader: 'Прапор', onlyOpen: false })).toEqual(['trader']);
    expect(ids({ trader: 'Прапор', onlyOpen: false, byLoyalty: true })).toEqual([]);
  });

  it('поиск и «вместе с» — активные, но не в счётчике блока', () => {
    const r = activeFilters({ ...base, q: ' ключ ', together: true });
    expect(r.map((x) => x.id)).toEqual(['q', 'together']);
    expect(r.every((x) => !x.panel)).toBe(true);
    expect(r[0].label).toBe('«ключ»');
  });
});

const q = (map: string | null, maps?: string[]) => ({ map, maps });

describe('фильтр по локациям', () => {
  it('onMap: все, конкретная карта (основная или из целей), любая карта', () => {
    const shore = q('Берег', ['Берег']);
    const multi = q(null, ['Таможня', 'Развязка']);
    const none = q(null, []);
    expect([shore, multi, none].every((t) => onMap(t, ''))).toBe(true);
    expect(onMap(multi, 'Развязка')).toBe(true);
    expect(onMap(multi, 'Берег')).toBe(false);
    expect(onMap(none, ANY_MAP)).toBe(true);
    expect(onMap(multi, ANY_MAP)).toBe(false);
  });

  it('старый кэш без maps — берём основную карту', () => {
    expect(questMaps(q('Лес'))).toEqual(['Лес']);
    expect(questMaps(q(null))).toEqual([]);
    expect(onMap(q('Лес'), 'Лес')).toBe(true);
  });

  it('allMaps — без дублей, по алфавиту; validMap — пропавшая карта = «Все»', () => {
    const maps = allMaps([q('Таможня', ['Таможня', 'Берег']), q(null, ['Берег']), q(null, [])]);
    expect(maps).toEqual(['Берег', 'Таможня']);
    expect(validMap('Берег', maps)).toBe('Берег');
    expect(validMap('Старая карта', maps)).toBe('');
    expect(validMap(ANY_MAP, maps)).toBe(ANY_MAP);
    expect(validMap('', maps)).toBe('');
  });

  it('countByMap и mapChips: по алфавиту, нули скрыты кроме выбранной, «Любая карта» в конце', () => {
    const c = countByMap([q(null, ['Таможня', 'Берег']), q('Берег', ['Берег']), q(null, [])]);
    expect(c.byMap.get('Берег')).toBe(2);
    expect(c.any).toBe(1);
    const maps = ['Берег', 'Лес', 'Таможня'];
    expect(mapChips(c, maps, '').map((x) => `${x.label} ${x.count}`)).toEqual(['Берег 2', 'Таможня 1', 'Любая карта 1']);
    expect(mapChips(c, maps, 'Лес').map((x) => x.value)).toEqual(['Берег', 'Лес', 'Таможня', ANY_MAP]);
    const noAny = countByMap([q('Лес', ['Лес'])]);
    expect(mapChips(noAny, maps, '').map((x) => x.value)).toEqual(['Лес']);
    expect(mapChips(noAny, maps, ANY_MAP).map((x) => x.value)).toEqual(['Лес', ANY_MAP]);
  });
});

describe('taskMapNames — локации квеста из данных tarkov.dev', () => {
  const ru = {
    'shore Name': 'Берег', 'customs Name': 'Таможня',
    '55f2d3fd4bdc2d5f408b4567 Name': 'Завод', '59fc81d786f774390775787e Name': 'Ночной Завод',
    '653e6760052c01c1c805532f Name': 'Эпицентр', '65b8d6f5cdde2479cb2a3125 Name': 'Эпицентр 21+',
  };
  it('основная карта и карты целей, без дублей, без перевода — пропуск', () => {
    const t = { map: 'shore', objectives: [{ maps: ['shore', 'customs'] }, { maps: [] }, { maps: null }, { maps: ['unknown'] }] };
    expect(taskMapNames(t, ru)).toEqual(['Берег', 'Таможня']);
    expect(taskMapNames({ map: null, objectives: [] }, ru)).toEqual([]);
  });
  it('принимает и объекты { id }', () => {
    expect(taskMapNames({ map: null, objectives: [{ maps: [{ id: 'customs' }] }] }, ru)).toEqual(['Таможня']);
  });
  it('ночной Завод и Эпицентр 21+ сливаются с основной локацией', () => {
    const t = { map: '653e6760052c01c1c805532f', objectives: [
      { maps: ['653e6760052c01c1c805532f', '65b8d6f5cdde2479cb2a3125'] },
      { maps: ['55f2d3fd4bdc2d5f408b4567', '59fc81d786f774390775787e'] },
    ] };
    expect(taskMapNames(t, ru)).toEqual(['Эпицентр', 'Завод']);
  });
  it('«Ground Zero Обучение» сводится к Эпицентру — и вместе с ним, и когда он один', () => {
    const r = { ...ru, '68236e8153654e8c1200798a Name': 'Ground Zero Обучение' };
    expect(taskMapNames({ map: null, objectives: [{ maps: ['68236e8153654e8c1200798a'] }] }, r)).toEqual(['Эпицентр']);
    expect(taskMapNames({ map: null, objectives: [{ maps: ['68236e8153654e8c1200798a', '653e6760052c01c1c805532f', 'shore'] }] }, r)).toEqual(['Эпицентр', 'Берег']);
  });
});

describe('«Выполнили друзья»', () => {
  it('в блоке фильтров и в счётчике — в обоих режимах', () => {
    expect(panel({ friendsDone: true })).toEqual(['friendsDone']);
    expect(panel({ friendsDone: true, onlyOpen: false, kappa: true })).toEqual(['kappa', 'friendsDone']);
    expect(activeFilters({ ...base, friendsDone: true })[0].label).toBe('Выполнили друзья');
    expect(ids({ friendsDone: false })).toEqual([]);
  });

  it('отбор: у меня не выполнено, у кого-то из команды выполнено', () => {
    const mates = [{ done: new Set(['q1', 'q2']) }, { done: new Set(['q3']) }];
    const mine = { q2: true, 'a:q4': true, 'o:q1': true };
    expect([...doneByFriends(['q1', 'q2', 'q3', 'q4', 'q5'], mine, mates)]).toEqual(['q1', 'q3']);
  });

  it('отметки «взят»/цели товарища не считаются выполнением; без команды — пусто', () => {
    expect([...doneByFriends(['q1'], {}, [{ done: new Set(['a:q1', 'o:x']) }])]).toEqual([]);
    expect(doneByFriends(['q1', 'q2'], {}, []).size).toBe(0);
  });

  it('квест не из списка (другая фракция, другой режим) не попадает', () => {
    expect([...doneByFriends(['q1'], {}, [{ done: new Set(['q1', 'q9']) }])]).toEqual(['q1']);
  });

  it('подпись плашки: одно имя, «и ещё N», пусто', () => {
    expect(friendsDoneText(['Аня'])).toBe('выполнил: Аня');
    expect(friendsDoneText(['Аня', 'Боря', 'Вова'])).toBe('выполнили: Аня и ещё 2');
    expect(friendsDoneText(['Аня', 'Боря', 'Вова'], 2)).toBe('выполнили: Аня, Боря и ещё 1');
    expect(friendsDoneText(['Аня', 'Боря'], 5)).toBe('выполнили: Аня, Боря');
    expect(friendsDoneText([])).toBe('');
  });
});
