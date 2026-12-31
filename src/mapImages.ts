// Картинки карт tarkov.dev: какие игровые координаты они покрывают и как их повернуть. Общее для 2D (MapView) и 3D (Map3D).
import { mapKey } from './mapFloors';

/**
 * Растровая карта из плиток (как у tarkov.dev для Лаборатории, Лабиринта и Ледокола — SVG у них нет).
 * Плитка {z}/{x}/{y}: пиксель = 2^z · (a·sx + b, c·sy + d), где (sx, sy) — наши координаты после project().
 */
export type Tiles = {
  url: string;              // шаблон с {z}/{x}/{y}
  size: number;             // сторона плитки в пикселях
  min: number; max: number; // уровни масштаба, которые есть на сервере
  transform: [number, number, number, number]; // [a, b, c, d] из maps.json tarkov.dev
};

export type MapImage = {
  svg?: string;             // файл в https://assets.tarkov.dev/maps/svg/
  tiles?: Tiles;            // вместо SVG — плитки
  rotation: number;         // поворот координат, как в tarkov.dev
  bounds: [[number, number], [number, number]]; // [[x1, z1], [x2, z2]] — какие игровые координаты покрывает картинка
  // Этажи (слои SVG, плитки Лаборатории и Ледокола, высоты) — в mapFloors.ts / mapFloorsData.ts
};

const LABS_TILES = 'https://assets.tarkov.dev/maps/labs_v4/';

// Параметры взяты из открытого репозитория tarkov.dev (src/data/maps.json)
export const IMAGES: Record<string, MapImage> = {
  customs: { svg: 'Customs.svg', rotation: 180, bounds: [[698, -307], [-372, 237]] },
  factory: { svg: 'Factory.svg', rotation: 90, bounds: [[77, -64.5], [-65.5, 67.4]] },
  'ground-zero': { svg: 'GroundZero.svg', rotation: 180, bounds: [[249, -124], [-99, 364]] },
  interchange: { svg: 'Interchange.svg', rotation: 180, bounds: [[598, -442], [-433, 426]] },
  lighthouse: { svg: 'Lighthouse.svg', rotation: 180, bounds: [[515, -998], [-545, 725]] },
  // Границы — как в текущем maps.json tarkov.dev (старые [[289, -274], [-303, 272]] сдвигали точки по вертикали)
  reserve: { svg: 'Reserve.svg', rotation: 180, bounds: [[289, -293], [-303, 244]] },
  shoreline: { svg: 'Shoreline.svg', rotation: 180, bounds: [[504, -415], [-1056, 618]] },
  'streets-of-tarkov': { svg: 'StreetsOfTarkov.svg', rotation: 180, bounds: [[323, -295], [-280, 532]] },
  terminal: { svg: 'Terminal.svg', rotation: 180, bounds: [[463, -580], [-433, 475]] },
  woods: { svg: 'Woods.svg', rotation: 180, bounds: [[646, -914], [-761, 442]] },
  // Плитки tarkov.dev (карта — Tarkov.dev). «Конца пути» здесь нет: схемы у tarkov.dev пока нет
  'the-lab': { rotation: 270, bounds: [[-80, -477], [-287, -193]],
    tiles: { url: LABS_TILES + '1st/{z}/{x}/{y}.png', size: 175, min: 2, max: 6, transform: [0.575, 281.2, 0.575, 193.7] } },
  'the-labyrinth': { rotation: 270, bounds: [[-52, -37], [53, 76]],
    tiles: { url: 'https://assets.tarkov.dev/maps/labyrinth/main/{z}/{x}/{y}.png', size: 256, min: 1, max: 6, transform: [2.115, 85.5, 2.115, 128] } },
  // Плитки Ледокола лежат на отдельном домене (он разрешён в CSP, index.html). Основа — палуба 0, остальные — в mapFloorsData.ts
  icebreaker: { rotation: 180, bounds: [[21.9, -90.7], [-22.1, 90.2]],
    tiles: { url: 'https://maps.tarkov.dev/icebreaker/0_infirmary/{z}/{x}/{y}.png', size: 256, min: 1, max: 6,
      transform: [1.4151464897733554, 30.99170812603648, 1.4151464897733554, 128.35378662244335] } },
};

export const mapImage = (normalizedName: string): MapImage | undefined => IMAGES[mapKey(normalizedName)];

/** Проекция игровых (x, z) на картинку, как в tarkov.dev: поворот, затем «север вверх» */
export function projector(rotation = 0) {
  const a = (rotation * Math.PI) / 180;
  const cos = Math.round(Math.cos(a)), sin = Math.round(Math.sin(a));
  return (x: number, z: number): [number, number] => [x * cos - z * sin, -(x * sin + z * cos)];
}

/** Прямоугольник картинки в координатах после projector() */
export function imageRect(cfg: MapImage) {
  const project = projector(cfg.rotation);
  const [p1, p2] = [project(cfg.bounds[0][0], cfg.bounds[0][1]), project(cfg.bounds[1][0], cfg.bounds[1][1])];
  return { x: Math.min(p1[0], p2[0]), y: Math.min(p1[1], p2[1]), w: Math.abs(p1[0] - p2[0]), h: Math.abs(p1[1] - p2[1]) };
}

/** Точка на картинке карты (с запасом 10 %). В данных бывают точки с координатами чужой карты; карты без картинки не проверяем */
export function inMapArea(normalizedName: string, p: { x: number; z: number }): boolean {
  const cfg = mapImage(normalizedName);
  if (!cfg) return true;
  const r = imageRect(cfg), [x, y] = projector(cfg.rotation)(p.x, p.z);
  return x > r.x - r.w * 0.1 && x < r.x + r.w * 1.1 && y > r.y - r.h * 0.1 && y < r.y + r.h * 1.1;
}

// ---------- загрузка SVG ----------
const svgText = new Map<string, Promise<string>>();
export function fetchSvg(file: string) {
  if (!svgText.has(file)) {
    const p = fetch('https://assets.tarkov.dev/maps/svg/' + file).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); });
    p.catch(() => svgText.delete(file));
    svgText.set(file, p);
  }
  return svgText.get(file)!;
}

/**
 * Убирает из SVG этажи, которые сейчас не показаны (группы верхнего уровня с этими id).
 * Остальное — земля и интерьеры первых этажей (у Shebuka это, например, First_Floor на Таможне и Берегу) —
 * остаётся всегда, как у tarkov.dev.
 * Работаем со строкой, а не через DOMParser: так браузер не применяет к разбору правила CSP страницы.
 * Картинка показывается через <image>, где скрипты не выполняются; на всякий случай вырезаем их и обработчики.
 */
export function dropLayers(svg: string, hide: string[]): string {
  let s = svg.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '');
  const re = /<(\/?)(svg|g)\b[^>]*?(\/?)>/gi;
  const cut: [number, number][] = [];
  let depth = 0; let start = -1; let drop = false; let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const closing = m[1] === '/', selfClose = m[3] === '/', tag = m[2].toLowerCase();
    if (!closing) {
      if (tag === 'g' && depth === 1) {
        const id = /\sid="([^"]*)"/.exec(m[0])?.[1];
        drop = !!id && hide.includes(id); start = m.index;
        if (selfClose) { if (drop) cut.push([start, re.lastIndex]); continue; }
      }
      if (!selfClose) depth++;
    } else {
      depth--;
      if (tag === 'g' && depth === 1 && drop) { cut.push([start, re.lastIndex]); drop = false; }
    }
  }
  for (let i = cut.length - 1; i >= 0; i--) s = s.slice(0, cut[i][0]) + s.slice(cut[i][1]);
  return s;
}
