// Новости и ивенты: разбор public/news.json, статусы ивентов, отсчёт и сортировка.
// Файл лежит на сайте и читается всеми копиями (сайт, EXE, APK), поэтому доверять ему нельзя:
// берём только записи с понятными полями, остальное молча отбрасываем.

export type NewsKind = 'event' | 'wipe' | 'patch' | 'twitch' | 'sale' | 'maintenance';
export type NewsMode = 'pvp' | 'season' | 'pve';

export type NewsEvent = {
  id: string; title: string; kind: NewsKind;
  /** мс от эпохи */ start: number;
  /** null — конец не объявлен */ end: number | null;
  summary: string; source?: string; modes: NewsMode[]; draft?: boolean;
  /** объявлены только дни, без часов — время не показываем */ allDay?: boolean;
};
export type NewsPatch = { version: string; date: number; title: string; summary: string; source?: string; draft?: boolean };
/** unverified — анонс или слух: дата не подтверждена первоисточником, точный день не показываем */
export type NewsUpcoming = { title: string; date: number | null; note: string; source?: string; draft?: boolean; unverified?: boolean };
export type NewsFile = { updated: string; events: NewsEvent[]; patches: NewsPatch[]; upcoming: NewsUpcoming[] };

export const KIND_LABEL: Record<NewsKind, string> = {
  event: 'Ивент', wipe: 'Вайп', patch: 'Обновление', twitch: 'Twitch', sale: 'Скидки', maintenance: 'Техработы',
};

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** Закончившееся раньше этого срока не показываем */
export const PAST_KEEP = 14 * DAY;
/** Ивент без даты конца считаем идущим не дольше этого срока от начала (чтобы забытая запись не висела вечно) */
export const OPEN_END_MAX = 45 * DAY;

// ---------- разбор ----------
const str = (v: unknown, max = 600) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const has = (o: object, k: unknown) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Объявлен только день, без часа («2026-12-25») */
const isDay = (v: unknown) => typeof v === 'string' && DATE_ONLY.test(v.trim());
/** ISO-дата → мс; мусор → NaN. Только день — полночь по часам игрока (тот же день в любом поясе);
 *  endOfDay — конец этого дня (для «до 25 декабря включительно») */
function time(v: unknown, endOfDay = false): number {
  if (typeof v !== 'string') return NaN;
  const m = DATE_ONLY.exec(v.trim());
  if (m) {
    const d = new Date(+m[1], +m[2] - 1, +m[3] + (endOfDay ? 1 : 0)).getTime();
    return endOfDay ? d - 1 : d;
  }
  return /^\d{4}-\d{2}-\d{2}T/.test(v) ? Date.parse(v) : NaN;
}
/** Ссылка на источник — только https (javascript:, data: и прочее отбрасываем) */
export function safeUrl(v: unknown): string | undefined {
  const s = str(v, 500);
  if (!s) return undefined;
  try { return new URL(s).protocol === 'https:' ? s : undefined; } catch { return undefined; }
}

function cleanEvent(x: any): NewsEvent | null {
  if (!x || typeof x !== 'object') return null;
  const title = str(x.title, 120), start = time(x.start);
  if (!title || !has(KIND_LABEL, x.kind) || Number.isNaN(start)) return null;
  let end: number | null = null;
  if (x.end != null) {
    end = time(x.end, true);
    if (Number.isNaN(end) || end < start) return null;
  }
  const allDay = isDay(x.start) || isDay(x.end);
  const modes = Array.isArray(x.modes) ? x.modes.filter((m: unknown): m is NewsMode => m === 'pvp' || m === 'season' || m === 'pve') : [];
  return {
    id: str(x.id, 64) || `${x.kind}:${title}:${start}`, title, kind: x.kind, start, end,
    summary: str(x.summary) || '', source: safeUrl(x.source), modes: [...new Set(modes)] as NewsMode[],
    ...(allDay ? { allDay: true } : {}),
    ...(x.draft === true ? { draft: true } : {}),
  };
}
function cleanPatch(x: any): NewsPatch | null {
  if (!x || typeof x !== 'object') return null;
  const version = str(x.version, 32), date = time(x.date);
  if (!version || Number.isNaN(date)) return null;
  return {
    version, date, title: str(x.title, 120) || '', summary: str(x.summary) || '', source: safeUrl(x.source),
    ...(x.draft === true ? { draft: true } : {}),
  };
}
function cleanUpcoming(x: any): NewsUpcoming | null {
  if (!x || typeof x !== 'object') return null;
  const title = str(x.title, 120);
  if (!title) return null;
  const d = x.date == null ? null : time(x.date);
  if (d !== null && Number.isNaN(d)) return null;
  return {
    title, date: x.unverified === true ? null : d, note: str(x.note, 300) || '', source: safeUrl(x.source),
    ...(x.draft === true ? { draft: true } : {}),
    ...(x.unverified === true ? { unverified: true } : {}),
  };
}
const list = <T,>(v: unknown, f: (x: unknown) => T | null): T[] =>
  (Array.isArray(v) ? v.slice(0, 200).map(f).filter((x): x is T => x !== null) : []);

