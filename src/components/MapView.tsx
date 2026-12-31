// Карта местности: SVG-карты tarkov.dev (автор — Shebuka, github.com/the-hideout/tarkov-dev-svg-maps,
// лицензия CC BY-NC-SA 4.0 — только некоммерческое использование, с указанием автора).
// Поверх карты — выходы, спавны, точки квестов и ваша позиция. Колёсиком/щипком — масштаб, перетаскиванием — сдвиг.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Pos } from '../position';
import { PinMark, QuestPin, FloorBadge } from './Pin';
import type { LootPoint } from '../loot';
import { LOOT_CATS } from '../lootCat';
import type { Poi } from '../mapLayers';
import { clusterPoints, nextInStack } from '../mapCluster';
import { mergeExits } from '../mapExits';
import { markUnExits } from '../mapUn';
import { forceLabel, placeLabels, splitName, type LabelIn, type Obstacle, type Placed, type Rect } from '../mapLabels';
import { ExitDot, exitColor, GroupDot, LabelText, PinGroup, rowsSize, type Row } from './MapMarks';
import { POI_META } from '../mapLayers';
import { useModalHistory } from '../modalHistory';
import { floorOf, floorList, floorDef, floorsOf, mapKey } from '../mapFloors';
import { IMAGES, dropLayers, fetchSvg, imageRect, projector, type MapImage, type Tiles } from '../mapImages';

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

export function hasMapImage(normalizedName: string) { return !!IMAGES[mapKey(normalizedName)]; }

/** Готовит картинку карты и отдаёт blob-ссылку для <image>. */
function useMapImage(cfg: MapImage | undefined, hide: string[]) {
  const hideKey = hide.join(',');
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setUrl(null); setFailed(false);
    if (!cfg?.svg) return;
    let alive = true; let made: string | null = null;
    fetchSvg(cfg.svg).then((text) => {
      if (!alive) return;
      const out = dropLayers(text, hide);
      made = URL.createObjectURL(new Blob([out], { type: 'image/svg+xml' }));
      setUrl(made);
    }).catch(() => alive && setFailed(true));
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, hideKey]);
  return { url, failed };
}

// Ближе этого (в пикселях) метки собираются в группу
const NEAR = 22, NEAR_BOSS = 28, NEAR_PIN = 20;
/** Во сколько раз карту можно приблизить */
const ZOOM_MAX = 12;
/** Точка слоя или лута, готовая к показу; i — номер в своём списке */
type Dot = { src: 'poi' | 'loot'; i: number; x: number; y: number; color: string; short?: string; floorId: string; floorName?: string; off: boolean; group: '' | 'boss' | 'other' };
type Lab = LabelIn & { variants: Row[][]; size: number; bold?: boolean; cls: string };
const mouseOnly = (e: { pointerType: string }) => e.pointerType === 'mouse';

export const FACTION_COLOR: Record<string, string> = { pmc: '#5fbf6a', scav: '#d9b84a', shared: '#4fa3d9' };

// Сенсорный экран: на странице карта пропускает вертикальную прокрутку (touch-action: pan-y в r3-raid.css),
// а жесты — в режиме «На весь экран»
const isCoarse = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

/**
 * Кнопка ✕ полноэкранной карты. Пока она смонтирована, «Назад» и Esc закрывают режим (как окно предмета),
 * а страница под картой не прокручивается.
 */
