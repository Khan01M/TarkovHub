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
  guides: <><path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5Z" /><path d="M12 6.5v13" /></>,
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
