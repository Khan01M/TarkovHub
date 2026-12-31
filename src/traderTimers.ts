// Таймеры обновления ассортимента торговцев.
// В наборе traders у каждого торговца есть resetTime (ISO, UTC) — время ближайшего обновления.
// Время сами не считаем: берём только то, что отдаёт сервер. Прошедшее время — «обновляется…».
import { datasetRaw, getGameMode } from './api';

export type TraderTimer = { id: string; name: string; resetAt: number };

const BASE = 'https://json.tarkov.dev/';
/** Не чаще раза в минуту перезапрашиваем набор, если время уже прошло */
export const REFRESH_MIN_GAP_MS = 60 * 1000;

type Dict = Record<string, string>;

/** Из сырого набора traders — торговцы с корректным resetTime, по возрастанию времени */
export function parseTimers(data: any, ru: Dict): TraderTimer[] {
  const out: TraderTimer[] = [];
  Object.values<any>(data ?? {}).forEach((t) => {
    const at = typeof t?.resetTime === 'string' ? Date.parse(t.resetTime) : NaN;
    if (!t?.id || !Number.isFinite(at)) return;
    const name = (t.name && ru[t.name]) || t.normalizedName || t.id;
    out.push({ id: String(t.id), name, resetAt: at });
  });
  return out.sort((a, b) => a.resetAt - b.resetAt);
}

/** «2 ч 15 мин», «15 мин», «меньше минуты», «1 д 3 ч»; время вышло — «обновляется…» */
export function formatLeft(resetAt: number, now: number): string {
  const ms = resetAt - now;
  if (ms <= 0) return 'обновляется…';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'меньше минуты';
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  if (d > 0) return h > 0 ? `${d} д ${h} ч` : `${d} д`;
  if (h > 0) return m > 0 ? `${h} ч ${m} мин` : `${h} ч`;
  return `${m} мин`;
}

/** Нужен ли перезапрос: данных ещё нет или есть торговец с прошедшим временем, и с прошлой попытки прошла минута */
export function needsRefresh(timers: TraderTimer[], now: number, lastTry: number): boolean {
  return (!timers.length || timers.some((t) => t.resetAt <= now)) && now - lastTry >= REFRESH_MIN_GAP_MS;
}

/** Первая загрузка (с названиями, через общий кэш api.ts) */
export async function loadTraderTimers(): Promise<{ timers: TraderTimer[]; ru: Dict }> {
  const { data, ru } = await datasetRaw('traders');
  return { timers: parseTimers(data, ru), ru };
}

/** Свежий запрос набора в обход кэша api.ts (его TTL — 15 минут); названия берём прежние */
export async function refreshTraderTimers(ru: Dict): Promise<TraderTimer[]> {
  const r = await fetch(`${BASE}${getGameMode()}/traders`, { headers: { Accept: 'application/json' }, cache: 'no-cache' });
  if (!r.ok) throw new Error(`Сервер ответил ${r.status}`);
  return parseTimers((await r.json())?.data, ru);
}
