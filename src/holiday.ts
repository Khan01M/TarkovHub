// Новогоднее оформление: снег, гирлянда под шапкой и поздравление на Главной.
// Включается само с 15 декабря по 14 января по часам игрока и само же пропадает; выключатель — в меню «Оформление».

const KEY = 'holidayOff';
const EVENT = 'holiday-change';

/** Праздничные дни: 15 декабря – 14 января включительно */
export function isHoliday(now: Date): boolean {
  const m = now.getMonth(), d = now.getDate();
  return (m === 11 && d >= 15) || (m === 0 && d <= 14);
}

/** Какой год встречаем (в декабре) или уже встретили (в январе) */
export const holidayYear = (now: Date) => now.getFullYear() + (now.getMonth() === 11 ? 1 : 0);

const plural = (n: number, [one, few, many]: [string, string, string]) => {
  const a = n % 100, b = n % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many;
};

/** «До Нового года 9 дней», в последние сутки — «5 ч 12 мин»; после полуночи — null */
export function untilNewYear(now: Date): string | null {
  if (now.getMonth() !== 11) return null;
  // Дни считаем по календарю, а не делением на 24 часа
  const days = 32 - now.getDate();
  if (days > 1) return `${days} ${plural(days, ['день', 'дня', 'дней'])}`;
  // Минуты вверх: за 20 секунд до полуночи — «1 мин», а не «0 мин»
  const min = Math.ceil((new Date(now.getFullYear() + 1, 0, 1).getTime() - now.getTime()) / 60_000);
  const h = Math.floor(min / 60), m = min % 60;
  return [h ? `${h} ч` : '', m ? `${m} мин` : ''].filter(Boolean).join(' ');
}

export function holidayOn(): boolean {
  try { return localStorage.getItem(KEY) !== '1'; } catch { return true; }
}

export function setHoliday(on: boolean) {
  try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, '1'); } catch { /* без хранилища — до перезагрузки */ }
  dispatchEvent(new CustomEvent(EVENT, { detail: on }));
}

export function onHoliday(f: (on: boolean) => void): () => void {
  const own = (e: Event) => f((e as CustomEvent<boolean>).detail);
  const other = (e: StorageEvent) => { if (e.key === KEY || e.key === null) f(holidayOn()); };
  addEventListener(EVENT, own); addEventListener('storage', other);
  return () => { removeEventListener(EVENT, own); removeEventListener('storage', other); };
}
