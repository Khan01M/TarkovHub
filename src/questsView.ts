// Мелкая логика вкладки «Квесты», вынесенная ради тестов.
import type { Task } from './api';
import { storedLevel, type Avail } from './questAvail';
import { norm } from './ui';

// Только что отмеченные квесты держим в списке, пока не сменились фильтры (key — снимок фильтров).
// Значение — был ли квест «взят» в момент первой отметки: по нему сортируем, чтобы карточка не прыгала.
export type Held = { key: string; ids: Map<string, boolean> };
export const NO_HELD: Held = { key: '', ids: new Map() };

/** Состояние для текущих фильтров: сменились — всё сброшено (и при возврате к прежним фильтрам не вернётся) */
export const syncHeld = (h: Held, key: string): Held => (h.key === key || !h.ids.size ? h : NO_HELD);

/** Добавить квест (повторная отметка не меняет запомненное); если фильтры сменились — старые сбрасываются */
export function holdId(h: Held, key: string, id: string, active: boolean): Held {
  const ids = new Map(syncHeld(h, key).ids);
  if (!ids.has(id)) ids.set(id, active);
  return { key, ids };
}

// ---------- поиск по всем квестам ----------

/** norm + одна буква «х»: в данных «Груз Х» написан кириллицей, а «Груз X. Часть 3» — латиницей */
export const questNorm = (s: string) => norm(s).replace(/x/g, 'х');

/** Подходит ли квест под запрос (nq — уже после questNorm): название или текст целей; пустой запрос подходит всем */
export const matchQuest = (t: Pick<Task, 'name' | 'objectives'>, nq: string): boolean =>
  !nq || questNorm(t.name).includes(nq) || t.objectives.some((o) => questNorm(o.description).includes(nq));

/** Найденное вне фильтров: все квесты под запрос, которых нет в списке shown. Сначала совпадения в названии.
 *  Без запроса — пусто: страница показывает только свой список. */
export function outsideFilters(all: Task[], shown: Task[], nq: string): Task[] {
  if (!nq) return [];
  const ids = new Set(shown.map((t) => t.id));
  const inName = (t: Task) => Number(questNorm(t.name).includes(nq));
  return all.filter((t) => !ids.has(t.id) && matchQuest(t, nq))
    .sort((a, b) => inName(b) - inName(a) || a.name.localeCompare(b.name, 'ru'));
}

/** Подпись к найденному квесту. Причина — первая из Avail.why; открытому подпись не нужна.
 *  Квесты чужой фракции в расчёт доступности не входят (st нет) — о них говорим отдельно. */
export function statusNote(t: Pick<Task, 'faction'>, st: Avail | undefined, faction: string): string {
  if (st?.state === 'done') return 'выполнен';
  if (faction && t.faction && t.faction !== faction) return `закрыт: нужно играть за ${t.faction}`;
  if (st?.state !== 'locked') return '';
  if (!st.why.length) return 'закрыт';
  const [first, ...rest] = st.why;
  return `закрыт: ${first.startsWith('выполнить') ? 'нужно ' : ''}${first}${rest.length ? ` и ещё условий: ${rest.length}` : ''}`;
}

// ---------- порция списка и путь торговца ----------

/** Сколько карточек рисуем сразу: одна буква в поиске даёт почти весь список */
export const PAGE = 50;

/** Первые limit квестов. Квест с названием ровно как запрос (переход из общего поиска) и раскрытый (openId)
 *  показываем всегда, даже если по порядку они дальше. */
export function portion<T extends Pick<Task, 'id' | 'name'>>(list: T[], limit: number, nq: string, openId: string | null): T[] {
  if (list.length <= limit) return list;
  return list.filter((t, i) => i < limit || t.id === openId || (!!nq && questNorm(t.name) === nq));
}

/** Соседние квесты с одинаковым ключом — в одну ступень; порядок списка не меняется */
export function runs<T>(list: T[], keyOf: (t: T) => string): { key: string; items: T[] }[] {
  const out: { key: string; items: T[] }[] = [];
  for (const t of list) {
    const key = keyOf(t);
    const last = out[out.length - 1];
    if (last && last.key === key) last.items.push(t); else out.push({ key, items: [t] });
  }
  return out;
}

/** «Открытые сейчас» посчитаны вслепую: уровень не указан и нет ни одного выполненного, взятого или проваленного квеста */
export const listInexact = (tasks: Pick<Task, 'id'>[], done: Record<string, boolean>): boolean =>
  !storedLevel(done) && !tasks.some((t) => done[t.id] || done['a:' + t.id] || done['f:' + t.id]);
