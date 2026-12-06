// Чистая логика круга 3 (Главная, Промокоды, Гайды) — отдельно от разметки, чтобы покрыть тестами.
import type { Codec } from './storage';
import type { GameMode } from './api';

/** Кодек «одно из списка»: чужое или устаревшее значение в хранилище читается как начальное */
export function oneOf<T extends string>(values: readonly T[]): Codec<T> {
  return { dec: (r) => ((values as readonly string[]).includes(r) ? (r as T) : undefined), enc: (v) => v };
}

/** Число выполненных квестов: ключи прогресса без двоеточия (a:, f:, o:, h:, t:, promo: и пр. — не квесты) */
export function doneQuestCount(done: Record<string, boolean | undefined>): number {
  let n = 0;
  for (const k in done) if (done[k] === true && !k.includes(':')) n++;
  return n;
}

// ---------- Промокоды ----------
export type PromoTag = 'pve' | 'season' | 'pvp' | 'unknown';
/** Какие коды подходят игроку в его режиме: PvP — обычный и сезонный PvP, PvE — PvE; «уточняется» — обоим */
export function myPromoModes(mode: GameMode): PromoTag[] {
  return mode === 'pve' ? ['pve', 'unknown'] : ['pvp', 'season', 'unknown'];
}

type OrderCode = { code: string; status: string; added?: string };
/** Порядок карточек: неактивированные выше, внутри — «Работает» выше «Проверьте», затем новые выше */
export function promoOrder<C extends OrderCode>(codes: C[], isUsed: (code: string) => boolean): C[] {
  const u = (c: C) => (isUsed(c.code) ? 1 : 0);
  const a = (c: C) => (c.status === 'active' ? 0 : 1);
  return [...codes].sort((x, y) => u(x) - u(y) || a(x) - a(y) || (y.added || '').localeCompare(x.added || ''));
}

// ---------- Гайды ----------
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_NOM = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

/** '2026-11-26' → «26 ноября 2026», '2026-11' → «ноябрь 2026»; непонятное — как есть */
export function guideDate(iso?: string): string {
  if (!iso) return '';
  const m = iso.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  const mi = m ? Number(m[2]) - 1 : -1;
  if (!m || mi < 0 || mi > 11) return iso;
  return m[3] ? `${Number(m[3])} ${MONTHS[mi]} ${m[1]}` : `${MONTHS_NOM[mi]} ${m[1]}`;
}

/** Сравнение для сортировки «новые выше»: '2026-11' считается началом месяца, без даты — в конце */
export function byDateDesc(a?: string, b?: string): number {
  const k = (d?: string) => (d ? (d.length === 7 ? d + '-00' : d) : '');
  return k(b).localeCompare(k(a));
}

/** «Ещё в теге»: до n других гайдов того же тега, сначала новые */
export function sameTag<G extends { id: string; tag: string; date?: string }>(all: G[], g: G, n = 3): G[] {
  return all.filter((x) => x.tag === g.tag && x.id !== g.id).sort((a, b) => byDateDesc(a.date, b.date)).slice(0, n);
}

// ---------- Главная: дорогой лут ----------
type LootItem = { avg24hPrice?: number | null; width?: number; height?: number; types?: string[] };
/** Бартер с ценой на барахолке, по цене за клетку (что выгоднее нести в рюкзаке) */
export function topLootPerSlot<I extends LootItem>(items: I[], n = 6): (I & { slots: number; perSlot: number })[] {
  return items
    .filter((i) => (i.avg24hPrice || 0) > 0 && i.types?.includes('barter'))
    .map((i) => { const slots = Math.max(1, (i.width || 1) * (i.height || 1)); return { ...i, slots, perSlot: (i.avg24hPrice || 0) / slots }; })
    .sort((a, b) => b.perSlot - a.perSlot)
    .slice(0, n);
}
