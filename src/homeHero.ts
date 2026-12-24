// Кому что показать на Главной и какая новость стоит в её строке. Без React — правила проверяет homeHero.test.ts.
import { countdown, fmtDate, relDay, sortEvents, sortPatches, sortUpcoming, type NewsFile } from './news';
import { doneQuestCount } from './viewState';

type Marks = Record<string, boolean | undefined>;

/** wait — отметки ещё не загружены; novice — новичок (приветствие); empty — квесты не отмечены (плашка); player — отметки есть */
export type HomeVisitor = 'wait' | 'novice' | 'empty' | 'player';

export function homeVisitor({ ready, userId, done }: { ready: boolean; userId?: string; done: Marks }): HomeVisitor {
  if (!ready) return 'wait';
  // Уровень новичок ставит прямо здесь — приветствие от этого не пропадает
  const keys = Object.keys(done).filter((k) => done[k] && !k.startsWith('lvl:'));
  if (!keys.length && !userId) return 'novice';
  const quests = doneQuestCount(done) > 0 || keys.some((k) => k.startsWith('a:') || k.startsWith('f:'));
  return quests ? 'player' : 'empty';
}

export type NewsLine = { tag: string; title: string; when: string; draft?: boolean };

/** Одна новость для Главной: что идёт сейчас → что скоро → анонс → последний патч */
export function newsLine(n: NewsFile | null, now: number): NewsLine | null {
  if (!n) return null;
  const events = sortEvents(n.events, now);
  const live = events.find((e) => e.state === 'live');
  if (live) return { tag: 'Идёт сейчас', title: live.title, when: live.ms === Infinity ? 'конец не объявлен' : `ещё ${countdown(live.ms)}`, draft: live.draft };
  const soon = events.find((e) => e.state === 'soon');
  if (soon) return { tag: 'Скоро', title: soon.title, when: relDay(soon.start, now), draft: soon.draft };
  const next = sortUpcoming(n.upcoming, now)[0];
  if (next) return { tag: 'Анонс', title: next.title, when: next.date === null ? 'дата не объявлена' : relDay(next.date, now), draft: next.draft };
  const patch = sortPatches(n.patches)[0];
  return patch ? { tag: 'Патч', title: patch.title || patch.version, when: fmtDate(patch.date, now), draft: patch.draft } : null;
}
