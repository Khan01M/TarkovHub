// Группы меток: точки, которые на экране слились бы в кашу, собираются в один кружок с числом. Чистые функции.

export type ClusterPt = { x: number; y: number; /** группируются только точки с одинаковым ключом (вид, этаж) */ key?: string };
export type Cluster = { x: number; y: number; idx: number[] };

/**
 * Группирует точки ближе radius. x, y — пиксели от начала карты, а не от края окна: при сдвиге карты
 * группы не меняются, пересчёт нужен только при смене масштаба. Сетка вместо перебора пар: тысяча точек — около миллисекунды.
 */
export function clusterPoints(pts: ClusterPt[], radius: number): Cluster[] {
  const cell = (v: number) => Math.floor(v / radius);
  const grid = new Map<string, number[]>();
  const id = (cx: number, cy: number, key = '') => `${cx}:${cy}:${key}`;
  pts.forEach((p, i) => { const k = id(cell(p.x), cell(p.y), p.key); const g = grid.get(k); if (g) g.push(i); else grid.set(k, [i]); });
  const used = new Uint8Array(pts.length);
  const out: Cluster[] = [];
  pts.forEach((p, i) => {
    if (used[i]) return;
    const idx: number[] = [];
    const cx = cell(p.x), cy = cell(p.y);
    for (let a = cx - 1; a <= cx + 1; a++) for (let b = cy - 1; b <= cy + 1; b++) for (const j of grid.get(id(a, b, p.key)) || []) {
      if (!used[j] && Math.hypot(pts[j].x - p.x, pts[j].y - p.y) <= radius) { used[j] = 1; idx.push(j); }
    }
    idx.sort((a, b) => a - b);
    out.push({ idx, x: idx.reduce((s, j) => s + pts[j].x, 0) / idx.length, y: idx.reduce((s, j) => s + pts[j].y, 0) / idx.length });
  });
  return out;
}

/** Следующая точка стопки по кругу: у точек в одном месте приближение не поможет, нажатие листает их. null — точка одна */
export function nextInStack(pts: { x: number; y: number }[], cur: number, dist: number): number | null {
  const p = pts[cur];
  if (!p) return null;
  const near = pts.map((_, i) => i).filter((i) => Math.hypot(pts[i].x - p.x, pts[i].y - p.y) <= dist);
  return near.length < 2 ? null : near[(near.indexOf(cur) + 1) % near.length];
}
