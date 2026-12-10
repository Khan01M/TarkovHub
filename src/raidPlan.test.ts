import { describe, it, expect } from 'vitest';
import {
  canonMap, mapChoices, defaultMap, decodePick, encodePick, lastRaid, myQuests, teamQuests,
  stepOnMap, storySteps, raidKit, giveList, bossRows, pct, splitObjectives,
} from './raidPlan';
import { CHAPTER_INFO, stepKey } from './story';
import { chapterKey } from './terminal';

const T = (id: string, name: string, maps: string[], map: string | null = maps[0] ?? null) => ({ id, name, map, maps });

describe('canonMap / mapChoices — карты для чипов', () => {
  it('варианты локации сводятся к одной карте', () => {
    expect(canonMap('Ночной Завод')).toBe('Завод');
    expect(canonMap('Завод (ночь)')).toBe('Завод');
    expect(canonMap('Эпицентр 21+')).toBe('Эпицентр');
    expect(canonMap('Лаборатория (Dark)')).toBe('Лаборатория');
    expect(canonMap('Таможня (заражённая)')).toBe('Таможня');
    expect(canonMap('Улицы Таркова')).toBe('Улицы Таркова');
  });
  it('по алфавиту и без повторов', () => {
    expect(mapChoices(['Таможня', 'Завод', 'Ночной Завод', 'Берег', 'Эпицентр 21+', 'Эпицентр']))
      .toEqual(['Берег', 'Завод', 'Таможня', 'Эпицентр']);
  });
});

describe('defaultMap — карта по умолчанию', () => {
  const ch = ['Берег', 'Завод', 'Таможня'];
  it('последний рейд из логов, если ручного выбора нет', () => {
    expect(defaultMap(ch, { map: 'Завод (ночь)', t: 100 }, null)).toBe('Завод');
  });
  it('ручной выбор позже рейда — он; рейд позже выбора — рейд', () => {
    expect(defaultMap(ch, { map: 'Берег', t: 100 }, { map: 'Таможня', at: 200 })).toBe('Таможня');
    expect(defaultMap(ch, { map: 'Берег', t: 300 }, { map: 'Таможня', at: 200 })).toBe('Берег');
  });
  it('неизвестные карты пропускаются, иначе первая', () => {
    expect(defaultMap(ch, { map: 'Луна', t: 300 }, { map: 'Таможня', at: 1 })).toBe('Таможня');
    expect(defaultMap(ch, null, { map: 'Марс', at: 1 })).toBe('Берег');
    expect(defaultMap([], null, null)).toBe('');
  });
  it('выбор хранится строкой и читается обратно', () => {
    expect(decodePick(encodePick({ map: 'Улицы Таркова', at: 1700000000000 }))).toEqual({ map: 'Улицы Таркова', at: 1700000000000 });
    expect(decodePick('')).toBeNull();
    expect(decodePick('abc|Берег')).toBeNull();
  });
  it('последний рейд — по времени, а не по порядку', () => {
    expect(lastRaid([{ t: 5, map: 'a' }, { t: 9, map: 'b' }, { t: 1, map: 'c' }])?.map).toBe('b');
    expect(lastRaid([])).toBeNull();
  });
});

describe('myQuests — мои квесты на карте', () => {
  const tasks = [
    T('a', 'Бета', ['Таможня']),
    T('b', 'Альфа', ['Таможня', 'Завод']),
    T('c', 'Гамма', ['Таможня']),
    T('d', 'Дельта', ['Лес']),
    T('e', 'Ещё', []),
    T('f', 'Закрытый', ['Таможня']),
    T('g', 'Готовый', ['Таможня']),
  ];
  const avail = {
    a: { state: 'open' as const }, b: { state: 'open' as const }, c: { state: 'open' as const, active: true },
    d: { state: 'open' as const }, e: { state: 'open' as const }, f: { state: 'locked' as const }, g: { state: 'done' as const },
  };
  it('только открытые квесты этой карты (и по карте цели), без закрытых и выполненных', () => {
    expect(myQuests(tasks, avail, 'Таможня').map((q) => q.task.id).sort()).toEqual(['a', 'b', 'c']);
    expect(myQuests(tasks, avail, 'Завод').map((q) => q.task.id)).toEqual(['b']);
    expect(myQuests(tasks, avail, '')).toEqual([]);
  });
  it('сначала взятые, потом открытые, внутри по названию', () => {
    const r = myQuests(tasks, avail, 'Таможня');
    expect(r.map((q) => [q.task.name, q.taken])).toEqual([['Гамма', true], ['Альфа', false], ['Бета', false]]);
  });
});