export function cleanNews(d: unknown): NewsFile | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  if (!Array.isArray(o.events) && !Array.isArray(o.patches) && !Array.isArray(o.upcoming)) return null;
  const seen = new Set<string>();
  const events = list(o.events, cleanEvent).filter((e) => !seen.has(e.id) && (seen.add(e.id), true)); // повтор id сломал бы key
  return { updated: str(o.updated, 40) || '', events, patches: list(o.patches, cleanPatch), upcoming: list(o.upcoming, cleanUpcoming) };
}

// ---------- статус ивента ----------
export type EventState = 'live' | 'soon' | 'past';
/** Конец ивента для расчётов: объявленный или «начало + OPEN_END_MAX» */
const endOf = (e: NewsEvent) => (e.end ?? e.start + OPEN_END_MAX);

/** live — идёт (ms — до конца, Infinity если конец не объявлен); soon — ms до начала; past — ms с конца */
export function eventStatus(e: NewsEvent, now: number): { state: EventState; ms: number } {
  if (now < e.start) return { state: 'soon', ms: e.start - now };
  const end = endOf(e);
  if (now < end) return { state: 'live', ms: e.end === null ? Infinity : end - now };
  return { state: 'past', ms: now - end };
}

/** Доля прошедшего времени идущего ивента 0…1; null — конец не объявлен или ивент не идёт */
export function eventProgress(e: NewsEvent, now: number): number | null {
  if (e.end === null || now < e.start || now >= e.end) return null;
  return (now - e.start) / (e.end - e.start);
}

const RANK: Record<EventState, number> = { live: 0, soon: 1, past: 2 };
/** Идёт (раньше кончится — выше) → скоро (раньше начнётся — выше) → прошло (недавние выше); старое отброшено */
export function sortEvents(events: NewsEvent[], now: number): (NewsEvent & { state: EventState; ms: number })[] {
  return events
    .map((e) => ({ ...e, ...eventStatus(e, now) }))
    .filter((e) => e.state !== 'past' || e.ms <= PAST_KEEP)
    .sort((a, b) => RANK[a.state] - RANK[b.state] || a.ms - b.ms);
}

/** Патчи — свежие сверху */
export const sortPatches = (p: NewsPatch[]) => [...p].sort((a, b) => b.date - a.date);

/** Анонсы: с датой — по дате, без даты — в конце; прошедшие больше PAST_KEEP назад отброшены */
export function sortUpcoming(u: NewsUpcoming[], now: number): NewsUpcoming[] {
  return u
    .filter((x) => x.date === null || now - x.date <= PAST_KEEP)
    .sort((a, b) => (a.date ?? Infinity) - (b.date ?? Infinity));
}

/** Есть ли что показать на Главной */
export function hasNews(n: NewsFile | null, now: number): boolean {
  return !!n && (sortEvents(n.events, now).some((e) => e.state !== 'past') || n.patches.length > 0 || sortUpcoming(n.upcoming, now).length > 0);
}

// ---------- тексты ----------
/** «3 д 4 ч», «5 ч 12 мин», «12 мин», «меньше минуты» */
export function countdown(ms: number): string {
  if (ms < MIN) return 'меньше минуты';
  const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / HOUR), m = Math.floor((ms % HOUR) / MIN);
  if (d > 0) return h > 0 ? `${d} д ${h} ч` : `${d} д`;
  if (h > 0) return m > 0 ? `${h} ч ${m} мин` : `${h} ч`;
  return `${m} мин`;
}

/** «сегодня», «завтра», «через 5 дн.»; для прошедшего — «вчера», «5 дн. назад» (по календарным дням) */
export function relDay(ts: number, now: number): string {
  const day = (t: number) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY; };
  const n = day(ts) - day(now);
  if (n === 0) return 'сегодня';
  if (n === 1) return 'завтра';
  if (n === -1) return 'вчера';
  return n > 0 ? `через ${n} дн.` : `${-n} дн. назад`;
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
/** «10 дек», с годом — если не текущий: «10 дек 2025»; time — добавить «, 18:00» */
export function fmtDate(ts: number, now: number, withTime = false): string {
  const d = new Date(ts);
  let s = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  if (d.getFullYear() !== new Date(now).getFullYear()) s += ` ${d.getFullYear()}`;
  if (withTime) s += `, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return s;
}
