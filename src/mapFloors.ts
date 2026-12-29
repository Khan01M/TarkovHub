// Этажи многоуровневых карт: на каком этаже точка (квест, босс, ключ, лут, игрок) и как этот этаж назвать.
// Правило как у tarkov.dev: точка на этаже, если её высота в диапазоне этажа и (если у этажа заданы здания)
// она внутри одного из прямоугольников. Не подошла ни к одному этажу — она на земле (1 этаж и улица).
import { FLOORS } from './mapFloorsData';

export type FloorDef = {
  /** id слоя: группа в SVG (svg: true), папка плиток (url) или свой id этажа без картинки */
  id: string;
  name: string;
  /** Метка на значке булавки: «2», «3», «−1» */
  short: string;
  svg?: boolean;
  url?: string;
  ext: { h: [number, number]; b?: [number, number, number, number][] }[];
};
export type MapFloors = { ground: string; floors: FloorDef[] };

// Варианты карт с той же местностью
const ALIAS: Record<string, string> = {
  'night-factory': 'factory', 'infected-factory': 'factory', 'ground-zero-21': 'ground-zero',
  'the-lab-dark': 'the-lab', 'infected-lab': 'the-lab',
};
export const mapKey = (normalizedName: string) => ALIAS[normalizedName] || normalizedName;

export function floorsOf(normalizedName: string): MapFloors | undefined {
  return FLOORS[mapKey(normalizedName)];
}

/** Номер этажа по метке: в «−1» стоит типографский минус, Number его не понимает */
const level = (f: FloorDef) => Number(f.short.replace('−', '-'));

/** Этажи для выбора: сначала подземные, затем снизу вверх */
export function floorList(normalizedName: string): FloorDef[] {
  const f = floorsOf(normalizedName)?.floors || [];
  return [...f].sort((a, b) => level(a) - level(b));
}

const inBox = (x: number, z: number, [x1, z1, x2, z2]: [number, number, number, number]) =>
  x >= Math.min(x1, x2) && x <= Math.max(x1, x2) && z >= Math.min(z1, z2) && z <= Math.max(z1, z2);

/** id этажа точки или '' — земля. Без высоты (старые данные) точка считается на земле. */
export function floorOf(normalizedName: string, x: number, y: number | undefined, z: number): string {
  if (y == null || !Number.isFinite(y)) return '';
  const mf = floorsOf(normalizedName);
  if (!mf) return '';
  for (const f of mf.floors) {
    for (const e of f.ext) {
      if (y < e.h[0] || y >= e.h[1]) continue;
      if (!e.b || e.b.some((b) => inBox(x, z, b))) return f.id;
    }
  }
  return '';
}

export function floorDef(normalizedName: string, id: string): FloorDef | undefined {
  return id ? floorsOf(normalizedName)?.floors.find((f) => f.id === id) : undefined;
}

/** Название этажа: «2 этаж», «Подвалы»; для земли — «1 этаж и улица» */
export function floorName(normalizedName: string, id: string): string {
  return floorDef(normalizedName, id)?.name || floorsOf(normalizedName)?.ground || '';
}

/**
 * Где точки квеста по этажам — для плашки: «2 на 3 этаже, 1 на улице».
 * Возвращает этажи в порядке floorList, земля первой; пусто, если у карты нет этажей.
 */
export function floorSpread(normalizedName: string, ids: string[]): { id: string; name: string; n: number }[] {
  const mf = floorsOf(normalizedName);
  if (!mf) return [];
  const count = new Map<string, number>();
  for (const id of ids) count.set(id, (count.get(id) || 0) + 1);
  const order = ['', ...floorList(normalizedName).map((f) => f.id)];
  return order.filter((id) => count.has(id)).map((id) => ({ id, name: floorName(normalizedName, id), n: count.get(id)! }));
}