describe('teamQuests — квесты тиммейтов, «можно вместе»', () => {
  const tasks = [T('a', 'А', ['Таможня']), T('b', 'Б', ['Таможня']), T('c', 'В', ['Лес']), T('d', 'Г', ['Таможня'])];
  const me = new Set(['a:b', 'a:d', 'd']); // d у меня выполнен — уже не «взят»
  const mates = [
    { userId: 'me', name: 'Я', done: me, me: true },
    { userId: '1', name: 'Петя', done: new Set(['a:a', 'a:b', 'a:c']) },
    { userId: '2', name: 'Вася', done: new Set(['a:a', 'a:d']) },
  ];
  it('взятые у тиммейтов на этой карте; взятые и у меня — первыми', () => {
    const r = teamQuests(tasks, 'Таможня', me, mates);
    expect(r.map((q) => [q.task.id, q.mates, q.withMe])).toEqual([
      ['b', ['Петя'], true],
      ['a', ['Петя', 'Вася'], false],
      ['d', ['Вася'], false],
    ]);
  });
  it('без тиммейтов — пусто, себя не считаем', () => {
    expect(teamQuests(tasks, 'Таможня', me, [mates[0]])).toEqual([]);
  });
});

describe('stepOnMap / storySteps — шаги сюжета по названию карты', () => {
  it('название в начале шага: тире, двоеточие, запятая; без регистра', () => {
    expect(stepOnMap('Таможня — сдать Лыжнику 5 строительных материалов.', 'Таможня')).toBe(true);
    expect(stepOnMap('Берег, дом Председателя: стенограмма', 'Берег')).toBe(true);
    expect(stepOnMap('лес: забрать самописец', 'Лес')).toBe(true);
  });
  it('варианты названий: Улицы → Улицы Таркова, Эпицентр 21+ → Эпицентр', () => {
    expect(stepOnMap('Улицы — отдать Терапевту 250 000 ₽.', 'Улицы Таркова')).toBe(true);
    expect(stepOnMap('Улицы Таркова: квартира', 'Улицы Таркова')).toBe(true);
    expect(stepOnMap('Эпицентр — найти записку', 'Эпицентр 21+')).toBe(true);
  });
  it('карта в начале следующего предложения с двоеточием тоже считается', () => {
    expect(stepOnMap('Лес: починить оборудование. Маяк: прочитать записку.', 'Маяк')).toBe(true);
  });
  it('не путает «Лес» с «Лесу» и упоминание в середине', () => {
    expect(stepOnMap('Найти обломки на Лесу и расспросить торговцев.', 'Лес')).toBe(false);
    expect(stepOnMap('Лесной кордон — ...', 'Лес')).toBe(false);
    expect(stepOnMap('Прочитать документы в Лаборатории и на Заводе.', 'Завод')).toBe(false);
  });
  const chapters = [{ slug: 'x', name: 'X' }, { slug: 'y', name: 'Y' }];
  const info: any = {
    x: { ru: 'Икс', kind: 'main', start: '', reward: '', steps: ['Таможня — раз', 'Лес — два', 'Таможня: три'] },
    y: { kind: 'side', start: '', reward: '', steps: ['Таможня — четыре'] },
  };
  it('неотмеченные шаги незавершённых глав', () => {
    const r = storySteps({ [stepKey('x', 0)]: true }, 'Таможня', chapters, info);
    expect(r.map((s) => [s.slug, s.index, s.chapter])).toEqual([['x', 2, 'Икс'], ['y', 0, 'Y']]);
    expect(storySteps({ [chapterKey('x')]: true }, 'Таможня', chapters, info).map((s) => s.slug)).toEqual(['y']);
  });
  it('реальные главы: на Таможне есть шаги «Тура»', () => {
    const r = storySteps({}, 'Таможня');
    expect(r.some((s) => s.slug === 'tour' && CHAPTER_INFO.tour.steps[s.index].startsWith('Таможня'))).toBe(true);
  });
});

