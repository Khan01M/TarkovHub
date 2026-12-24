// Всё, что нужно экранам убежища, одним объектом: данные, отметки уровней и запас.
import type { Item, Station, HideoutLevel } from '../../api';

export type HideoutView = {
  stations: Station[]; stationById: Record<string, Station>; items: Record<string, Item>;
  built: (s: Station) => number; levelOf: (id: string) => number;
  /** Следующий уровень станции, если он есть */
  next: (s: Station) => HideoutLevel | undefined;
  /** Модули для следующего уровня построены (торговцев, навыки и предметы сайт не проверяет) */
  canBuild: (s: Station) => boolean;
  setBuilt: (s: Station, level: number) => void;
  have: Record<string, number>; onItem: (it: Item) => void; disabled: boolean;
};

export const hours = (sec: number) => {
  if (!sec) return 'сразу';
  const all = Math.max(1, Math.round(sec / 60)), d = Math.floor(all / 1440), h = Math.floor(all / 60) % 24, m = all % 60;
  // Две старшие части: «1 д. 4 ч», «1 ч 6 мин»; у суток минуты не важны
  return [d && `${d} д.`, h && `${h} ч`, !d && m && `${m} мин`].filter(Boolean).join(' ');
};

/** Под-адрес раздела: #/hideout/circle → circle */
export const subPath = () => location.hash.replace(/^#\/?/, '').split('/')[1] || '';
