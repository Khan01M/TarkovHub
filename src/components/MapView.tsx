// Карта местности: SVG-карты tarkov.dev (автор — Shebuka, github.com/the-hideout/tarkov-dev-svg-maps,
// лицензия CC BY-NC-SA 4.0 — только некоммерческое использование, с указанием автора).
// Поверх карты — выходы, спавны, точки квестов и ваша позиция. Колёсиком/щипком — масштаб, перетаскиванием — сдвиг.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Pos } from '../position';
import { PinMark, QuestPin } from './Pin';
import type { LootPoint } from '../loot';
import { lootTier } from '../loot';
import type { Poi } from '../mapLayers';
import { POI_META } from '../mapLayers';
import { useModalHistory } from '../modalHistory';

/**
 * Растровая карта из плиток (как у tarkov.dev для Лаборатории и Лабиринта — SVG у них нет).
 * Плитка {z}/{x}/{y}: пиксель = 2^z · (a·sx + b, c·sy + d), где (sx, sy) — наши координаты после project().
 */
type Tiles = {
  url: string;              // шаблон с {z}/{x}/{y}
  size: number;             // сторона плитки в пикселях
  min: number; max: number; // уровни масштаба, которые есть на сервере
  transform: [number, number, number, number]; // [a, b, c, d] из maps.json tarkov.dev
};

type MapImage = {
  svg?: string;             // файл в https://assets.tarkov.dev/maps/svg/
  base?: string;            // основной слой (id группы в SVG)
  tiles?: Tiles;            // вместо SVG — плитки
  rotation: number;         // поворот координат, как в tarkov.dev
  bounds: [[number, number], [number, number]]; // [[x1, z1], [x2, z2]] — какие игровые координаты покрывает картинка
  /** Этажи: у SVG — id группы, у плиток — свой шаблон url (рисуется поверх основного слоя) */
  floors?: { id: string; name: string; url?: string }[];
};

const LABS_TILES = 'https://assets.tarkov.dev/maps/labs_v4/';

