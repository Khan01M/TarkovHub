// Мелкая логика страниц «Карты» и «Боссы» (круг 3, «перед рейдом»): без React, чтобы проверять тестами.

/** Первые max элементов и сколько осталось за бортом (для «ещё N») */
export function capList<T>(items: T[], max: number): { shown: T[]; rest: number } {
  const n = Math.max(0, max);
  return { shown: items.slice(0, n), rest: Math.max(0, items.length - n) };
}

export type ExtractFaction = 'pmc' | 'shared' | 'scav';
export const EXTRACT_ORDER: ExtractFaction[] = ['pmc', 'shared', 'scav'];
export type ExtractChip = { name: string; pt: [number, number] | null };

/**
 * Выходы по группам (ЧВК / Общий / Дикий) для чипов под картой.
 * pt — точка для центрирования карты; null, если координат нет или карта не умеет центрироваться (canFocus=false).
 * Пустые группы не возвращаются; повторы по имени внутри группы схлопываются.
 */
export function extractGroups(extracts: any[] | null | undefined, canFocus: boolean): { faction: ExtractFaction; list: ExtractChip[] }[] {
  const out: { faction: ExtractFaction; list: ExtractChip[] }[] = [];
  for (const f of EXTRACT_ORDER) {
    const seen = new Set<string>();
    const list: ExtractChip[] = [];
    for (const e of extracts || []) {
      if (!e || e.faction !== f || !e.name || seen.has(e.name)) continue;
      seen.add(e.name);
      const p = e.position;
      const ok = canFocus && p && Number.isFinite(p.x) && Number.isFinite(p.z);
      list.push({ name: e.name, pt: ok ? [p.x, p.z] : null });
    }
    if (list.length) out.push({ faction: f, list });
  }
  return out;
}
