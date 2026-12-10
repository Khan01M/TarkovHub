import { describe, expect, it } from 'vitest';
import { STORY_CHAPTERS } from './guides';
import { CHAPTER_INFO, stepKey, stepToggleChanges, stepsDoneCount } from './story';
import { doneChanges, storyNow } from './storyNow';
import { chapterKey } from './terminal';

const marks = (...keys: string[]) => Object.fromEntries(keys.map((k) => [k, true])) as Record<string, boolean>;
const apply = (done: Record<string, boolean>, ch: Record<string, boolean>) => {
  const out = { ...done };
  for (const [k, v] of Object.entries(ch)) { if (v) out[k] = true; else delete out[k]; }
  return out;
};
const steps = (slug: string, n = CHAPTER_INFO[slug].steps.length) => Array.from({ length: n }, (_, i) => stepKey(slug, i));
const ch = chapterKey;
const linear = ['tour', 'falling-skies', 'the-ticket'];

describe('stepToggleChanges — как чекбокс шага в «Сюжете»', () => {
  it('обычный шаг ставится и снимается', () => {
    expect(stepToggleChanges({}, 'tour', 0)).toEqual({ [stepKey('tour', 0)]: true });
    expect(stepToggleChanges(marks(stepKey('tour', 0)), 'tour', 0)).toEqual({ [stepKey('tour', 0)]: false });
  });

  it('последний неотмеченный шаг засчитывает главу', () => {
    const n = CHAPTER_INFO.tour.steps.length;
    const d = marks(...steps('tour', n - 1));
    expect(stepToggleChanges(d, 'tour', n - 1)).toEqual({ [stepKey('tour', n - 1)]: true, [ch('tour')]: true });
  });

  it('глава уже пройдена — главу не трогаем', () => {
    const n = CHAPTER_INFO.tour.steps.length;
    const d = marks(...steps('tour', n - 1), ch('tour'));
    expect(stepToggleChanges(d, 'tour', n - 1)).toEqual({ [stepKey('tour', n - 1)]: true });
  });

  it('stepsDoneCount считает и Set', () => {
    expect(stepsDoneCount(new Set([stepKey('tour', 0), stepKey('tour', 3)]), 'tour')).toBe(2);
    expect(stepsDoneCount({}, 'нет-такой')).toBe(0);
  });
});

describe('storyNow — текущая глава и следующий шаг', () => {
  it('ничего не отмечено — «начните с Тура», первый шаг', () => {
    const n = storyNow({});
    expect(n.state).toBe('start');
    if (n.state === 'done') return;
    expect(n.slug).toBe('tour');
    expect(n.title).toBe('Тур');
    expect(n.en).toBe('Tour');
    expect(n.next).toEqual({ i: 0, text: CHAPTER_INFO.tour.steps[0] });
    expect(n.stepsDone).toBe(0);
    expect(n.stepsTotal).toBe(CHAPTER_INFO.tour.steps.length);
    expect(n.inWork).toBe(0);
    expect(n.parallel).toBe(false);
  });

  it('следующий шаг — первый неотмеченный, даже если дальше есть отметки', () => {
    const n = storyNow(marks(stepKey('tour', 0), stepKey('tour', 2)));
    expect(n.state).toBe('progress');
    if (n.state === 'done') return;
    expect(n.next?.i).toBe(1);
    expect(n.stepsDone).toBe(2);
  });

  it('тур пройден — текущая «Небеса в огне»', () => {
    const n = storyNow(marks(ch('tour')));
    if (n.state === 'done') throw new Error('ждали главу');
    expect(n.state).toBe('progress');
    expect(n.slug).toBe('falling-skies');
    expect(n.title).toBe('Небеса в огне');
    expect(n.chaptersDone).toBe(1);
  });

  it('все шаги отмечены, а глава нет — next null, «Сделано» засчитывает главу', () => {
    const d = marks(...steps('tour'));
    const n = storyNow(d);
    if (n.state === 'done') throw new Error('ждали главу');
    expect(n.slug).toBe('tour');
    expect(n.next).toBeNull();
    expect(doneChanges(d, n)).toEqual({ [ch('tour')]: true });
  });

  it('«Сделано» на последнем шаге засчитывает главу и переходит к следующей', () => {
    let d = marks(...steps('tour', CHAPTER_INFO.tour.steps.length - 1));
    const n = storyNow(d);
    d = apply(d, doneChanges(d, n)!);
    expect(d[ch('tour')]).toBe(true);
    const n2 = storyNow(d);
    if (n2.state === 'done') throw new Error('ждали главу');
    expect(n2.slug).toBe('falling-skies');
  });

  it('параллельная часть: текущая — первая неотмеченная после The Ticket, начатые другие — «в работе»', () => {
    const side = STORY_CHAPTERS.slice(3).map((c) => c.slug);
    const d = marks(...linear.map(ch), stepKey(side[2], 0), stepKey(side[4], 1), ch(side[1]));
    const n = storyNow(d);
    if (n.state === 'done') throw new Error('ждали главу');
    expect(n.slug).toBe(side[0]);
    expect(n.parallel).toBe(true);
    expect(n.inWork).toBe(2);
  });

  it('пройденная глава с отметками шагов в «в работе» не считается, текущая тоже', () => {
    const d = marks(stepKey('tour', 0), ch('falling-skies'), stepKey('falling-skies', 0), stepKey('the-ticket', 1));
    const n = storyNow(d);
    if (n.state === 'done') throw new Error('ждали главу');
    expect(n.slug).toBe('tour');
    expect(n.inWork).toBe(1);
  });

  it('начат только шаг другой главы — уже не «старт»', () => {
    const n = storyNow(marks(stepKey('batya', 0)));
    expect(n.state).toBe('progress');
  });

  it('все главы пройдены — done, «Сделано» ничего не меняет', () => {
    const d = marks(...STORY_CHAPTERS.map((c) => ch(c.slug)));
    const n = storyNow(d);
    expect(n).toEqual({ state: 'done', total: STORY_CHAPTERS.length });
    expect(doneChanges(d, n)).toBeNull();
  });

  it('работает с Set (отметки из useTeam)', () => {
    const n = storyNow(new Set([ch('tour'), stepKey('falling-skies', 0)]));
    if (n.state === 'done') throw new Error('ждали главу');
    expect(n.slug).toBe('falling-skies');
    expect(n.next?.i).toBe(1);
  });
});