// Параметры взяты из открытого репозитория tarkov.dev (src/data/maps.json)
const IMAGES: Record<string, MapImage> = {
  customs: { svg: 'Customs.svg', base: 'Ground_Level', rotation: 180, bounds: [[698, -307], [-372, 237]],
    floors: [{ id: 'Underground_Level', name: 'Подвалы' }, { id: 'First_Floor', name: '2 этаж' }, { id: 'Second_Floor', name: '3 этаж' }, { id: 'Third_Floor', name: '4 этаж' }] },
  factory: { svg: 'Factory.svg', base: 'Ground_Floor', rotation: 90, bounds: [[77, -64.5], [-65.5, 67.4]],
    floors: [{ id: 'Basement', name: 'Подвал' }, { id: 'Second_Floor', name: '2 этаж' }, { id: 'Third_Floor', name: '3 этаж' }] },
  'ground-zero': { svg: 'GroundZero.svg', base: 'Ground_Level', rotation: 180, bounds: [[249, -124], [-99, 364]],
    floors: [{ id: 'Underground_Level', name: 'Подземный уровень' }, { id: 'First_Floor', name: '2 этаж' }, { id: 'Second_Floor', name: '3 этаж' }, { id: 'Third_Floor', name: '4 этаж' }] },
  interchange: { svg: 'Interchange.svg', base: 'Ground_Level', rotation: 180, bounds: [[598, -442], [-433, 426]],
    floors: [{ id: 'First_Floor', name: '2 этаж' }, { id: 'Second_Floor', name: '3 этаж' }] },
  lighthouse: { svg: 'Lighthouse.svg', base: 'Ground_Level', rotation: 180, bounds: [[515, -998], [-545, 725]] },
  // Границы — как в текущем maps.json tarkov.dev (старые [[289, -274], [-303, 272]] сдвигали точки по вертикали)
  reserve: { svg: 'Reserve.svg', base: 'Ground_Level', rotation: 180, bounds: [[289, -293], [-303, 244]],
    floors: [{ id: 'Bunkers', name: 'Бункеры' }] },
  shoreline: { svg: 'Shoreline.svg', base: 'Ground_Level', rotation: 180, bounds: [[504, -415], [-1056, 618]],
    floors: [{ id: 'Underground_Level', name: 'Подвалы' }, { id: 'First_Floor', name: '2 этаж' }, { id: 'Second_Floor', name: '3 этаж' }, { id: 'Third_Floor', name: '4 этаж' }] },
  'streets-of-tarkov': { svg: 'StreetsOfTarkov.svg', base: 'Ground_Level', rotation: 180, bounds: [[323, -295], [-280, 532]],
    floors: [{ id: 'Underground_Level', name: 'Подземный уровень' }, { id: 'First_Floor', name: '2 этаж' }, { id: 'Second_Floor', name: '3 этаж' }, { id: 'Third_Floor', name: '4 этаж' }, { id: 'Fourth_Floor', name: '5 этаж' }, { id: 'Fifth_Floor', name: '6 этаж' }] },
  terminal: { svg: 'Terminal.svg', base: 'Ground_Level', rotation: 180, bounds: [[463, -580], [-433, 475]],
    floors: [{ id: 'First_Floor', name: '2 этаж' }] },
  woods: { svg: 'Woods.svg', base: 'Ground_Level', rotation: 180, bounds: [[646, -914], [-761, 442]] },
  // Плитки tarkov.dev (карта — Tarkov.dev). Ледокола здесь нет: у tarkov.dev для него границы-заглушка
  'the-lab': { rotation: 270, bounds: [[-80, -477], [-287, -193]],
    tiles: { url: LABS_TILES + '1st/{z}/{x}/{y}.png', size: 175, min: 2, max: 6, transform: [0.575, 281.2, 0.575, 193.7] },
    floors: [{ id: '2nd', name: '2 уровень', url: LABS_TILES + '2nd/{z}/{x}/{y}.png' }, { id: 'technical', name: 'Технический', url: LABS_TILES + 'technical/{z}/{x}/{y}.png' }] },
  'the-labyrinth': { rotation: 270, bounds: [[-52, -37], [53, 76]],
    tiles: { url: 'https://assets.tarkov.dev/maps/labyrinth/main/{z}/{x}/{y}.png', size: 256, min: 1, max: 6, transform: [2.115, 85.5, 2.115, 128] } },
};
// Варианты карт, у которых та же местность
const ALIAS: Record<string, string> = {
  'night-factory': 'factory', 'infected-factory': 'factory', 'ground-zero-21': 'ground-zero',
  'the-lab-dark': 'the-lab', 'infected-lab': 'the-lab',
};

/** Какие плитки рисовать: уровень по экранной плотности, только те, что попадают в окно и в границы карты */
export function tilesFor(t: Tiles, view: { x: number; y: number; w: number; h: number }, area: { x: number; y: number; w: number; h: number }, pxPerUnit: number, level?: number) {
  const [a, b, c, d] = t.transform;
  const z = level ?? Math.min(t.max, Math.max(t.min, Math.ceil(Math.log2(Math.max(1e-6, pxPerUnit) / a))));
  const k = 2 ** z;
  const x0 = Math.max(view.x, area.x), x1 = Math.min(view.x + view.w, area.x + area.w);
  const y0 = Math.max(view.y, area.y), y1 = Math.min(view.y + view.h, area.y + area.h);
  if (x1 <= x0 || y1 <= y0) return { z, list: [] as { x: number; y: number; sx: number; sy: number; sw: number; sh: number }[] };
  const tx0 = Math.max(0, Math.floor((k * (a * x0 + b)) / t.size)), tx1 = Math.floor((k * (a * x1 + b)) / t.size);
  const ty0 = Math.max(0, Math.floor((k * (c * y0 + d)) / t.size)), ty1 = Math.floor((k * (c * y1 + d)) / t.size);
  const sw = t.size / (k * a), sh = t.size / (k * c);
  const list = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    list.push({ x: tx, y: ty, sx: (tx * t.size) / k / a - b / a, sy: (ty * t.size) / k / c - d / c, sw, sh });
  }
  return { z, list };
}