describe('raidKit / giveList — что взять с собой', () => {
  const o = (id: string, maps: string[], extra: any = {}) => ({ id, maps, keys: [], plant: [], ...extra });
  const tasks = [
    { id: 't1', name: 'Q1', map: 'cus', objectives: [
      o('o1', ['cus'], { keys: [['k1', 'k1b']], plant: ['wifi'], count: 2 }),
      o('o2', ['woods'], { plant: ['far'] }),
      o('o3', [], { marker: 'ms2000' }),
      o('o4', ['cus'], { plant: ['done-item'] }),
    ] },
    { id: 't2', name: 'Q2', map: 'cus', objectives: [o('o5', ['cus'], { keys: [['k1']], plant: ['wifi'] })] },
  ];
  it('ключи без повторов, закладки и маркеры суммой; чужая карта и выполненные цели — нет', () => {
    const k = raidKit(tasks, new Set(['cus']), { 'o:o4': true });
    expect(k.keys).toEqual([{ id: 'k1', alts: ['k1b'], tasks: ['Q1', 'Q2'] }]);
    expect(k.items).toEqual([
      { id: 'wifi', n: 3, kind: 'plant', tasks: ['Q1', 'Q2'] },
      { id: 'ms2000', n: 1, kind: 'marker', tasks: ['Q1'] },
    ]);
  });
  it('сдать: сначала найденное в рейде, выполненные цели пропускаются', () => {
    const g = giveList([{ id: 't', name: 'Q', objectives: [
      { id: 'a', description: 'Сдать болты', give: { items: ['x'], count: 3, fir: false } },
      { id: 'b', description: 'Сдать флешку', give: { items: ['y'], count: 1, fir: true } },
      { id: 'c', description: 'Убить', give: undefined },
      { id: 'd', description: 'Сдать уже', give: { items: ['z'], count: 1, fir: true } },
    ] }], { 'o:d': true });
    expect(g.map((r) => [r.text, r.fir])).toEqual([['Сдать флешку', true], ['Сдать болты', false]]);
  });
});

describe('bossRows — боссы карты', () => {
  it('повторы сливаются, по убыванию шанса', () => {
    const r = bossRows([
      { name: 'Решала', normalizedName: 'reshala', spawnChance: 0.3, spawnLocations: [{ name: 'Общаги', chance: 0.5 }], escorts: [{ name: 'Охрана', count: 4 }] },
      { name: 'Решала', normalizedName: 'reshala', spawnChance: 0.4, spawnLocations: [{ name: 'Новая заправка', chance: 0.7 }, { name: 'Общаги', chance: 0.2 }, { name: 'GateTowerRight', chance: 0.9 }], escorts: [] },
      { name: 'Культисты', normalizedName: 'cultist', spawnChance: 0.2, spawnLocations: [], escorts: [] },
    ]);
    expect(r.map((b) => [b.name, b.chance])).toEqual([['Решала', 0.4], ['Культисты', 0.2]]);
    expect(r[0].places).toEqual([{ name: 'Новая заправка', chance: 0.7 }, { name: 'Общаги', chance: 0.5 }]);
    expect(r[0].escorts).toEqual([{ name: 'Охрана', count: 4 }]);
    expect(pct(0.355)).toBe('36%');
  });
});

describe('splitObjectives — цели этой карты', () => {
  const objs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  it('цели других карт считаются отдельно, цели без карт — здесь', () => {
    const r = splitObjectives(objs, { a: ['cus'], b: ['woods'], c: [], d: ['woods', 'cus'] }, new Set(['cus']));
    expect(r.here.map((o) => o.id)).toEqual(['a', 'c', 'd']);
    expect(r.other).toBe(1);
  });
  it('пока данных нет — все цели здесь', () => {
    expect(splitObjectives(objs, null, new Set(['cus']))).toEqual({ here: objs, other: 0 });
  });
});
