// Единый набор иконок навигации: stroke 24×24, цвет — currentColor (как у кнопки темы).
// Юникод-глифы на Android разной высоты и превращаются в эмодзи — поэтому свои SVG.
const PATHS = {
  home: <><path d="M3.5 10.5 12 3.5l8.5 7" /><path d="M5.5 9v11h4.5v-6h4v6h4.5V9" /></>,
  overview: <><circle cx="12" cy="12" r="8.5" /><path d="m15.5 8.5-2.1 4.9-4.9 2.1 2.1-4.9 4.9-2.1Z" /></>,
  quests: <><path d="m4 6.5 1.6 1.6L8.6 5" /><path d="M11.5 7h8.5" /><path d="m4 12.5 1.6 1.6 3-3.1" /><path d="M11.5 13h8.5" /><path d="M5 19h2.5" /><path d="M11.5 19h8.5" /></>,
  maps: <><path d="M9 4 3.5 6.3v13.5L9 17.5l6 2.5 5.5-2.3V4.2L15 6.5 9 4Z" /><path d="M9 4v13.5" /><path d="M15 6.5V20" /></>,
  market: <><circle cx="12" cy="12" r="8.5" /><path d="M10 17V7.5h3a2.4 2.4 0 0 1 0 4.8H8.5" /><path d="M8.5 14.6h5" /></>,
  weapons: <><circle cx="12" cy="12" r="6.5" /><path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5" /><circle cx="12" cy="12" r=".9" fill="currentColor" /></>,
  hideout: <><path d="M3 20h18" /><path d="M12 4 4.5 20" /><path d="M12 4l7.5 16" /><path d="m12 13-2.8 7" /><path d="m12 13 2.8 7" /></>,
  bosses: <><path d="M12 3.5a7.5 7.5 0 0 0-7.5 7.5c0 2.5 1.2 4.2 3 5.2v3.3h9v-3.3c1.8-1 3-2.7 3-5.2A7.5 7.5 0 0 0 12 3.5Z" /><circle cx="9" cy="11" r="1.6" /><circle cx="15" cy="11" r="1.6" /><path d="M10.5 19.5V17.5M13.5 19.5V17.5" /></>,
  terminal: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8.5 21h7M12 17v4" /><path d="m7 8.5 2.5 2-2.5 2" /><path d="M11.5 12.5H15" /></>,
  promo: <><path d="M4 7a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v3a2 2 0 0 0 0 4v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-3a2 2 0 0 0 0-4V7Z" /><path d="M14.5 6v2M14.5 11v2M14.5 16v2" /></>,
  story: <><path d="M6 3.5h10.5A1.5 1.5 0 0 1 18 5v15.5H7.5A1.5 1.5 0 0 1 6 19V3.5Z" /><path d="M6 19a1.5 1.5 0 0 1 1.5-1.5H18" /><path d="M10 3.5V11l2-1.5 2 1.5V3.5" /></>,
  guides: <><path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5Z" /><path d="M12 6.5v13" /></>,
  keep: <><path d="M12 3.5 4.5 7.5v9L12 20.5l7.5-4v-9L12 3.5Z" /><path d="m4.5 7.5 7.5 4 7.5-4M12 11.5v9" /><path d="m8.5 5.6 7.5 4" /></>,
  collector: <><path d="M12 3.5l2.5 5.1 5.6.8-4 4 .9 5.6-5-2.6-5 2.6.9-5.6-4-4 5.6-.8L12 3.5Z" /></>,
  raid: <><path d="M9 6.5V5a3 3 0 0 1 6 0v1.5" /><rect x="5" y="6.5" width="14" height="14" rx="3" /><path d="M9 12.5h6v3.5H9z" /><path d="M5 12.5h4M15 12.5h4" /></>,
  news: <><path d="M4 5.5h12.5v13a1.5 1.5 0 0 0 1.5 1.5H6a2 2 0 0 1-2-2V5.5Z" /><path d="M16.5 9H20v9.5a1.5 1.5 0 0 1-3 0" /><path d="M7.5 9h5.5M7.5 12.5h5.5M7.5 16h3.5" /></>,
  more: <><circle cx="5.5" cy="12" r="1.5" fill="currentColor" /><circle cx="12" cy="12" r="1.5" fill="currentColor" /><circle cx="18.5" cy="12" r="1.5" fill="currentColor" /></>,
};