export function hasMapImage(normalizedName: string) { return !!IMAGES[ALIAS[normalizedName] || normalizedName]; }

// ---------- загрузка SVG ----------
const svgText = new Map<string, Promise<string>>();
function fetchSvg(file: string) {
  if (!svgText.has(file)) {
    const p = fetch('https://assets.tarkov.dev/maps/svg/' + file).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); });
    p.catch(() => svgText.delete(file));
    svgText.set(file, p);
  }
  return svgText.get(file)!;
}

/**
 * Оставляет в SVG только основной слой и выбранный этаж (группы верхнего уровня с id).
 * Работаем со строкой, а не через DOMParser: так браузер не применяет к разбору правила CSP страницы.
 * Картинка показывается через <image>, где скрипты не выполняются; на всякий случай вырезаем их и обработчики.
 */
function keepLayers(svg: string, keep: string[]): string {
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
        drop = !!id && !keep.includes(id); start = m.index;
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

/** Готовит картинку карты и отдаёт blob-ссылку для <image>. */
function useMapImage(cfg: MapImage | undefined, floor: string) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setUrl(null); setFailed(false);
    if (!cfg?.svg) return;
    let alive = true; let made: string | null = null;
    fetchSvg(cfg.svg).then((text) => {
      if (!alive) return;
      const out = keepLayers(text, [cfg.base || '', floor]);
      made = URL.createObjectURL(new Blob([out], { type: 'image/svg+xml' }));
      setUrl(made);
    }).catch(() => alive && setFailed(true));
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [cfg, floor]);
  return { url, failed };
}

const FACTION: Record<string, string> = { pmc: '#5fbf6a', scav: '#d9b84a', shared: '#4fa3d9' };

// Сенсорный экран: на странице карта пропускает вертикальную прокрутку (touch-action: pan-y в r3-raid.css),
// а жесты — в режиме «На весь экран»
const isCoarse = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

/**
 * Кнопка ✕ полноэкранной карты. Пока она смонтирована, «Назад» и Esc закрывают режим (как окно предмета),
 * а страница под картой не прокручивается.
 */
function FsClose({ onClose }: { onClose: () => void }) {
  const close = useModalHistory(onClose);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = prev; };
  }, [close]);
  return <button ref={ref} className="btn ghost small map-fs-close" onClick={close} aria-label="Закрыть полноэкранную карту" title="Закрыть (Esc)">✕</button>;
}


/** Особая точка на карте (например, переход на Терминал): ромб с подписью и, если есть, контур зоны */
export type MapMark = { x: number; z: number; label: string; outline?: [number, number][] };

/**
 * Откуда прокрутка: колесо мыши (крупные целые шаги), щипок на тачпаде (ctrlKey) или два пальца на тачпаде
 * (мелкие частые события, часто с deltaX). Раньше любое событие масштабировало карту на 20% — тачпад шлёт десятки
 * событий в секунду, и карта «бегала» под курсором.
 */
export function wheelKind(e: Pick<WheelEvent, 'ctrlKey' | 'deltaX' | 'deltaY' | 'deltaMode'>): 'mouse' | 'pinch' | 'pan' {
  if (e.ctrlKey) return 'pinch';
  if (e.deltaMode !== 0) return 'mouse'; // строки/страницы — это колесо
  if (e.deltaX !== 0 || !Number.isInteger(e.deltaY) || Math.abs(e.deltaY) < 40) return 'pan';
  return 'mouse';
}

/** Множитель масштаба (>1 — отдалить): плавный, по величине прокрутки, не больше ±20% за событие */
export function wheelZoom(e: Pick<WheelEvent, 'deltaY' | 'deltaMode'>, kind: 'mouse' | 'pinch' | 'pan'): number {
  const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
  const f = Math.exp(dy * (kind === 'pinch' ? 0.01 : 0.0018));
  return Math.min(1.2, Math.max(1 / 1.2, f));
}

