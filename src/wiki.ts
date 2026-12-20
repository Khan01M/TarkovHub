// Ссылки «Wiki ↗» ведут на русскую вики Escape from Tarkov.
//
// tarkov.dev отдаёт только ссылку на английскую вику (wikiLink/wiki). Прямого соответствия
// англ. → рус. адреса нет: у русской вики свои заголовки — игровые названия на русском.
// Поэтому открываем её поиск с переходом (go): точное название или перенаправление сразу открывает
// статью, иначе — выдача, где нужная статья обычно первая (пресеты оружия, редкие варианты).
// Сверка 20.12.2026: русское название из tarkov.dev — страница русской вики у 488 из 506 квестов,
// у ~3/4 предметов (выборка 400) и 13 из 17 карт.

export const RU_WIKI = 'https://escapefromtarkov.fandom.com/ru/wiki/';
export const RU_WIKI_HOME = RU_WIKI + 'Escape_from_Tarkov_Wiki';

/** Название для поиска: без хвоста вида «[PVP ZONE]» и невидимых меток направления текста. */
export function wikiQuery(name?: string | null): string {
  return (name || '')
    .replace(/[\u200e\u200f]/g, '')
    .replace(/\s*\[[^\]]*\]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function httpUrl(u?: string | null): string | undefined {
  if (!u) return undefined;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch { return undefined; }
}

/**
 * Ссылка на статью русской вики по русскому названию.
 * Показываем её только там, где у tarkov.dev есть ссылка на вики (значит, статья есть);
 * нет названия — остаётся английская ссылка.
 */
export function wikiUrl(name?: string | null, enLink?: string | null): string | undefined {
  const en = httpUrl(enLink);
  if (!en) return undefined;
  const q = wikiQuery(name);
  if (!q) return en;
  return `${RU_WIKI}Special:Search?search=${encodeURIComponent(q)}&go=Go`;
}
