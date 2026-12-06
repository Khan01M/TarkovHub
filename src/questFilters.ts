// Фильтры вкладки «Квесты»: что сейчас включено — для счётчика «Фильтры · N», снимаемых чипов и пустого списка.

export type QuestFilterState = {
  q: string; map: string; kappa: boolean; hideDone: boolean;
  /** Торговец, по которому фильтрует список ('' — все) */
  trader: string;
  /** Включён ли «Взяты вместе с» */
  together: boolean;
  onlyOpen: boolean;
  /** Режим «по лояльности»: там торговец выбран всегда, это не фильтр */
  byLoyalty: boolean;
};

export type ActiveFilter = {
  id: 'trader' | 'map' | 'kappa' | 'hideDone' | 'q' | 'together';
  label: string;
  /** Лежит в блоке «Фильтры» (считается в счётчике и показывается снимаемым чипом) */
  panel: boolean;
};

export function activeFilters(f: QuestFilterState): ActiveFilter[] {
  const out: ActiveFilter[] = [];
  // В «открытых» торговец — чипы сверху, в «списком» — выпадающий список в блоке фильтров
  if (!f.byLoyalty && f.trader) out.push({ id: 'trader', label: f.trader, panel: !f.onlyOpen });
  if (f.map) out.push({ id: 'map', label: f.map, panel: true });
  if (f.kappa) out.push({ id: 'kappa', label: 'Нужны для Каппы', panel: true });
  // В «открытых» выполненных и так нет — флаг не мешает и не считается
  if (f.hideDone && !f.onlyOpen) out.push({ id: 'hideDone', label: 'Без выполненных', panel: true });
  if (f.q.trim()) out.push({ id: 'q', label: `«${f.q.trim()}»`, panel: false });
  if (f.together) out.push({ id: 'together', label: 'Взяты вместе', panel: false });
  return out;
}
