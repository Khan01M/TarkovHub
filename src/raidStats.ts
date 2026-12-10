// Статистика рейдов по логам игры (история — logimport.ts, хранится только на устройстве).
//
// Что есть в логах (разведка 10.12.2026, патч 1.3.5): заход в рейд (карта, время, сервер или свой ПК),
// «GameStarted» и возврат в меню — из них время в рейде. Исхода рейда (выжил / погиб / MIA / «пробежка»)
// и того, кто убил, в логах нет: игра отправляет их на сервер, а в backend-лог пишет только адреса запросов.
// Поэтому здесь нет серий «выжил/погиб подряд» и последней смерти — страница честно говорит об этом.
import type { Raid } from './logimport';

const DAY = 864e5;
/** Длиннее не бывает (самый долгий рейд — около 2 ч); больше — оборванный лог, не считаем */
export const MAX_RAID_MS = 3 * 3600e3;

/** Время в рейде: от «GameStarted» до возврата в меню. Без любого из концов — неизвестно (null). */
export function raidTime(r: Raid): number | null {
  if (r.start == null || r.end == null) return null;
  const d = r.end - r.start;
  return d > 0 && d <= MAX_RAID_MS ? d : null;
}

/** Начало суток (местное время) */
const dayStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

export type MapStat = { map: string; n: number; timeMs: number; timed: number };
export type DayStat = { day: number; n: number };
export type RaidStats = {
  total: number;
  /** За последние 7 суток (от now) */
  week: number;
  today: number;
  /** По картам, больше рейдов — выше; map — как в логе (название — locName) */
  byMap: MapStat[];
  /** Последние 7 дней по дням, от старого к сегодняшнему (нулевые дни тоже) */
  days: DayStat[];
  /** Рейдов, у которых известно время */
  timed: number;
  totalMs: number;
  avgMs: number;
  longest: { raid: Raid; ms: number } | null;
  /** Сколько разных дней играл и сколько дней подряд — по сегодня или вчера (иначе 0) */
  playDays: number;
  dayStreak: number;
  /** На своём ПК (PvE без сервера) и на сервере */
  local: number;
  last: Raid | null;
};

export function raidStats(raids: Raid[], now = Date.now()): RaidStats {
  const list = [...raids].sort((a, b) => b.t - a.t);
  const today0 = dayStart(now);
  const byMap = new Map<string, MapStat>();
  const dayCount = new Map<number, number>();
  let timed = 0, totalMs = 0, local = 0;
  let longest: RaidStats['longest'] = null;
  for (const r of list) {
    const m = byMap.get(r.map) || { map: r.map, n: 0, timeMs: 0, timed: 0 };
    m.n++;
    const ms = raidTime(r);
    if (ms != null) {
      m.timeMs += ms; m.timed++;
      timed++; totalMs += ms;
      if (!longest || ms > longest.ms) longest = { raid: r, ms };
    }
    byMap.set(r.map, m);
    const d0 = dayStart(r.t);
    dayCount.set(d0, (dayCount.get(d0) || 0) + 1);
    if (r.local) local++;
  }
  const days: DayStat[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today0); d.setDate(d.getDate() - i);
    const day = d.getTime();
    days.push({ day, n: dayCount.get(day) || 0 });
  }
  // Серия дней: считаем назад от сегодня; если сегодня ещё не играл — от вчера
  let dayStreak = 0;
  const cur = new Date(today0);
  if (!dayCount.has(cur.getTime())) cur.setDate(cur.getDate() - 1);
  while (dayCount.has(cur.getTime())) { dayStreak++; cur.setDate(cur.getDate() - 1); }
  return {
    total: list.length,
    week: list.filter((r) => r.t > now - 7 * DAY && r.t <= now).length,
    today: dayCount.get(today0) || 0,
    byMap: [...byMap.values()].sort((a, b) => b.n - a.n || a.map.localeCompare(b.map)),
    days,
    timed, totalMs, avgMs: timed ? Math.round(totalMs / timed) : 0, longest,
    playDays: dayCount.size, dayStreak, local,
    last: list[0] || null,
  };
}

/** «7 мин», «1 ч 05 мин», «12 ч 40 мин»; меньше минуты — «<1 мин» */
export function fmtDuration(ms: number): string {
  const min = Math.round(ms / 60000);
  if (min < 1) return '<1 мин';
  if (min < 60) return `${min} мин`;
  return `${Math.floor(min / 60)} ч ${String(min % 60).padStart(2, '0')} мин`;
}

/** Склонение: plural(5, 'рейд', 'рейда', 'рейдов') → «рейдов» */
export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}