export default function MapView({ map, track, show, quests = [], selected, onSelect, focus, marks = [], below, onFsChange, loot = [], selLoot = null, onLoot, pois = [], selPoi = null, onPoi, myMarks = [], onMapClick }: {
  map: any; track: Pos[]; show: Record<string, boolean>; quests?: QuestPin[];
  selected?: string | null; onSelect?: (id: string | null) => void; focus?: { n: number; pts: [number, number][] } | null;
  marks?: MapMark[];
  /** Под картой внутри её обёртки (плашка выбранного квеста) — так она видна и в полноэкранном режиме */
  below?: ReactNode;
  /** Вход в полноэкранный режим и выход из него (странице — чтобы не прокручивать себя под картой) */
  onFsChange?: (fs: boolean) => void;
  /** Точки возможного дорогого лута; selLoot — индекс выбранной */
  loot?: LootPoint[]; selLoot?: number | null; onLoot?: (i: number | null) => void;
  /** Слои справки (боссы, схроны, ключи…); selPoi — индекс выбранной точки */
  pois?: Poi[]; selPoi?: number | null; onPoi?: (i: number | null) => void;
  /** Свои метки игрока; onMapClick — клик по пустому месту карты в игровых координатах (режим «поставить метку») */
  myMarks?: { x: number; z: number; n: number }[]; onMapClick?: (x: number, z: number) => void;
}) {
  const cfg = IMAGES[ALIAS[map.normalizedName] || map.normalizedName];
  const [floor, setFloor] = useState('');
  useEffect(() => setFloor(''), [map.id]);
  const { url, failed } = useMapImage(cfg, floor);

  // Проекция игровых координат на картинку (как в tarkov.dev: поворот, затем «север вверх»)
  const project = useMemo(() => {
    const a = ((cfg?.rotation || 0) * Math.PI) / 180;
    const cos = Math.round(Math.cos(a)), sin = Math.round(Math.sin(a));
    return (x: number, z: number): [number, number] => [x * cos - z * sin, -(x * sin + z * cos)];
  }, [cfg]);
  const unproject = useMemo(() => {
    const a = ((cfg?.rotation || 0) * Math.PI) / 180;
    const c = Math.round(Math.cos(a)), sn = Math.round(Math.sin(a));
    return (sx: number, sy: number): [number, number] => { const b = -sy; return [sx * c + b * sn, -sx * sn + b * c]; };
  }, [cfg]);
  const rect = useMemo(() => {
    if (!cfg) return { x: 0, y: 0, w: 1, h: 1 };
    const [p1, p2] = [project(cfg.bounds[0][0], cfg.bounds[0][1]), project(cfg.bounds[1][0], cfg.bounds[1][1])];
    const x = Math.min(p1[0], p2[0]), y = Math.min(p1[1], p2[1]);
    return { x, y, w: Math.abs(p1[0] - p2[0]), h: Math.abs(p1[1] - p2[1]) };
  }, [cfg, project]);

  // Масштаб и сдвиг через viewBox
  const full = useMemo(() => ({ x: rect.x, y: rect.y, w: rect.w, h: rect.h }), [rect]);
  const [vb, setVb] = useState(full);
  useEffect(() => setVb(full), [full]);
  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(false);
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const k = vb.w / full.w; // 1 — вся карта; меньше — приближено

  const zoomAt = (factor: number, cx?: number, cy?: number) => {
    setVb((v) => {
      const w = Math.min(full.w * 1.2, Math.max(full.w / 12, v.w * factor));
      const h = (w / v.w) * v.h;
      const px = cx ?? v.x + v.w / 2, py = cy ?? v.y + v.h / 2;
      return { x: px - ((px - v.x) * w) / v.w, y: py - ((py - v.y) * h) / v.h, w, h };
    });
  };
  const toWorld = (clientX: number, clientY: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    // preserveAspectRatio="xMidYMid meet": учитываем поля
    const s = Math.min(r.width / vb.w, r.height / vb.h);
    const ox = (r.width - vb.w * s) / 2, oy = (r.height - vb.h * s) / 2;
    return [vb.x + (clientX - r.left - ox) / s, vb.y + (clientY - r.top - oy) / s];
  };
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const kind = wheelKind(e);
      if (kind === 'pan') {
        // Тачпад: два пальца двигают карту, а не масштабируют её на каждом мелком событии
        const r = el.getBoundingClientRect();
        const s = Math.min(r.width / vb.w, r.height / vb.h);
        setVb((v) => ({ ...v, x: v.x + e.deltaX / s, y: v.y + e.deltaY / s }));
        return;
      }
      const [wx, wy] = toWorld(e.clientX, e.clientY);
      zoomAt(wheelZoom(e, kind), wx, wy);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });
  // Полноэкранный режим (для сенсорных экранов): тот же <svg>, обёртка position: fixed — масштаб и сдвиг сохраняются
  const [fs, setFs] = useState(false);
  const [coarse] = useState(isCoarse);
  useEffect(() => setFs(false), [map.id]);
  useEffect(() => { pointers.current.clear(); dragged.current = false; }, [fs]);
  // Закрыли полноэкранный режим — фокус обратно на кнопку «На весь экран»
  const fsBtn = useRef<HTMLButtonElement>(null);
  const wasFs = useRef(false);
  useEffect(() => { if (wasFs.current && !fs) fsBtn.current?.focus(); if (wasFs.current !== fs) onFsChange?.(fs); wasFs.current = fs; }, [fs]);
  const onDown = (e: React.PointerEvent) => { pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); dragged.current = false; downAt.current = { x: e.clientX, y: e.clientY }; };
  // pointercancel приходит и тогда, когда браузер забрал жест себе (touch-action: pan-y — прокрутка страницы):
  // просто забываем палец, состояние перетаскивания сбросится на следующем касании
  const onUp = (e: React.PointerEvent) => { pointers.current.delete(e.pointerId); if (!pointers.current.size) downAt.current = null; };
  const onMove = (e: React.PointerEvent) => {
    // Сенсорный экран вне полноэкранного режима: карту жестами не двигаем (листается страница), тапы по булавкам работают
    if (coarse && !fs) return;
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    if (downAt.current && Math.hypot(e.clientX - downAt.current.x, e.clientY - downAt.current.y) > 5) {
      if (!dragged.current) svgRef.current?.setPointerCapture?.(e.pointerId);
      dragged.current = true;
    }
    if (!dragged.current && pointers.current.size === 1) return;
    const r = svgRef.current!.getBoundingClientRect();
    const s = Math.min(r.width / vb.w, r.height / vb.h);
    if (pointers.current.size === 1) {
      const dx = (e.clientX - prev.x) / s, dy = (e.clientY - prev.y) / s;
      setVb((v) => ({ ...v, x: v.x - dx, y: v.y - dy }));
    } else if (pointers.current.size === 2) {
      const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)![1];
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y), d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (d0 > 0 && d1 > 0) { const [wx, wy] = toWorld((e.clientX + other.x) / 2, (e.clientY + other.y) / 2); zoomAt(d0 / d1, wx, wy); }
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  // Показать точки выбранного квеста: приближаем так, чтобы все поместились
  useEffect(() => {
    if (!focus?.pts.length) return;
    const pr = focus.pts.map(([x, z]) => project(x, z));
    const minX = Math.min(...pr.map((p) => p[0])), maxX = Math.max(...pr.map((p) => p[0]));
    const minY = Math.min(...pr.map((p) => p[1])), maxY = Math.max(...pr.map((p) => p[1]));
    const aspect = full.h / full.w;
    let w = Math.max(full.w / 4, (maxX - minX) * 1.6, ((maxY - minY) * 1.6) / aspect);
    w = Math.min(w, full.w);
    const h = w * aspect;
    setVb({ x: (minX + maxX) / 2 - w / 2, y: (minY + maxY) / 2 - h / 2, w, h });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n]);

  const extracts = (map.extracts || []).filter((e: any) => e.position && show[e.faction] !== false);
  const spawns = show.spawns ? (map.spawns || []).filter((s: any) => s.position) : [];
  const last = track[track.length - 1];
  // Размеры значков постоянны на экране: компенсируем масштаб
  const u = (full.w / 800) * k;

  // Плитки: нужна экранная плотность (пикселей на единицу карты) — следим за размером <svg>
  const [box, setBox] = useState({ w: 800, h: 600 });
  useEffect(() => {
    const el = svgRef.current;
    if (!el || !cfg?.tiles || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.width && r.height) setBox({ w: r.width, h: r.height }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [cfg, fs]);
  const tileLayers = useMemo(() => {
    const t = cfg?.tiles;
    if (!t) return [];
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const s = Math.min(box.w / vb.w, box.h / vb.h);
    const ppu = s * dpr;
    // Видно больше, чем viewBox: при «meet» по одной оси остаются поля — плитки нужны и там
    const vw = box.w / s, vh = box.h / s;
    const seen = { x: vb.x + vb.w / 2 - vw / 2, y: vb.y + vb.h / 2 - vh / 2, w: vw, h: vh };
    // Подложка — самый мелкий уровень целиком (пока грузятся крупные плитки, карта не пустая)
    const under = tilesFor(t, full, rect, 0, t.min);
    const sharp = tilesFor(t, seen, rect, ppu);
    const floorUrl = cfg?.floors?.find((f) => f.id === floor)?.url;
    const layers = [{ key: 'u', url: t.url, ...under }];
    if (sharp.z !== under.z) layers.push({ key: 's', url: t.url, ...sharp });
    if (floorUrl) layers.push({ key: 'f', url: floorUrl, ...sharp });
    return layers;
  }, [cfg, floor, vb, full, rect, box]);
  const hasSel = !!selected && quests.some((q) => q.taskId === selected);
  // Подпись с названием квеста — одна, над самой верхней булавкой (раньше дублировалась над каждой)
  const order = quests.map((q, i) => ({ q, i })).sort((a, b) => (a.q.taskId === selected ? 1 : 0) - (b.q.taskId === selected ? 1 : 0));
  let labelAt = -1;
  if (hasSel) { let top = Infinity; for (const { q, i } of order) if (q.taskId === selected) { const y = project(q.x, q.z)[1]; if (y < top) { top = y; labelAt = i; } } }

  return (
    <div className={fs ? 'map-wrap map-fs' : 'map-wrap'} role={fs ? 'dialog' : undefined} aria-modal={fs || undefined} aria-label={fs ? `Карта ${map.name}` : undefined}>
      <div className="map-stage">
      <svg ref={svgRef} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} className={'map-svg map-real' + (hasSel ? ' has-sel' : '')} role="img" aria-label={`Карта ${map.name}`}
        onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={onUp} onPointerMove={onMove}
        onClick={(e) => {
          if (dragged.current) return;
          if (onMapClick) { const [sx, sy] = toWorld(e.clientX, e.clientY); const [x, z] = unproject(sx, sy); onMapClick(x, z); return; }
          if (selected) onSelect?.(null);
          if (selPoi != null) onPoi?.(null);
        }}>
        <rect x={rect.x - rect.w} y={rect.y - rect.h} width={rect.w * 3} height={rect.h * 3} className="map-sea" />
        {url && <image href={url} x={rect.x} y={rect.y} width={rect.w} height={rect.h} preserveAspectRatio="none" />}
        {tileLayers.map((l) => (
          <g key={l.key} className="map-tiles">
            {/* Плитки чуть внахлёст (0,5 %) — иначе между ними видны тонкие щели. Ключ с уровнем:
                при смене уровня старые плитки не мигают всем слоем, а заменяются по одной */}
            {l.list.map((t) => <image key={l.z + '/' + t.x + '/' + t.y} href={l.url.replace('{z}', String(l.z)).replace('{x}', String(t.x)).replace('{y}', String(t.y))}
              x={t.sx} y={t.sy} width={t.sw * 1.005} height={t.sh * 1.005} preserveAspectRatio="none" />)}
          </g>
        ))}
        {loot.map((p, i) => {
          const [x, y] = project(p.x, p.z);
          const on = selLoot === i;
          const r = (on ? 7 : 4.5) * u;
          const pick = (e: { stopPropagation(): void }) => { e.stopPropagation(); if (!dragged.current) onLoot?.(on ? null : i); };
          return p.kind === 'container'
            ? <rect key={'l' + i} x={x - r} y={y - r} width={r * 2} height={r * 2} rx={1.5 * u} className={'loot-box' + (on ? ' on' : '')} strokeWidth={1.5 * u} onClick={pick}><title>{p.label}</title></rect>
            : <circle key={'l' + i} cx={x} cy={y} r={r} className={'loot-pt ' + lootTier(p.value) + (on ? ' on' : '')} strokeWidth={1.5 * u} onClick={pick}><title>{p.items[0]?.name}</title></circle>;
        })}
        {pois.map((p, i) => p.outline && (
          <polygon key={'po' + i} className={'poi-zone poi-' + p.kind} strokeWidth={1.5 * u}
            points={p.outline.map(([ox, oz]) => project(ox, oz).join(',')).join(' ')} />
        ))}
        {pois.map((p, i) => {
          const [x, y] = project(p.x, p.z);
          const on = selPoi === i;
          const pick = (e: { stopPropagation(): void }) => { e.stopPropagation(); if (!dragged.current) onPoi?.(on ? null : i); };
          if (p.kind === 'container') {
            const r = (on ? 5 : 3) * u;
            return <rect key={'p' + i} x={x - r} y={y - r} width={r * 2} height={r * 2} className={'poi-dot poi-container' + (on ? ' on' : '')} strokeWidth={1 * u} onClick={pick}><title>{p.label}</title></rect>;
          }
          const r = (on ? 9 : 7) * u;
          return (
            <g key={'p' + i} className={'poi poi-' + p.kind + (on ? ' on' : '')} onClick={pick}>
              <title>{p.label}</title>
              <circle cx={x} cy={y} r={r} strokeWidth={1.5 * u} />
              <text x={x} y={y + 3.6 * u} style={{ fontSize: 10 * u }}>{POI_META[p.kind].glyph}</text>
            </g>
          );
        })}
        {spawns.map((s: any, i: number) => { const [x, y] = project(s.position.x, s.position.z); return <circle key={'s' + i} cx={x} cy={y} r={3 * u} fill="#bbb" opacity={0.75} />; })}
        {extracts.map((e: any, i: number) => {
          const [x, y] = project(e.position.x, e.position.z);
          return (
            <g key={'e' + i}>
              <circle cx={x} cy={y} r={6 * u} fill={FACTION[e.faction] || '#ccc'} stroke="#0f1110" strokeWidth={2 * u} />
              <text x={x + 9 * u} y={y + 4 * u} className="map-label" style={{ fontSize: 12 * u, strokeWidth: 3 * u }}>{e.name}</text>
            </g>
          );
        })}
        {marks.map((m, i) => {
          const [x, y] = project(m.x, m.z);
          const r = 8 * u;
          return (
            <g key={'m' + i} className="map-mark">
              {m.outline && m.outline.length > 2 && <polygon points={m.outline.map(([ox, oz]) => project(ox, oz).join(',')).join(' ')} strokeWidth={2 * u} />}
              <path d={`M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`} strokeWidth={2 * u} />
              <text x={x + 12 * u} y={y + 4 * u} className="map-label" style={{ fontSize: 13 * u, strokeWidth: 3 * u, fontWeight: 700 }}>{m.label}</text>
            </g>
          );
        })}
        {/* Выбранный квест рисуем последним, чтобы его булавки были сверху */}
        {order.map(({ q, i }) => {
          const [x, y] = project(q.x, q.z);
          return <PinMark key={'q' + i + q.taskId} q={q} x={x} y={y} u={u} selected={selected} showLabel={i === labelAt} onSelect={(id) => { if (!dragged.current) onSelect?.(id); }} />;
        })}
        {myMarks.map((m) => {
          const [x, y] = project(m.x, m.z); const r = 8 * u;
          return (
            <g key={'my' + m.n} className="my-mark">
              <path d={`M${x} ${y}l${-r * 0.7} ${-r * 1.3}a${r * 0.8} ${r * 0.8} 0 1 1 ${r * 1.4} 0z`} strokeWidth={1.5 * u} />
              <text x={x} y={y - r * 1.15} style={{ fontSize: 9 * u }}>{m.n}</text>
            </g>
          );
        })}
        {track.length > 1 && <polyline fill="none" stroke="#d9573b" strokeOpacity={0.6} strokeDasharray={`${4 * u} ${4 * u}`} strokeWidth={2 * u}
          points={track.map((p) => project(p.x, p.z).join(',')).join(' ')} />}
        {last && (() => {
          const [x, y] = project(last.x, last.z);
          let arrow = null;
          if (last.yaw != null) {
            const [ax, ay] = project(last.x + Math.sin(last.yaw) * 10, last.z + Math.cos(last.yaw) * 10);
            const dx = ax - x, dy = ay - y, len = Math.hypot(dx, dy) || 1;
            arrow = <line x1={x} y1={y} x2={x + (dx / len) * 24 * u} y2={y + (dy / len) * 24 * u} stroke="#d9573b" strokeWidth={4 * u} strokeLinecap="round" />;
          }
          return <g>{arrow}<circle cx={x} cy={y} r={14 * u} fill="#d9573b" opacity={0.25} /><circle cx={x} cy={y} r={7 * u} fill="#d9573b" stroke="#fff" strokeWidth={2 * u} /></g>;
        })()}
      </svg>
      {cfg?.svg && !url && !failed && <div className="map-loading small"><span className="spinner" /> Загружаю карту…</div>}
      {failed && <div className="map-loading small">Не удалось загрузить карту местности — показаны только точки.</div>}
      {/* Плашки выбранного (квест, лут, точка слоя) лежат поверх низа карты: карта не меняет размер при выборе.
          На телефоне и в полноэкранном режиме — обычным блоком под картой (CSS) */}
      {below && <div className="map-over">{below}</div>}
      </div>
      {/* На ПК кнопки и этажи лежат поверх карты (обёртка .map-bar прозрачна для раскладки),
          на телефоне и в полноэкранном режиме — полосой под картой */}
      <div className="map-bar">
        {cfg?.floors && (
          <div className="map-floors">
            <select value={floor} onChange={(e) => setFloor(e.target.value)} aria-label="Этаж" title="Этаж: подвалы и верхние этажи зданий">
              <option value="">Уровень земли</option>
              {cfg.floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
        )}
        <div className="map-tools">
          <button className="btn ghost small" onClick={() => zoomAt(1 / 1.5)} aria-label="Приблизить" title="Приблизить">＋</button>
          <button className="btn ghost small" onClick={() => zoomAt(1.5)} aria-label="Отдалить" title="Отдалить">－</button>
          <button className="btn ghost small map-all" onClick={() => setVb(full)} aria-label="Вся карта" title="Вся карта">⤢</button>
          {fs
            ? <FsClose onClose={() => setFs(false)} />
            : <button ref={fsBtn} className="btn small map-fs-btn" onClick={() => setFs(true)} aria-label="Карта на весь экран" title="На весь экран">На весь экран</button>}
        </div>
      </div>
      <div className="muted small map-note">
        {coarse
          ? 'На странице карта не двигается, чтобы не мешать листать. Двигать и масштабировать двумя пальцами — в режиме «На весь экран».'
          : 'Масштаб — колёсико мыши, два пальца или кнопки ＋/－; двигать — перетаскиванием.'}
        {' '}{cfg?.tiles ? 'Карта: tarkov.dev.' : 'Карта: Shebuka / tarkov.dev, лицензия CC BY-NC-SA 4.0.'}
      </div>
    </div>
  );
}
