// 3D-модель предмета из его картинки. Модели игры брать нельзя, поэтому объём строим сами: силуэт режем на слои,
// к краям слой уже — получается округлая форма. Слои рисуем на обычном canvas аффинными преобразованиями:
// картинки tarkov.dev приходят без CORS, в WebGL их загрузить нельзя, а нарисовать на canvas — можно.
import type { Item } from './api';

/** Толщина и скругление края в долях от большей стороны картинки */
export function itemDepth(it: Pick<Item, 'types' | 'width' | 'height'>): { depth: number; round: number } {
  const t = new Set(it.types);
  if (t.has('poster')) return { depth: 0.008, round: 0.004 };
  if (t.has('keys')) return { depth: 0.03, round: 0.012 };
  if (t.has('armorPlate')) return { depth: 0.06, round: 0.03 };
  if (t.has('gun') || t.has('preset')) return { depth: 0.075, round: 0.035 };
  if (t.has('ammo')) return { depth: 0.11, round: 0.055 };
  if (t.has('mods') || t.has('suppressor')) return { depth: 0.1, round: 0.05 };
  if (t.has('backpack') || t.has('container') || t.has('helmet') || t.has('rig') || t.has('armor')) return { depth: 0.24, round: 0.1 };
  return { depth: 0.16, round: 0.07 };
}

export type Slice = { inset: number; from: number; to: number };

/** Слои одной половины: от середины (полный силуэт) к лицу (сужен на round). Профиль — четверть эллипса */
export function slices(depth: number, round: number, n: number): Slice[] {
  const half = depth / 2, out: Slice[] = [];
  const z = (inset: number) => half * Math.sqrt(Math.max(0, 1 - (1 - inset / round) ** 2));
  for (let i = 0; i < n; i++) {
    const a = (round * i) / n, b = (round * (i + 1)) / n;
    out.push({ inset: a, from: z(a), to: z(b) });
  }
  return out;
}

export type View3 = { yaw: number; pitch: number; zoom: number };

/** Ортогональная проекция плоскости слоя: матрица для (u, v), сдвиг на единицу глубины и знак — какая сторона ближе */
export function project3(v: View3) {
  const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw), cp = Math.cos(v.pitch), sp = Math.sin(v.pitch);
  return { a: cy, b: sy * sp, c: 0, d: cp, dx: sy, dy: -cy * sp, front: cy * cp };
}

export const clampZoom = (z: number) => Math.min(6, Math.max(0.6, z));
export const clampPitch = (p: number) => Math.min(1.35, Math.max(-1.35, p));
