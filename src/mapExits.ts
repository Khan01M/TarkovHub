// Выходы на схеме: объединение совпадающих точек и выходы, переделанные под ООН. Без React.

export type ExitIn = { name: string; faction: string; position?: { x: number; y?: number; z: number } | null };
/** Строка подписи: имя и для кого этот выход */
export type ExitRow = { name: string; factions: string[] };
export type ExitMark = { x: number; y?: number; z: number; rows: ExitRow[]; factions: string[]; un: boolean; /** все имена из данных */ names: string[] };

const ORDER = ['pmc', 'shared', 'scav'];
const byOrder = (a: string, b: string) => (ORDER.indexOf(a) + 9) % 9 - (ORDER.indexOf(b) + 9) % 9;

/** «ООН» или «UN» отдельным словом в названии («Блокпост ООН», но не «Unknown» и не «районный») */
export const isUnExit = (name: string) => /(^|[^a-zа-яё0-9])(оон|un)(?![a-zа-яё0-9])/i.test(name);

/** Имя для сравнения: без «ООН», регистра и знаков («А-Выход дорога на север» = «А-выход ООН Дорога на север») */
const same = (name: string) => name.toLowerCase().replace(/ё/g, 'е').split(/[^a-zа-я0-9]+/).filter((w) => w && w !== 'оон' && w !== 'un').join(' ');

/**
 * Точки, которые на карте неразличимы, — в одну метку: одинаковое имя не дальше 15 м (выход ЧВК и такой же у Дикого)
 * или любое имя в пределах 3 м (одно место названо по-разному). Кому выход доступен, не теряем: у каждой строки свои стороны.
 */
export function mergeExits(list: ExitIn[]): ExitMark[] {
  const out: (ExitMark & { keys: string[] })[] = [];
  for (const e of list) {
    const p = e.position;
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
    const key = same(e.name);
    const g = out.find((m) => { const d = Math.hypot(m.x - p.x, m.z - p.z); return d <= 3 || (d <= 15 && m.keys.includes(key)); });
    if (!g) {
      out.push({ x: p.x, y: p.y, z: p.z, rows: [{ name: e.name, factions: [e.faction] }], factions: [e.faction], un: isUnExit(e.name), names: [e.name], keys: [key] });
      continue;
    }
    if (!g.names.includes(e.name)) g.names.push(e.name);
    if (!g.factions.includes(e.faction)) g.factions.push(e.faction);
    g.un ||= isUnExit(e.name);
    const row = g.rows[g.keys.indexOf(key)];
    if (!row) { g.keys.push(key); g.rows.push({ name: e.name, factions: [e.faction] }); continue; }
    if (!row.factions.includes(e.faction)) row.factions.push(e.faction);
    if (isUnExit(e.name) && !isUnExit(row.name)) row.name = e.name; // из двух имён одного выхода — то, где сказано про ООН
  }
  return out.map(({ keys: _, ...m }) => ({ ...m, factions: [...m.factions].sort(byOrder), rows: m.rows.map((r) => ({ ...r, factions: [...r.factions].sort(byOrder) })) }));
}