export type IconName = keyof typeof PATHS;
export const ICON_NAMES = Object.keys(PATHS) as IconName[];

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}

/** Галочка в круге — «всё готово» в пустых состояниях (вместо эмодзи 🎉, которое на Android разное) */
export function CheckIcon({ size = 20 }: { size?: number }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="8.5" /><path d="m8 12.3 2.7 2.7L16 9.5" />
    </svg>
  );
}

// Типы целей квестов (objective.type из tarkov.dev). Тот же стиль 24×24, но без заливок: точки — путь нулевой длины
// с круглым концом. Так иконку можно вложить в булавку карты и перекрасить одним stroke (см. .pin .pin-ico).
const OBJ_PATHS = {
  find: <><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5.5 5.5" /></>,
  kill: <><circle cx="12" cy="12" r="7.5" /><path d="M12 2.5v6M12 15.5v6M2.5 12h6M15.5 12h6" /></>,
  plant: <><path d="M12 3.5v10" /><path d="m8 9.5 4 4 4-4" /><path d="M4.5 15.5v4h15v-4" /></>,
  give: <><path d="M12 3.5 4 7.5v9l8 4 8-4v-9l-8-4Z" /><path d="m4 7.5 8 4 8-4M12 11.5v9" /></>,
  trade: <><path d="M4 8h14.5" /><path d="m15 4.5 3.5 3.5-3.5 3.5" /><path d="M20 16H5.5" /><path d="M9 12.5 5.5 16 9 19.5" /></>,
  mark: <><path d="M5.5 21V3.5" /><path d="M5.5 4.5h12l-3 4 3 4h-12" /></>,
  visit: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.8" /></>,
  extract: <><path d="M13.5 4.5h-8v15h8" /><path d="M10 12h10.5" /><path d="m17 8.5 3.5 3.5-3.5 3.5" /></>,
  use: <><path d="M12 3.5v17M4.6 7.75l14.8 8.5M19.4 7.75 4.6 16.25" /></>,
  build: <><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" /></>,
  other: <><path d="M12 4.5v10" /><path d="M12 19.5h.01" /></>,
};

export type ObjIconName = keyof typeof OBJ_PATHS;
export const OBJ_ICON_NAMES = Object.keys(OBJ_PATHS) as ObjIconName[];

/** Тип цели квеста → иконка. Неизвестный тип — 'other' (через objIcon) */
export const OBJ_ICON: Record<string, ObjIconName> = {
  findItem: 'find', findQuestItem: 'find',
  shoot: 'kill',
  plantItem: 'plant', plantQuestItem: 'plant',
  giveItem: 'give', giveQuestItem: 'give',
  sellItem: 'trade',
  mark: 'mark',
  visit: 'visit',
  extract: 'extract',
  useItem: 'use',
  buildWeapon: 'build',
};
export const objIcon = (type?: string): ObjIconName => (type && OBJ_ICON[type]) || 'other';
/** Сырые фигуры иконки цели — для вложения в чужой <svg> (булавка карты) */
export const objIconPaths = (type?: string) => OBJ_PATHS[objIcon(type)];

/** Иконка типа цели квеста в тексте (списки целей): размер по умолчанию под строку 14–15 px */
export function ObjIcon({ type, size = 16 }: { type?: string; size?: number }) {
  return (
    <svg className="icon obj-icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {objIconPaths(type)}
    </svg>
  );
}