export function FsClose({ onClose }: { onClose: () => void }) {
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

export default function MapView({ map, track, show, quests = [], selected, onSelect, focus, marks = [], below, onFsChange, loot = [], selLoot = null, onLoot, pois = [], selPoi = null, onPoi, myMarks = [], onMapClick, floor: floorProp, onFloor }: {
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
  /** Выбранный этаж ('' — 1 этаж и улица). Если задан, этажом управляет страница (onFloor) */
  floor?: string; onFloor?: (id: string) => void;
}) {
  const cfg = IMAGES[mapKey(map.normalizedName)];
  const [ownFloor, setOwnFloor] = useState('');
  useEffect(() => setOwnFloor(''), [map.id]);
  const floor = floorProp ?? ownFloor;
  const setFloor = (id: string) => { setOwnFloor(id); onFloor?.(id); };
  const floors = useMemo(() => floorList(map.normalizedName), [map.normalizedName]);
  const ground = floorsOf(map.normalizedName)?.ground || 'Уровень земли';
  // В SVG прячем все этажи, кроме выбранного
  const hide = useMemo(() => floors.filter((f) => f.svg && f.id !== floor).map((f) => f.id), [floors, floor]);
  const { url, failed } = useMapImage(cfg, hide);
  // Этаж без своей картинки (у tarkov.dev есть только высоты): карта остаётся первым этажом
  const cur = floorDef(map.normalizedName, floor);
  const noPlan = cur && !cur.svg && !cur.url ? cur.name : '';
  // Этаж точки: метка на значке и «бледная», если выбран другой этаж. На «1 этаж и улица» точки других этажей
  // не бледнеют — это обзор, их этаж и так виден по значку
  const fl = (x: number, y: number | undefined, z: number) => {
    const id = floorOf(map.normalizedName, x, y, z);
    const def = floorDef(map.normalizedName, id);
    return { id, short: def?.short, name: def?.name, off: !!floor && id !== floor };
  };

  // Проекция игровых координат на картинку (как в tarkov.dev: поворот, затем «север вверх»)
  const project = useMemo(() => projector(cfg?.rotation), [cfg]);
  const unproject = useMemo(() => {
    const a = ((cfg?.rotation || 0) * Math.PI) / 180;
    const c = Math.round(Math.cos(a)), sn = Math.round(Math.sin(a));
    return (sx: number, sy: number): [number, number] => { const b = -sy; return [sx * c + b * sn, -sx * sn + b * c]; };
  }, [cfg]);
  const rect = useMemo(() => (cfg ? imageRect(cfg) : { x: 0, y: 0, w: 1, h: 1 }), [cfg]);

  // Масштаб и сдвиг через viewBox
  // Поле 3 % вокруг картинки: метки выходов у самого края видны целиком
  const full = useMemo(() => ({ x: rect.x - rect.w * 0.03, y: rect.y - rect.h * 0.03, w: rect.w * 1.06, h: rect.h * 1.06 }), [rect]);
  const [vb, setVb] = useState(full);
  useEffect(() => setVb(full), [full]);
  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(false);
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const k = vb.w / full.w; // 1 — вся карта; меньше — приближено

  const zoomAt = (factor: number, cx?: number, cy?: number) => {
    setVb((v) => {
      const w = Math.min(full.w * 1.2, Math.max(full.w / ZOOM_MAX, v.w * factor));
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

  const { exits, hidden: unOnExit } = useMemo(() => markUnExits(mergeExits((map.extracts || []).filter((e: any) => show[e.faction] !== false)),
    pois.flatMap((p, i) => (p.kind === 'un' ? [{ ...p, i }] : []))), [map, show, pois]);
  const spawns = show.spawns ? (map.spawns || []).filter((s: any) => s.position) : [];
  const last = track[track.length - 1];

  // Размер <svg> на экране: от него размер меток, место для подписей и плотность плиток
  const wrapRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 800, h: 600 });
  // Кнопки, выбор этажа и плашки поверх карты: подписи под них не ставим
  const [pads, setPads] = useState<Rect[]>([]);
  useLayoutEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      setBox((b) => (b.w === r.width && b.h === r.height ? b : { w: r.width, h: r.height }));
      const next = [...(wrapRef.current?.querySelectorAll('.map-floors, .map-tools, .map-over') || [])].map((p) => p.getBoundingClientRect())
        .filter((p) => p.width && p.height && p.top < r.bottom && p.bottom > r.top).map((p) => ({ x: p.left - r.left - 4, y: p.top - r.top - 4, w: p.width + 8, h: p.height + 8 }));
      setPads((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    wrapRef.current?.querySelectorAll('.map-over, .map-bar .map-floors').forEach((x) => ro.observe(x));
    return () => ro.disconnect();
  }, [cfg, fs, below]);
  // px — пикселей экрана на единицу карты; u — один пиксель экрана в единицах карты: метки и подписи всегда одного размера
  const px = Math.min(box.w / vb.w, box.h / vb.h);
  const u = 1 / px;
  // Видно больше, чем viewBox: при «meet» по одной оси остаются поля
  const left = vb.x + vb.w / 2 - box.w / px / 2, top = vb.y + vb.h / 2 - box.h / px / 2;
  const toPx = (x: number, y: number): [number, number] => [(x - left) * px, (y - top) * px];
  const seenPt = (x: number, y: number) => { const [a, b] = toPx(x, y); return a > -40 && b > -40 && a < box.w + 40 && b < box.h + 60; };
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
    const floorUrl = floorDef(map.normalizedName, floor)?.url;
    const layers = [{ key: 'u', url: t.url, ...under }];
    if (sharp.z !== under.z) layers.push({ key: 's', url: t.url, ...sharp });
    if (floorUrl) layers.push({ key: 'f', url: floorUrl, ...sharp });
    return layers;
  }, [cfg, floor, vb, full, rect, box, map.normalizedName]);
  const hasSel = !!selected && quests.some((q) => q.taskId === selected);
  // Сколько точек квестов на каждом этаже (у выбранного квеста — только его)
  const questFloors = useMemo(() => {
    const c = new Map<string, number>();
    if (!floors.length) return c;
    for (const q of quests) if (!hasSel || q.taskId === selected) { const id = floorOf(map.normalizedName, q.x, q.y, q.z); c.set(id, (c.get(id) || 0) + 1); }
    return c;
  }, [quests, hasSel, selected, floors, map.normalizedName]);
  // Этаж в подписи выбранного квеста — если все его точки на одном этаже и это не земля
  const selFloor = hasSel && questFloors.size === 1 ? floorDef(map.normalizedName, [...questFloors.keys()][0])?.name : undefined;
  // Сверху — выбранный квест, а среди равных — точки выбранного этажа (точки этаж над этажом стоят в одном месте)
  const rank = (q: QuestPin) => (q.taskId === selected ? 2 : 0) + (floor && floorOf(map.normalizedName, q.x, q.y, q.z) === floor ? 1 : 0);
  const order = quests.map((q, i) => ({ q, i })).sort((a, b) => rank(a.q) - rank(b.q));

  // ---------- группы меток ----------
  const dots = useMemo(() => {
    const dot = (src: Dot['src'], i: number, p: { x: number; y?: number; z: number }, color: string, group: Dot['group']): Dot => {
      const [x, y] = project(p.x, p.z), f = fl(p.x, p.y, p.z);
      return { src, i, x, y, color, short: f.short, floorId: f.id, floorName: f.name, off: f.off, group };
    };
    const all = [
      ...loot.map((p, i) => dot('loot', i, p, LOOT_CATS[p.cat].color, 'other')),
      // Места ООН и переходы — ориентиры, их мало: в группы не прячем
      ...pois.map((p, i) => dot('poi', i, p, POI_META[p.kind].color, p.kind === 'boss' ? 'boss' : p.kind === 'un' || p.kind === 'transit' ? '' : 'other')),
    ];
    return unOnExit.size ? all.filter((d) => d.src !== 'poi' || !unOnExit.has(d.i)) : all;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loot, pois, unOnExit, project, floor, map.normalizedName]);
  const isSel = (d: Dot) => (d.src === 'poi' ? selPoi : selLoot) === d.i;
  // Группы зависят от масштаба, но не от сдвига; выбранная точка всегда отдельно
  const groups = useMemo(() => {
    const collect = (kind: Dot['group'], near: number) => {
      const l = dots.filter((d) => d.group === kind && !isSel(d));
      return clusterPoints(l.map((d) => ({ x: d.x * px, y: d.y * px, key: d.off ? 'off' : '' })), near).map((c) => ({ x: c.x / px, y: c.y / px, list: c.idx.map((i) => l[i]) }));
    };
    const alone = dots.filter((d) => !d.group || isSel(d)).map((d) => {
      // Примерное место ООН рядом с выходом: значок сдвигаем на экране, чтобы он не лёг на выход
      const over = d.src === 'poi' && pois[d.i].kind === 'un' && exits.some((e) => { const [x, y] = project(e.x, e.z); return Math.hypot(x - d.x, y - d.y) * px < 18; });
      return { x: d.x + (over ? 15 / px : 0), y: d.y - (over ? 15 / px : 0), list: [d] };
    });
    return { other: collect('other', NEAR), boss: [...collect('boss', NEAR_BOSS), ...alone.filter((g) => g.list[0].group === 'boss')], alone: alone.filter((g) => g.list[0].group !== 'boss') };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dots, px, selPoi, selLoot, exits]);
  const pins = useMemo(() => quests.map((q) => { const [x, y] = project(q.x, q.z); return { x, y, ...fl(q.x, q.y, q.z) }; }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
    [quests, project, floor, map.normalizedName]);
  const pinGroups = useMemo(() => {
    const l = quests.map((_, i) => i).filter((i) => quests[i].taskId !== selected);
    return clusterPoints(l.map((i) => ({ x: pins[i].x * px, y: pins[i].y * px, key: pins[i].off ? 'off' : '' })), NEAR_PIN).map((c) => ({ x: c.x / px, y: c.y / px, list: c.idx.map((i) => l[i]) }));
  }, [quests, pins, px, selected]);
  const grouped = new Set(pinGroups.filter((g) => g.list.length > 1).flatMap((g) => g.list));

  // Точки ближе этого не разойдутся и при наибольшем приближении: нажатие листает их по кругу
  const tight = NEAR / (ZOOM_MAX * Math.min(box.w / full.w, box.h / full.h));
  /** Приблизить к группе. false — ближе некуда или точки стоят в одном месте */
  const zoomTo = (l: { x: number; y: number }[]) => {
    const xs = l.map((p) => p.x), ys = l.map((p) => p.y);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), dx = Math.max(...xs) - x0, dy = Math.max(...ys) - y0;
    if (Math.hypot(dx, dy) <= tight || vb.w <= (full.w / ZOOM_MAX) * 1.01) return false;
    const w = Math.max(full.w / ZOOM_MAX, vb.w / 4, Math.min(vb.w / 1.8, Math.max(dx, (dy * full.w) / full.h) * 1.8));
    const h = (w * vb.h) / vb.w;
    setVb({ x: x0 + dx / 2 - w / 2, y: y0 + dy / 2 - h / 2, w, h });
    return true;
  };
  const pickDot = (d: Dot) => { if (d.floorId !== floor) setFloor(d.floorId); (d.src === 'poi' ? onPoi : onLoot)?.(d.i); };
  const clickDot = (d: Dot) => (e: { stopPropagation(): void }) => {
    e.stopPropagation();
    if (dragged.current) return;
    if (!isSel(d)) { pickDot(d); return; }
    const same = dots.filter((x) => x.src === d.src && x.group === d.group);
    const n = nextInStack(same, same.indexOf(d), tight);
    if (n != null) pickDot(same[n]); else (d.src === 'poi' ? onPoi : onLoot)?.(null);
  };
  const clickGroup = (l: Dot[]) => (e: { stopPropagation(): void }) => {
    e.stopPropagation();
    if (dragged.current) return;
    const zoomed = zoomTo(l);
    // Точки одного босса — сразу и его плашка: кто это, шанс и ссылка
    if (!zoomed || (l[0].group === 'boss' && l.every((d) => pois[d.i].label === pois[l[0].i].label))) pickDot(l[0]);
  };
  const selectPin = (i: number) => { if (pins[i].id !== floor) setFloor(pins[i].id); onSelect?.(quests[i].taskId); };
  const clickPin = (i: number) => {
    if (dragged.current) return;
    if (quests[i].taskId !== selected) { selectPin(i); return; }
    // В одной точке бывает несколько квестов — листаем
    for (let n = nextInStack(pins, i, tight); n != null && n !== i; n = nextInStack(pins, n, tight)) if (quests[n].taskId !== selected) { selectPin(n); return; }
    onSelect?.(null);
  };

  // ---------- подписи ----------
  const [hot, setHot] = useState<string | null>(null); // метка под мышкой или нажатая: её подпись показываем всегда
  useEffect(() => setHot(null), [map.id, show]);
  const hover = (id: string) => ({ onPointerEnter: (e: React.PointerEvent) => { if (mouseOnly(e)) setHot(id); }, onPointerLeave: () => setHot((h) => (h === id ? null : h)) });
  // Имя босса — один раз на зону: у группы, где точек этой зоны больше всего
  const bossNames = useMemo(() => {
    const best = new Map<string, { g: number; n: number }>();
    groups.boss.forEach((c, g) => {
      const n = new Map<string, number>();
      for (const d of c.list) { const k = pois[d.i].label + '|' + pois[d.i].zone; n.set(k, (n.get(k) || 0) + 1); }
      n.forEach((v, k) => { if (v > (best.get(k)?.n || 0)) best.set(k, { g, n: v }); });
    });
    return groups.boss.map((c, g) => {
      const names = new Map<string, number>();
      for (const d of c.list) { const p = pois[d.i]; if (best.get(p.label + '|' + p.zone)?.g === g) names.set(p.label, Math.max(names.get(p.label) || 0, p.chance || 0)); }
      return [...names].sort((a, b) => b[1] - a[1]).map(([n, ch]) => `${n} ${Math.round(ch * 100)}%`);
    });
  }, [groups, pois]);
  const labels: Lab[] = [];
  const hard: Obstacle[] = [...pads], soft: Obstacle[] = [];
  const near = (x: number, y: number, r: number, own?: string): Obstacle => { const [a, b] = toPx(x, y); return { x: a - r, y: b - r, w: 2 * r, h: 2 * r, own }; };
  const addLabel = (id: string, x: number, y: number, r: number, prio: number, variants: Row[][], cls: string, size = 12, bold = false) => {
    const [a, b] = toPx(x, y);
    labels.push({ id, x: a, y: b, r, prio, variants, size, bold, cls, sizes: variants.map((v) => rowsSize(v, size, bold)) });
  };
  const oneOrTwo = (text: string): Row[][] => { const two = splitName(text); return two ? [[{ text }], two.map((t) => ({ text: t }))] : [[{ text }]]; };
  exits.forEach((m, i) => {
    const [x, y] = project(m.x, m.z), r = m.un ? 10 : 7;
    if (!seenPt(x, y)) return;
    hard.push(near(x, y, r, 'e' + i));
    addLabel('e' + i, x, y, r, m.un ? 65 : 60, m.rows.length > 1 ? [m.rows.map((w) => ({ text: w.name, colors: w.factions.map(exitColor) }))] : oneOrTwo(m.rows[0].name), 'lab-exit');
  });
  marks.forEach((m, i) => { const [x, y] = project(m.x, m.z); hard.push(near(x, y, 9, 'm' + i)); addLabel('m' + i, x, y, 9, 80, oneOrTwo(m.label), 'lab-mark', 13, true); });
  groups.alone.forEach((g) => {
    const p = g.list[0].src === 'poi' ? pois[g.list[0].i] : null;
    soft.push(near(g.x, g.y, 8, p ? 'u' + g.list[0].i : undefined));
    if (p?.kind === 'un') addLabel('u' + g.list[0].i, g.x, g.y, 9, 50, oneOrTwo(p.label + (p.approx ? ' (примерно)' : '')), 'lab-un');
  });
  groups.boss.forEach((g, i) => {
    if (!seenPt(g.x, g.y)) return;
    const r = g.list.length > 1 ? 13 : 8, on = isSel(g.list[0]);
    soft.push(near(g.x, g.y, r, 'b' + i));
    const names = on ? [`${pois[g.list[0].i].label} ${Math.round((pois[g.list[0].i].chance || 0) * 100)}%`] : bossNames[i];
    const rows = names.length > 3 ? [...names.slice(0, 2), `ещё ${names.length - 2}`] : names;
    if (rows.length) addLabel('b' + i, g.x, g.y, r, on ? 55 : 30, [rows.map((text) => ({ text }))], 'lab-boss' + (g.list[0].off ? ' off' : ''));
  });
  for (const g of groups.other) if (seenPt(g.x, g.y)) soft.push(near(g.x, g.y, g.list.length > 1 ? 12 : 6));
  // Булавка тянется вверх: место занимает её головка
  for (const g of pinGroups) if (seenPt(g.x, g.y)) soft.push(near(g.x, g.y - 15 * u, 10));
  if (hasSel) {
    let at = -1;
    quests.forEach((q, i) => { if (q.taskId === selected) { soft.push(near(pins[i].x, pins[i].y - 21 * u, 13, 'q')); if (at < 0 || pins[i].y < pins[at].y) at = i; } });
    // Название квеста — одно, у самой верхней булавки
    addLabel('q', pins[at].x, pins[at].y - 21 * u, 15, 100, oneOrTwo(quests[at].name + (selFloor ? ` · ${selFloor}` : '')), 'lab-quest', 12, true);
  }
  const area: Rect = { x: 3, y: 3, w: box.w - 6, h: box.h - 6 };
  const placed: (Placed & { plate?: boolean })[] = placeLabels(labels, area, hard, soft);
  for (const id of new Set(['q', hot])) {
    const l = labels.find((x) => x.id === id);
    if (l && !placed.some((p) => p.id === id) && l.x > 0 && l.y > 0 && l.x < box.w && l.y < box.h) placed.push({ ...forceLabel(l, area, hard), plate: true });
  }

  const poiDot = (d: Dot, x: number, y: number, id?: string) => {
    const p = pois[d.i], on = isSel(d), r = (on ? 9 : 7) * u;
    return (
      <g key={'p' + d.i} className={'poi poi-' + p.kind + (on ? ' on' : '') + (d.off ? ' off' : '')} onClick={clickDot(d)} {...(id ? hover(id) : {})}>
        <title>{p.label + (d.floorName ? ` · ${d.floorName}` : '')}</title>
        <circle cx={x} cy={y} r={r} strokeWidth={1.5 * u} />
        <text x={x} y={y + 3.6 * u} style={{ fontSize: 10 * u }}>{POI_META[p.kind].glyph}</text>
        {d.short && <FloorBadge cx={x + r * 0.85} cy={y - r * 0.85} u={u * 0.9} text={d.short} />}
      </g>
    );
  };

  return (
    <div ref={wrapRef} className={fs ? 'map-wrap map-fs' : 'map-wrap'} role={fs ? 'dialog' : undefined} aria-modal={fs || undefined} aria-label={fs ? `Карта ${map.name}` : undefined}>
      <div className="map-stage">
      <svg ref={svgRef} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} className={'map-svg map-real' + (hasSel ? ' has-sel' : '')} role="img" aria-label={`Карта ${map.name}`}
        onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={onUp} onPointerMove={onMove}
        onClick={(e) => {
          if (dragged.current) return;
          if (onMapClick) { const [sx, sy] = toWorld(e.clientX, e.clientY); const [x, z] = unproject(sx, sy); onMapClick(x, z); return; }
          setHot(null);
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
        {pois.map((p, i) => p.outline && (
          <polygon key={'po' + i} className={'poi-zone poi-' + p.kind} strokeWidth={1.5 * u}
            points={p.outline.map(([ox, oz]) => project(ox, oz).join(',')).join(' ')} />
        ))}
        {[...groups.other, ...groups.alone].map((g) => {
          const d = g.list[0];
          if (!seenPt(g.x, g.y)) return null;
          if (g.list.length > 1) {
            const colors = new Map<string, number>(), names = new Map<string, number>();
            for (const x of g.list) { colors.set(x.color, (colors.get(x.color) || 0) + 1); const n = x.src === 'poi' ? POI_META[pois[x.i].kind].label : 'Лут'; names.set(n, (names.get(n) || 0) + 1); }
            return <GroupDot key={'g' + d.src + d.i} n={g.list.length} colors={colors} x={g.x} y={g.y} u={u} cls={d.off ? 'off' : ''} onClick={clickGroup(g.list)}
              title={[...names].map(([n, c]) => `${n}: ${c}`).join(', ') + '. Нажмите, чтобы приблизить'} />;
          }
          const { x, y } = d, on = isSel(d), off = d.off ? ' off' : '', where = d.floorName ? ` · ${d.floorName}` : '';
          if (d.src === 'loot') {
            const p = loot[d.i], r = (on ? 7 : 4.5) * u;
            return (
              <g key={'l' + d.i}>
                {p.kind === 'container'
                  ? <rect x={x - r} y={y - r} width={r * 2} height={r * 2} rx={1.5 * u} className={'loot-box' + (on ? ' on' : '') + off} style={{ fill: d.color }} strokeWidth={1.5 * u} onClick={clickDot(d)}><title>{p.label + where}</title></rect>
                  : <circle cx={x} cy={y} r={r} className={'loot-pt' + (on ? ' on' : '') + off} style={{ fill: d.color }} strokeWidth={1.5 * u} onClick={clickDot(d)}><title>{(p.items[0]?.name || '') + where}</title></circle>}
                {on && d.short && <FloorBadge cx={x + r + 4 * u} cy={y - r - 2 * u} u={u} text={d.short} />}
              </g>
            );
          }
          const p = pois[d.i];
          if (p.kind === 'container') {
            const r = (on ? 5 : 3) * u;
            return (
              <g key={'p' + d.i}>
                <rect x={x - r} y={y - r} width={r * 2} height={r * 2} className={'poi-dot poi-container' + (on ? ' on' : '') + off} strokeWidth={1 * u} onClick={clickDot(d)}><title>{p.label + where}</title></rect>
                {on && d.short && <FloorBadge cx={x + r + 4 * u} cy={y - r - 2 * u} u={u} text={d.short} />}
              </g>
            );
          }
          return poiDot(d, g.x, g.y, p.kind === 'un' ? 'u' + d.i : undefined);
        })}
        {groups.boss.map((g, i) => {
          const d = g.list[0];
          if (!seenPt(g.x, g.y)) return null;
          if (g.list.length < 2) return poiDot(d, d.x, d.y, 'b' + i);
          return <GroupDot key={'b' + d.i} n={g.list.length} colors={new Map([[d.color, g.list.length]])} x={g.x} y={g.y} u={u} cls={'boss' + (d.off ? ' off' : '')} onClick={clickGroup(g.list)} {...hover('b' + i)}
            title={[...new Set(g.list.map((q) => pois[q.i].label))].join(', ') + `. Мест появления рядом: ${g.list.length}`} />;
        })}
        {spawns.map((s: any, i: number) => { const [x, y] = project(s.position.x, s.position.z); return <circle key={'s' + i} cx={x} cy={y} r={3 * u} fill="#bbb" opacity={0.75} />; })}
        {exits.map((m, i) => {
          const [x, y] = project(m.x, m.z);
          return seenPt(x, y) && <ExitDot key={'e' + i} m={m} x={x} y={y} u={u} {...hover('e' + i)}
            onClick={(e) => { if (onMapClick || dragged.current) return; e.stopPropagation(); setHot('e' + i); }} />;
        })}
        {marks.map((m, i) => {
          const [x, y] = project(m.x, m.z);
          const r = 8 * u;
          return (
            <g key={'m' + i} className="map-mark">
              {m.outline && m.outline.length > 2 && <polygon points={m.outline.map(([ox, oz]) => project(ox, oz).join(',')).join(' ')} strokeWidth={2 * u} />}
              <path d={`M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`} strokeWidth={2 * u} />
            </g>
          );
        })}
        {pinGroups.map((g) => g.list.length > 1 && seenPt(g.x, g.y) && (
          <PinGroup key={'qg' + g.list[0]} n={g.list.length} x={g.x} y={g.y} u={u} off={pins[g.list[0]].off} dim={hasSel}
            title={[...new Set(g.list.map((i) => quests[i].name))].slice(0, 6).join('\n')}
            onClick={(e) => { e.stopPropagation(); if (dragged.current) return; if (!zoomTo(g.list.map((i) => pins[i]))) selectPin(g.list[0]); }} />
        ))}
        {/* Выбранный квест рисуем последним, чтобы его булавки были сверху */}
        {order.map(({ q, i }) => !grouped.has(i) && seenPt(pins[i].x, pins[i].y) && (
          <PinMark key={'q' + i + q.taskId} q={q} x={pins[i].x} y={pins[i].y} u={u} selected={selected} showLabel={false} floor={pins[i].short} floorName={pins[i].name} off={pins[i].off}
            onSelect={() => clickPin(i)} />
        ))}
        {myMarks.map((m) => {
          const [x, y] = project(m.x, m.z); const r = 8 * u;
          return (
            <g key={'my' + m.n} className="my-mark">
              <path d={`M${x} ${y}l${-r * 0.7} ${-r * 1.3}a${r * 0.8} ${r * 0.8} 0 1 1 ${r * 1.4} 0z`} strokeWidth={1.5 * u} />
              <text x={x} y={y - r * 1.15} style={{ fontSize: 9 * u }}>{m.n}</text>
            </g>
          );
        })}
        <g className="map-labels" aria-hidden="true">
          {placed.map((p) => {
            const l = labels.find((x) => x.id === p.id)!;
            const align = p.x + p.w <= l.x ? 'right' : p.x >= l.x ? 'left' : 'center';
            return <LabelText key={p.id} rows={l.variants[p.size]} x={left + p.x * u} y={top + p.y * u} w={p.w} h={p.h} u={u} size={l.size} bold={l.bold} cls={l.cls} plate={p.plate} align={align} />;
          })}
        </g>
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
          const f = fl(last.x, last.y, last.z);
          return <g>{arrow}<circle cx={x} cy={y} r={14 * u} fill="#d9573b" opacity={0.25} /><circle cx={x} cy={y} r={7 * u} fill="#d9573b" stroke="#fff" strokeWidth={2 * u} />
            {f.short && <FloorBadge cx={x + 11 * u} cy={y - 11 * u} u={u} text={f.short} />}<title>{'Вы здесь' + (f.name ? ` · ${f.name}` : '')}</title></g>;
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
        {floors.length > 0 && (
          <div className="map-floors">
            <select value={floor} onChange={(e) => setFloor(e.target.value)} aria-label="Этаж"
              title={'Этаж: подвалы и верхние этажи зданий. В скобках — сколько там точек квестов' + (hasSel ? ' (выбранного)' : '') + '. Значок на метке — её этаж, «−1» — под землёй'}>
              <option value="">{ground}{questFloors.get('') ? ` (${questFloors.get('')})` : ''}</option>
              {floors.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}{questFloors.get(f.id) ? ` (${questFloors.get(f.id)})` : ''}
                </option>
              ))}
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
        {noPlan && <>Плана «{noPlan}» нет — его точки яркие, остальные бледные.{' '}</>}
        {coarse
          ? 'На странице карта не двигается, чтобы не мешать листать. Двигать и масштабировать двумя пальцами — в режиме «На весь экран».'
          : 'Масштаб — колёсико мыши, два пальца или кнопки ＋/－; двигать — перетаскиванием.'}
        {' '}{cfg?.tiles ? 'Карта: tarkov.dev.' : 'Карта: Shebuka / tarkov.dev, лицензия CC BY-NC-SA 4.0.'}
      </div>
    </div>
  );
}
