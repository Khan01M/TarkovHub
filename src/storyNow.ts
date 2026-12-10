// Карточка «Сюжет сейчас» (Главная, «Обзор»): текущая глава, её следующий шаг и сколько глав ещё в работе.
// Без React. Текущая глава — как в «Сюжете» и «Терминале»: первая неотмеченная (currentChapterIndex).
// Первые три главы идут по порядку, остальные параллельно — начатые параллельные главы считаем отдельно.
import { STORY_CHAPTERS } from './guides';
import { CHAPTER_INFO, stepKey, stepsDoneCount, stepToggleChanges } from './story';
import { LAST_LINEAR_CHAPTER, chapterKey, currentChapterIndex, type Marks } from './terminal';

const has = (m: Marks, k: string) => (m instanceof Set ? m.has(k) : !!m[k]);

export type StoryNow =
  | { state: 'done'; total: number }
  | {
    state: 'start' | 'progress';
    /** Номер главы в списке (с 0) и её slug */
    index: number; slug: string;
    /** Название: русское, если есть, иначе английское; en — английское */
    title: string; en: string;
    kind: 'main' | 'side';
    stepsDone: number; stepsTotal: number;
    /** Первый неотмеченный шаг; null — все шаги отмечены, а глава нет (осталось засчитать) */
    next: { i: number; text: string } | null;
    /** Другие непройденные главы, где отмечен хотя бы один шаг */
    inWork: number;
    /** Текущая глава — уже параллельная часть (после The Ticket) */
    parallel: boolean;
    /** Сколько глав пройдено и всего */
    chaptersDone: number; total: number;
  };

const linearEnd = () => STORY_CHAPTERS.findIndex((c) => c.slug === LAST_LINEAR_CHAPTER);

/** Глава начата: отмечен хотя бы один шаг */
const started = (done: Marks, slug: string) => stepsDoneCount(done, slug) > 0;

export function storyNow(done: Marks): StoryNow {
  const total = STORY_CHAPTERS.length;
  const index = currentChapterIndex(done);
  if (index >= total) return { state: 'done', total };
  const c = STORY_CHAPTERS[index];
  const info = CHAPTER_INFO[c.slug];
  const steps = info?.steps || [];
  const j = steps.findIndex((_, k) => !has(done, stepKey(c.slug, k)));
  const chaptersDone = STORY_CHAPTERS.filter((x) => has(done, chapterKey(x.slug))).length;
  const inWork = STORY_CHAPTERS.filter((x, k) => k !== index && !has(done, chapterKey(x.slug)) && started(done, x.slug)).length;
  // «Начните с Тура»: ни одной главы и ни одного шага не отмечено
  const fresh = chaptersDone === 0 && !STORY_CHAPTERS.some((x) => started(done, x.slug));
  return {
    state: fresh ? 'start' : 'progress',
    index, slug: c.slug,
    title: info?.ru || c.name, en: c.name,
    kind: info?.kind || 'side',
    stepsDone: stepsDoneCount(done, c.slug), stepsTotal: steps.length,
    next: j < 0 ? null : { i: j, text: steps[j] },
    inWork,
    parallel: index > linearEnd(),
    chaptersDone, total,
  };
}

/** Изменения по кнопке «Сделано»: следующий шаг (последний — вместе с главой) или засчитать главу, если шаги все отмечены */
export function doneChanges(done: Marks, now: StoryNow): Record<string, boolean> | null {
  if (now.state === 'done') return null;
  if (now.next) return stepToggleChanges(done, now.slug, now.next.i);
  return { [chapterKey(now.slug)]: true };
}
