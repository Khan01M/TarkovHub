// Новогоднее оформление (holiday.ts): всё нарисовано в CSS (styles/holiday.css), нажатия не перехватывает.
import { useEffect, useState } from 'react';
import { holidayOn, holidayYear, isHoliday, onHoliday, untilNewYear } from '../holiday';

/** Сейчас и включено ли; раз в 20 секунд — отсчёт и конец праздников без перезагрузки */
export function useHoliday() {
  const [now, setNow] = useState(() => new Date());
  const [on, setOn] = useState(holidayOn);
  useEffect(() => onHoliday(setOn), []);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 20_000);
    return () => clearInterval(t);
  }, []);
  const season = isHoliday(now);
  return { now, season, show: season && on };
}

const FLAKES = Array.from({ length: 28 });
const BULBS = Array.from({ length: 48 });

/** Снег на всю страницу. На картах его нет: мешал бы читать схему */
export function Snow() {
  const { show } = useHoliday();
  if (!show) return null;
  return <div className="hol-snow" aria-hidden="true">{FLAKES.map((_, i) => <i key={i} />)}</div>;
}

/** Гирлянда по нижнему краю шапки */
export function Garland() {
  const { show } = useHoliday();
  if (!show) return null;
  return <div className="hol-garland" aria-hidden="true">{BULBS.map((_, i) => <i key={i} />)}</div>;
}

export function HolidayHello() {
  const { now, show } = useHoliday();
  if (!show) return null;
  const left = untilNewYear(now);
  return (
    <div className="hol-hello">
      <svg viewBox="0 0 32 40" width="36" height="45" aria-hidden="true">
        <path className="hol-tree" d="M16 5 8 15h4l-6 8h5l-7 9h24l-7-9h5l-6-8h4z" />
        <path className="hol-trunk" d="M14 32h4v5h-4z" />
        <path className="hol-star" d="m16 0 1.5 3.2 3.5.4-2.6 2.4.7 3.5-3.1-1.8-3.1 1.8.7-3.5L11 3.6l3.5-.4z" />
        <circle className="hol-b1" cx="13" cy="19" r="1.6" /><circle className="hol-b2" cx="19" cy="22" r="1.6" />
        <circle className="hol-b3" cx="11" cy="28" r="1.6" /><circle className="hol-b1" cx="21" cy="29" r="1.6" />
      </svg>
      <p>
        <b>{left ? `С наступающим ${holidayYear(now)}!` : `С Новым ${holidayYear(now)} годом!`}</b>
        <span>{left ? `До Нового года ${left}. ` : ''}Полных рюкзаков и открытых выходов.</span>
      </p>
    </div>
  );
}
