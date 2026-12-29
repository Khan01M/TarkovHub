// Расчёты для 3D-карты без three.js: рельеф и высоты этажей из реальных координат точек (лут, контейнеры, появления, выходы).
// Файлов игры здесь нет: карта — схема tarkov.dev, поднятая по известным высотам.
import { datasetRaw } from './api';
import { floorList, floorOf } from './mapFloors';

export type P3 = { x: number; y: number; z: number };
export type Rect = { x: number; y: number; w: number; h: number };

/** Все точки карты, у которых есть высота */
export async function loadHeights(normalizedName: string): Promise<P3[]> {
  const { data } = await datasetRaw('maps');
  const m = (Object.values(data.maps || {}) as any[]).find((x) => x.normalizedName === normalizedName);
  if (!m) return [];
  const out: P3[] = [];
  for (const list of [m.lootLoose, m.lootContainers, m.spawns, m.extracts]) for (const o of list || []) {
    const p = o.position;
    if (p && [p.x, p.y, p.z].every(Number.isFinite)) out.push({ x: p.x, y: p.y, z: p.z });
  }
  return out;
}

/** Значение на доле q (0…1) отсортированного списка */
export function quantile(ys: number[], q: number): number {
  if (!ys.length) return 0;
  const s = [...ys].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}

/** Опорные точки земли: по одной на клетку, без верхних этажей и подвалов; берём нижние (лут лежит на полках, а не на земле) */
export function groundSamples(name: string, pts: P3[], cell = 14): P3[] {
  const bins = new Map<string, P3[]>();
  for (const p of pts) {
    if (floorOf(name, p.x, p.y, p.z)) continue;
    const k = Math.floor(p.x / cell) + ':' + Math.floor(p.z / cell);
    const b = bins.get(k);
    if (b) b.push(p); else bins.set(k, [p]);
  }
  return [...bins.values()].map((b) => ({
    x: b.reduce((s, p) => s + p.x, 0) / b.length, z: b.reduce((s, p) => s + p.z, 0) / b.length, y: quantile(b.map((p) => p.y), 0.15),
  }));
}

/** Высота земли в точке: среднее ближних опорных точек с весом 1/d² (обратные расстояния) */
export function groundAt(samples: P3[], x: number, z: number): number {
  let s = 0, w = 0;
  for (const p of samples) {
    const d2 = (p.x - x) ** 2 + (p.z - z) ** 2 + 25; // +25: рядом с точкой рельеф гладкий, без шипов
    const k = 1 / (d2 * d2);
    s += p.y * k; w += k;
  }
  return w ? s / w : 0;
}

export type Plate = { floor: string; y: number; box: [number, number, number, number] | null };

/** Плиты этажей: каждому зданию из mapFloors — своя высота по точкам внутри него */
export function floorPlates(name: string, pts: P3[]): Plate[] {
  const out: Plate[] = [];
  for (const f of floorList(name)) for (const e of f.ext) for (const b of e.b || [null]) {
    const ys = pts.filter((p) => p.y >= e.h[0] && p.y < e.h[1]
      && (!b || (p.x >= Math.min(b[0], b[2]) && p.x <= Math.max(b[0], b[2]) && p.z >= Math.min(b[1], b[3]) && p.z <= Math.max(b[1], b[3])))).map((p) => p.y);
    // Нет точек и нет нижней границы — высоту не выдумываем
    if (!ys.length && Math.abs(e.h[0]) >= 500) continue;
    out.push({ floor: f.id, y: ys.length ? quantile(ys, 0.1) - 0.3 : e.h[0], box: b });
  }
  return out;
}

export type Cell = { x: number; z: number; y: number; level: number };

/** Карта без картинки (Лаборатория, Лабиринт, Ледокол…): пол там, где рядом есть точки. Уровень — этаж, а без этажей — слой высоты */
export function floorCells(name: string, pts: P3[], size = 4, reach = 6, step = 3.2): Cell[] {
  const order = ['', ...floorList(name).map((f) => f.id)];
  const low = quantile(pts.map((p) => p.y), 0);
  const levels = new Map<number, P3[]>();
  for (const p of pts) {
    const l = order.length > 1 ? order.indexOf(floorOf(name, p.x, p.y, p.z)) : Math.floor((p.y - low) / step);
    const a = levels.get(l);
    if (a) a.push(p); else levels.set(l, [p]);
  }
  const out: Cell[] = [];
  for (const [level, list] of levels) {
    const y = quantile(list.map((p) => p.y), 0.1) - 0.3;
    const seen = new Set<string>();
    const r = Math.ceil(reach / size);
    for (const p of list) {
      const cx = Math.round(p.x / size), cz = Math.round(p.z / size);
      for (let i = cx - r; i <= cx + r; i++) for (let j = cz - r; j <= cz + r; j++) {
        const k = i + ':' + j;
        if (seen.has(k) || Math.hypot(i * size - p.x, j * size - p.z) > reach) continue;
        seen.add(k); out.push({ x: i * size, z: j * size, y, level });
      }
    }
  }
  return out;
}

/** Вырезает из SVG группы с этими id (вместе с вложенными) — контуры зданий. Стили убраны: нужны только формы */
export function pickGroups(svg: string, want: RegExp): string {
  const re = /<(\/?)g\b([^>]*?)(\/?)>/gi;
  const out: string[] = [];
  let depth = 0, start = -1, m: RegExpExecArray | null;
  while ((m = re.exec(svg))) {
    if (m[3] === '/') continue;
    if (m[1]) {
      if (start >= 0 && --depth === 0) { out.push(svg.slice(start, re.lastIndex)); start = -1; }
    } else if (start >= 0) depth++;
    else {
      const id = /\sid="([^"]*)"/.exec(m[2])?.[1];
      if (id && want.test(id)) { start = m.index; depth = 1; }
    }
  }
  return out.join('').replace(/\s(style|class)="[^"]*"/gi, '');
}

/** Точка внутри контура */
export function inside(poly: { x: number; y: number }[], x: number, y: number): boolean {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) r = !r;
  }
  return r;
}
