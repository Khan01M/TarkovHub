// 3D-схема локации: рельеф по реальным высотам точек, карта Shebuka сверху, здания — по их контурам, этажи — плитами.
// Моделей из файлов игры здесь нет.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { LootPoint } from '../loot';
import { LOOT_CATS } from '../lootCat';
import { POI_META, type Poi } from '../mapLayers';
import { dropLayers, fetchSvg, imageRect, mapImage, projector } from '../mapImages';
import { floorList, floorOf, floorsOf } from '../mapFloors';
import { floorCells, floorPlates, groundAt, groundSamples, inside, loadHeights, pickGroups, quantile, type P3, type Rect } from '../map3d';
import type { Pos } from '../position';
import type { QuestPin } from './Pin';
import { FACTION_COLOR, FsClose, type MapMark } from './MapView';

const BUILDINGS = /^(buildings?|roofs|structure|bunker_entr|wall|unacessible)$/i;
const POI_COLOR: Record<string, string> = { boss: '#ff3b30', un: '#e6ebe8', aipmc: '#8fb08a', sniper: '#ff8a65', stash: '#c9a26b', container: '#c98a3a', lock: '#ff5fd2', hazard: '#ff5722', switch: '#ffe066', transit: '#7ad7ff', stationary: '#b0bec5' };
const ALL = '*';
const LEVEL_COLORS = [0x5b6b66, 0x6f8078, 0x86978c, 0x9caca0, 0xb1c0b4, 0xc5d2c7];

type Pt = { x: number; z: number; y?: number; color: string; tex: string; size: number; label?: string; on?: boolean; faint?: boolean; hit?: () => void };

// ---------- значки точек ----------
function icon(kind: string, color = '#fff'): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.lineWidth = 7; g.strokeStyle = '#0c0e0d'; g.fillStyle = color; g.lineJoin = 'round';
  g.beginPath();
  if (kind === 'box') g.rect(9, 9, 46, 46);
  else if (kind === 'exit') { g.moveTo(32, 5); g.lineTo(59, 32); g.lineTo(32, 59); g.lineTo(5, 32); g.closePath(); }
  else if (kind === 'quest') { g.moveTo(32, 60); g.bezierCurveTo(28, 44, 10, 40, 10, 24); g.arc(32, 25, 22, Math.PI, 0); g.bezierCurveTo(54, 40, 36, 44, 32, 60); }
  else if (kind === 'you') { g.arc(32, 32, 26, 0, 7); g.strokeStyle = '#fff'; }
  else if (kind === 'ring') { g.arc(32, 32, 26, 0, 7); g.strokeStyle = '#fff'; g.lineWidth = 6; g.stroke(); return c; }
  else g.arc(32, 32, 25, 0, 7);
  g.fill(); g.stroke();
  const glyph = kind.startsWith('poi:') ? POI_META[kind.slice(4) as Poi['kind']]?.glyph : kind === 'quest' ? '!' : '';
  if (glyph) {
    g.fillStyle = '#0c0e0d'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 34px sans-serif';
    g.fillText(glyph, 32, kind === 'quest' ? 27 : 34);
  }
  return c;
}

function labelTexture(text: string): { tex: THREE.CanvasTexture; w: number; h: number } {
  const c = document.createElement('canvas'); let g = c.getContext('2d')!;
  const font = '600 26px Oswald, "Arial Narrow", sans-serif';
  g.font = font;
  c.width = Math.ceil(g.measureText(text).width) + 16; c.height = 40;
  g = c.getContext('2d')!; g.font = font; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = 7; g.strokeStyle = 'rgba(10,14,13,.9)'; g.strokeText(text, 8, 21);
  g.fillStyle = '#fff'; g.fillText(text, 8, 21);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, w: c.width / 2, h: c.height / 2 };
}

/** Рисует SVG в canvas нужной ширины: картинка своя (blob), поэтому WebGL её принимает */
async function raster(svg: string, width: number, ratio: number): Promise<THREE.CanvasTexture> {
  const w = Math.round(width), h = Math.round(width * ratio);
  // Без явных размеров Firefox не рисует SVG на canvas; stretch — как в 2D-карте
  const text = svg.replace(/<svg\b[^>]*>/i, (t) => t.replace(/\s(width|height|preserveAspectRatio)="[^"]*"/gi, '').replace(/^<svg/i, `<svg width="${w}" height="${h}" preserveAspectRatio="none"`));
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise<void>((ok, no) => { img.onload = () => ok(); img.onerror = () => no(new Error('svg')); img.src = url; });
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d')!.drawImage(img, 0, 0, w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    return tex;
  } finally { URL.revokeObjectURL(url); }
}

/** Здания: контуры из SVG, поднятые на высоту самых верхних точек внутри */
function buildings(svg: string, rect: Rect, pts: { x: number; y: number; z: number }[], ground: (x: number, z: number) => number, ve: number): THREE.BufferGeometry | null {
  const vb = /viewBox="([^"]+)"/i.exec(svg)?.[1].split(/[\s,]+/).map(Number);
  const part = pickGroups(svg, BUILDINGS);
  if (!vb || !part) return null;
  const sx = rect.w / vb[2], sz = rect.h / vb[3];
  const { paths } = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">${part}</svg>`);
  const out: THREE.BufferGeometry[] = [];
  for (const path of paths) {
    let shapes: THREE.Shape[] = [];
    try { shapes = path.toShapes(); } catch { continue; }
    for (const s of shapes) {
      const poly = s.getPoints(4).map((p) => ({ x: rect.x + (p.x - vb[0]) * sx, y: rect.y + (p.y - vb[1]) * sz }));
      const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
      const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const area = (x1 - x0) * (z1 - z0);
      if (!(area > 2)) continue;
      const base = ground((x0 + x1) / 2, (z0 + z1) / 2);
      const top = quantile(pts.filter((p) => p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1 && inside(poly, p.x, p.z)).map((p) => p.y), 0.98);
      const guess = Math.min(9, Math.max(2.6, Math.sqrt(area) * 0.3));
      const height = Math.min(70, Math.max(guess, top ? top + 2.4 - base : 0));
      let geo: THREE.BufferGeometry;
      try { geo = new THREE.ExtrudeGeometry(s, { depth: height, bevelEnabled: false, curveSegments: 4 }); } catch { continue; }
      const pos = geo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        pos.setXYZ(i, rect.x + (pos.getX(i) - vb[0]) * sx, (base - 0.5 + pos.getZ(i)) * ve, rect.y + (pos.getY(i) - vb[1]) * sz);
      }
      if (geo.index) geo = geo.toNonIndexed();
      geo.deleteAttribute('uv'); geo.deleteAttribute('normal'); geo.clearGroups();
      out.push(geo);
    }
  }
  if (!out.length) return null;
  const all = mergeGeometries(out);
  out.forEach((g) => g.dispose());
  all?.computeVertexNormals();
  return all;
}

type Api = {
  points: (list: Pt[], track: P3[]) => void;
  floor: (id: string) => void;
  zoom: (f: number) => void;
  home: (top?: boolean) => void;
  look: (pts: [number, number][]) => void;
};

export default function Map3D({ map, track, show, quests = [], selected, onSelect, focus, marks = [], below, legend, onFsChange, loot = [], selLoot = null, onLoot, pois = [], selPoi = null, onPoi, myMarks = [] }: {
  map: any; track: Pos[]; show: Record<string, boolean>; quests?: QuestPin[];
  selected?: string | null; onSelect?: (id: string | null) => void; focus?: { n: number; pts: [number, number][] } | null;
  marks?: MapMark[]; below?: ReactNode;
  /** Легенда лута: внутри обёртки, чтобы была видна и на весь экран */
  legend?: ReactNode; onFsChange?: (fs: boolean) => void;
  loot?: LootPoint[]; selLoot?: number | null; onLoot?: (i: number | null) => void;
  pois?: Poi[]; selPoi?: number | null; onPoi?: (i: number | null) => void;
  myMarks?: { x: number; z: number; n: number }[];
}) {
  const name: string = map.normalizedName;
  const wrapRef = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const [state, setState] = useState<'load' | 'ok' | 'nogl' | 'error'>('load');
  const [noTex, setNoTex] = useState(false);
  const [tip, setTip] = useState('');
  const [floor, setFloor] = useState(ALL);
  const [fs, setFsOn] = useState(false);
  const setFs = (v: boolean) => { setFsOn(v); onFsChange?.(v); };
  const floors = useMemo(() => floorList(name), [name]);
  const plain = !mapImage(name)?.svg; // картинки для 3D нет: Лаборатория, Лабиринт, Ледокол…

  useEffect(() => {
    const wrap = wrapRef.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' }); } catch { setState('nogl'); return; }
    let alive = true, raf = 0;
    setState('load'); setNoTex(false); setTip(''); setFloor(ALL);
    const phone = !!window.matchMedia?.('(pointer: coarse)').matches || innerWidth < 700;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    const el = renderer.domElement;
    el.className = 'map3d-canvas';
    el.setAttribute('role', 'img'); el.setAttribute('aria-label', `Объёмная схема: ${map.name}`);
    wrap.prepend(el);
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x16211f);
    const camera = new THREE.PerspectiveCamera(42, 1, 1, 9000);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x54605c, 2.1));
    const sun = new THREE.DirectionalLight(0xfff2dc, 1.6); sun.position.set(-0.6, 1, 0.45); scene.add(sun);
    const world = new THREE.Group(), dots = new THREE.Group(); scene.add(world, dots);
    const controls = new OrbitControls(camera, el);
    controls.zoomToCursor = true; controls.maxPolarAngle = 1.5; controls.screenSpacePanning = false;
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    const sprites: { s: THREE.Sprite; w: number; h: number }[] = [];
    const at = new THREE.Vector3();
    // Подписи выходов не наезжают друг на друга: занятое место — подпись ждёт, пока карту приблизят
    const tidy = () => {
      const W = el.clientWidth, H = el.clientHeight, taken: [number, number, number, number][] = [];
      camera.updateMatrixWorld();
      const px = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, H); // подпись одного размера при любой высоте карты
      for (const { s, w, h } of sprites) {
        s.scale.set(w * px, h * px, 1);
        at.copy(s.position).project(camera);
        const x = ((at.x + 1) / 2) * W + 10, y = ((1 - at.y) / 2) * H - h / 2;
        s.visible = at.z < 1 && !taken.some((t) => x < t[0] + t[2] && x + w > t[0] && y < t[1] + t[3] && y + h > t[1]);
        if (s.visible) taken.push([x, y, w, h]);
      }
    };
    const draw = () => { raf = 0; if (alive) { tidy(); renderer.render(scene, camera); } };
    const need = () => { if (!raf) raf = requestAnimationFrame(draw); };
    controls.addEventListener('change', need);
    let touched = false; // вид уже крутили — при смене размера не сбрасываем
    controls.addEventListener('start', () => { touched = true; });

    const cfg = mapImage(name);
    const project = projector(cfg?.rotation ?? 0);
    const textures = new Map<string, THREE.CanvasTexture>();
    const iconTex = (k: string) => { let t = textures.get(k); if (!t) { t = new THREE.CanvasTexture(icon(k)); t.colorSpace = THREE.SRGBColorSpace; textures.set(k, t); } return t; };
    const kill = (g: THREE.Object3D) => { g.traverse((o: any) => { o.geometry?.dispose?.(); const m = o.material; if (m) { if (m.userData?.own) m.map?.dispose?.(); m.dispose?.(); } }); g.clear(); };

    let half: [number, number] = [150, 150];
    let ve = 1, size = 300, mid = 0, center: [number, number] = [0, 0];
    let samples: P3[] = [];
    let dead = false;
    let hits: { v: THREE.Vector3; pt: Pt }[] = [];
    let queued: [Pt[], P3[]] | null = null, cut = ALL, built = false;
    const plates: { floor: string; mesh: THREE.Object3D }[] = [];
    // Ниже нуля бывает не один этаж: у Ледокола −1…−3
    const below0 = (id: string) => !!floors.find((f) => f.id === id)?.short.startsWith('−');
    const ship = name === 'icebreaker'; // нижние палубы — не подвал: в виде «все» их не прячем
    let land: THREE.Mesh | null = null, walls: THREE.Mesh | null = null, edges: THREE.LineSegments | null = null;

    const applyFloor = () => {
      const order = ['', ...floors.filter((f) => !f.short.startsWith('−')).map((f) => f.id)];
      const at = order.indexOf(cut), under = below0(cut);
      for (const p of plates) p.mesh.visible = cut === ALL ? ship || !below0(p.floor) : under ? p.floor === cut : p.floor === '' || (order.indexOf(p.floor) >= 0 && order.indexOf(p.floor) <= at);
      if (land) { const m = land.material as THREE.MeshLambertMaterial; m.transparent = under; m.opacity = under ? 0.25 : 1; if (m.map) m.alphaTest = under ? 0.1 : 0.5; m.depthWrite = !under; m.needsUpdate = true; }
      if (walls) (walls.material as THREE.MeshLambertMaterial).opacity = cut === ALL ? 0.5 : 0.14;
      need();
    };
    const home = (top = false) => {
      const y = mid * ve, dir = new THREE.Vector3(0, 1, top ? 0.001 : 0.85).normalize(), q = new THREE.Vector3();
      controls.target.set(center[0], y, center[1]);
      camera.near = Math.max(0.5, size / 900); camera.far = size * 8; camera.updateProjectionMatrix();
      // Отъезжаем, пока все четыре угла карты не попадут в кадр
      for (let d = size * 0.4; d < size * 5; d *= 1.05) {
        camera.position.copy(controls.target).addScaledVector(dir, d); camera.lookAt(controls.target); camera.updateMatrixWorld();
        const all = [[-1, -1], [1, -1], [-1, 1], [1, 1]].every(([i, j]) => { q.set(center[0] + i * half[0], y, center[1] + j * half[1]).project(camera); return q.z < 1 && Math.abs(q.x) < 0.98 && Math.abs(q.y) < 0.94; });
        if (all) break;
      }
      controls.minDistance = 6; controls.maxDistance = size * 5.5;
      controls.update(); need();
    };

    const setPoints = (list: Pt[], way: P3[]) => {
      if (!built) { queued = [list, way]; return; }
      kill(dots); hits = []; sprites.length = 0;
      const groups = new Map<string, Pt[]>();
      const where = (p: { x: number; y?: number; z: number }) => {
        const [sx, sz] = project(p.x, p.z);
        return new THREE.Vector3(sx, ((p.y ?? groundAt(samples, p.x, p.z)) + 0.8) * ve, sz);
      };
      for (const p of list) { const k = [p.tex, p.size, !!p.faint].join('|'); const a = groups.get(k); if (a) a.push(p); else groups.set(k, [p]); }
      const col = new THREE.Color();
      for (const g of groups.values()) {
        const pos: number[] = [], color: number[] = [];
        for (const p of g) { const v = where(p); pos.push(v.x, v.y, v.z); col.set(p.color); color.push(col.r, col.g, col.b); if (p.hit || p.label) hits.push({ v, pt: p }); }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
        const m = new THREE.PointsMaterial({ size: g[0].size, sizeAttenuation: false, map: iconTex(g[0].tex), vertexColors: true, transparent: true, depthTest: false, depthWrite: false, opacity: g[0].faint ? 0.16 : 1 });
        const o = new THREE.Points(geo, m); o.renderOrder = g[0].faint ? 9 : g[0].tex === 'dot' || g[0].tex === 'box' ? 10 : 11; o.frustumCulled = false; dots.add(o);
      }
      for (const p of list) {
        if (p.on) {
          const geo = new THREE.BufferGeometry().setFromPoints([where(p)]);
          const o = new THREE.Points(geo, new THREE.PointsMaterial({ size: p.size + 14, sizeAttenuation: false, map: iconTex('ring'), transparent: true, depthTest: false }));
          o.renderOrder = 12; o.frustumCulled = false; dots.add(o);
        }
        if (p.label && p.tex === 'exit') {
          const l = labelTexture(p.label);
          const mat = new THREE.SpriteMaterial({ map: l.tex, sizeAttenuation: false, depthTest: false, transparent: true }); mat.userData.own = true;
          const s = new THREE.Sprite(mat); s.position.copy(where(p)); s.center.set(-10 / l.w, 0.5); s.renderOrder = 13; dots.add(s); sprites.push({ s, w: l.w, h: l.h });
        }
      }
      if (way.length > 1) {
        const o = new THREE.Line(new THREE.BufferGeometry().setFromPoints(way.map(where)), new THREE.LineBasicMaterial({ color: 0xff5a36, depthTest: false }));
        o.renderOrder = 11; dots.add(o);
      }
      need();
    };

    api.current = {
      points: setPoints,
      floor: (id) => { cut = id; applyFloor(); },
      zoom: (f) => {
        touched = true;
        const d = camera.position.clone().sub(controls.target);
        d.setLength(Math.min(controls.maxDistance, Math.max(controls.minDistance, d.length() / f)));
        camera.position.copy(controls.target).add(d); controls.update(); need();
      },
      home: (top) => { touched = !!top; home(top); },
      look: (pts) => {
        if (!built || !pts.length) return;
        touched = true;
        const p = pts.map(([x, z]) => project(x, z));
        const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cz = p.reduce((s, q) => s + q[1], 0) / p.length;
        const r = Math.max(40, ...p.map((q) => Math.hypot(q[0] - cx, q[1] - cz))) * 2.2;
        const y = groundAt(samples, pts[0][0], pts[0][1]) * ve;
        const d = camera.position.clone().sub(controls.target).setLength(Math.min(r, size * 1.4));
        controls.target.set(cx, y, cz); camera.position.copy(controls.target).add(d); controls.update(); need();
      },
    };

    const build = async () => {
      const pts = await loadHeights(name);
      if (!alive) return;
      if (!pts.length) { setState('error'); return; }
      samples = groundSamples(name, pts);
      if (!samples.length) samples = [{ x: 0, z: 0, y: quantile(pts.map((p) => p.y), 0.1) }];
      mid = quantile(samples.map((p) => p.y), 0.5);
      if (cfg?.svg) {
        const rect = imageRect(cfg);
        size = Math.max(rect.w, rect.h); center = [rect.x + rect.w / 2, rect.y + rect.h / 2]; half = [rect.w / 2, rect.h / 2];
        ve = size > 350 ? 1.5 : 1;
        const flat = samples.map((p) => { const [x, z] = project(p.x, p.z); return { x, z, y: p.y }; });
        const seg = phone ? 90 : 150;
        const nx = Math.max(8, Math.round((seg * rect.w) / size)), nz = Math.max(8, Math.round((seg * rect.h) / size));
        const geo = new THREE.PlaneGeometry(rect.w, rect.h, nx, nz).rotateX(-Math.PI / 2).translate(center[0], 0, center[1]);
        const pos = geo.getAttribute('position') as THREE.BufferAttribute;
        const indoor = name.includes('factory');
        for (let i = 0; i < pos.count; i++) pos.setY(i, (indoor ? mid : groundAt(flat, pos.getX(i), pos.getZ(i))) * ve - 0.4);
        geo.computeVertexNormals();
        land = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x31504f, side: THREE.DoubleSide }));
        world.add(land);
        const onGround = (x: number, z: number) => (indoor ? mid : groundAt(flat, x, z));
        built = true; home();
        let svg = '';
        try { svg = await fetchSvg(cfg.svg); } catch { if (alive) setNoTex(true); }
        if (!alive) return;
        if (svg) {
          const maxTex = Math.min(renderer.capabilities.maxTextureSize, phone ? 2048 : 4096), ratio = rect.h / rect.w;
          const width = ratio > 1 ? maxTex / ratio : maxTex;
          const ids = floors.filter((f) => f.svg).map((f) => f.id);
          try {
            const tex = await raster(dropLayers(svg, ids), width, ratio);
            if (!alive) { tex.dispose(); return; }
            land.material = Object.assign(new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide }), { userData: { own: true } });
          } catch { if (alive) setNoTex(true); }
          try {
            const flatPts = pts.map((p) => { const [x, z] = project(p.x, p.z); return { x, z, y: p.y }; });
            const g = buildings(svg, rect, flatPts, onGround, ve);
            if (g) {
              walls = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0xb9c6c4, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide })); walls.renderOrder = 3;
              edges = new THREE.LineSegments(new THREE.EdgesGeometry(g, 35), new THREE.LineBasicMaterial({ color: 0x0f1716, transparent: true, opacity: 0.55 })); edges.renderOrder = 4;
              world.add(walls, edges);
            }
          } catch (e) { console.warn('Map3D: здания', e); }
          const list = floorPlates(name, pts);
          for (const f of floors.filter((x) => x.svg)) {
            const mine = list.filter((p) => p.floor === f.id);
            if (!mine.length) continue;
            // Оставляем в SVG только этот этаж: остальные группы верхнего уровня убираем
            const tops = [...svg.matchAll(/<g\b[^>]*\sid="([^"]*)"/gi)].map((m) => m[1]).filter((id) => id !== f.id && (ids.includes(id) || /^(Ground_Level|Ground_Floor|First_Floor)$/.test(id)));
            let tex: THREE.CanvasTexture;
            try { tex = await raster(dropLayers(svg, tops), Math.min(width, phone ? 1024 : 2048), ratio); } catch { continue; }
            if (!alive) { tex.dispose(); return; }
            const group = new THREE.Group();
            for (const p of mine) {
              const a = p.box ? project(p.box[0], p.box[1]) : [rect.x, rect.y], b = p.box ? project(p.box[2], p.box[3]) : [rect.x + rect.w, rect.y + rect.h];
              const x0 = Math.max(rect.x, Math.min(a[0], b[0])), x1 = Math.min(rect.x + rect.w, Math.max(a[0], b[0])), z0 = Math.max(rect.y, Math.min(a[1], b[1])), z1 = Math.min(rect.y + rect.h, Math.max(a[1], b[1]));
              if (x1 <= x0 || z1 <= z0) continue;
              const q = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, p.y * ve, (z0 + z1) / 2);
              const uv = q.getAttribute('uv') as THREE.BufferAttribute, qp = q.getAttribute('position');
              for (let i = 0; i < uv.count; i++) uv.setXY(i, (qp.getX(i) - rect.x) / rect.w, 1 - (qp.getZ(i) - rect.y) / rect.h);
              const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.08, side: THREE.DoubleSide }); mat.userData.own = true;
              const m = new THREE.Mesh(q, mat); m.renderOrder = 2; group.add(m);
            }
            world.add(group); plates.push({ floor: f.id, mesh: group });
          }
        }
      } else {
        const cells = floorCells(name, pts);
        const at = cells.map((c) => { const [x, z] = project(c.x, c.z); return { ...c, x, z }; });
        const xs = at.map((c) => c.x), zs = at.map((c) => c.z);
        const [x0, x1, z0, z1] = [quantile(xs, 0), quantile(xs, 1), quantile(zs, 0), quantile(zs, 1)];
        center = [(x0 + x1) / 2, (z0 + z1) / 2]; size = Math.max(40, x1 - x0, z1 - z0); half = [(x1 - x0) / 2 + 4, (z1 - z0) / 2 + 4];
        const order = ['', ...floors.map((f) => f.id)];
        for (const lv of [...new Set(at.map((c) => c.level))].sort((a, b) => a - b)) {
          const own = at.filter((c) => c.level === lv);
          const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(4, 0.4, 4), new THREE.MeshLambertMaterial({ color: LEVEL_COLORS[Math.max(0, lv) % LEVEL_COLORS.length], transparent: true, opacity: 0.8 }), own.length);
          const m4 = new THREE.Matrix4();
          own.forEach((c, i) => mesh.setMatrixAt(i, m4.makeTranslation(c.x, c.y, c.z)));
          world.add(mesh);
          if (floors.length) plates.push({ floor: order[lv] ?? '', mesh });
        }
        built = true; home();
      }
      if (!alive) return;
      applyFloor();
      if (queued) { const q = queued; queued = null; setPoints(...q); }
      setState('ok');
    };
    build().catch((e) => { if (alive) { console.warn('Map3D:', e); setState('error'); } });

    // ---------- размер, наведение, выбор ----------
    const resize = () => {
      const w = wrap.clientWidth, h = wrap.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
      if (built && !touched) home();
      need();
    };
    const ro = new ResizeObserver(resize); ro.observe(wrap); resize();
    const v = new THREE.Vector3();
    const near = (e: PointerEvent, reach: number): Pt | null => {
      const r = el.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      let best: Pt | null = null, bd = reach;
      for (const h of hits) {
        v.copy(h.v).project(camera);
        if (v.z > 1) continue;
        const d = Math.hypot(((v.x + 1) / 2) * r.width - mx, ((1 - v.y) / 2) * r.height - my) + (h.pt.faint ? 8 : 0);
        if (d < bd) { bd = d; best = h.pt; }
      }
      return best;
    };
    let press: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => { press = e.isPrimary ? { x: e.clientX, y: e.clientY } : null; };
    const up = (e: PointerEvent) => {
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 6) { const p = near(e, e.pointerType === 'touch' ? 24 : 14); p?.hit?.(); if (p?.label && !p.hit) setTip(p.label); }
      press = null;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.buttons) return;
      const p = near(e, 12); el.style.cursor = p?.hit ? 'pointer' : 'grab'; setTip(p?.label || '');
    };
    const lost = (e: Event) => { e.preventDefault(); if (!dead) setState('nogl'); };
    el.addEventListener('pointerdown', down); el.addEventListener('pointerup', up); el.addEventListener('pointermove', move);
    el.addEventListener('webglcontextlost', lost);

    return () => {
      alive = false; dead = true; api.current = null;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect(); controls.dispose();
      kill(dots); kill(world); textures.forEach((t) => t.dispose());
      renderer.dispose(); renderer.forceContextLoss(); el.remove();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  const list = useMemo(() => {
    const out: Pt[] = [];
    const off = (p: { x: number; y?: number; z: number }) => floor !== ALL && floorOf(name, p.x, p.y, p.z) !== floor;
    if (show.spawns) for (const s of map.spawns || []) if (s.position) out.push({ ...s.position, color: '#c8cfcc', tex: 'dot', size: 6, label: 'Появление', faint: off(s.position) });
    loot.forEach((p, i) => out.push({
      x: p.x, y: p.y, z: p.z, color: LOOT_CATS[p.cat].color, tex: p.kind === 'container' ? 'box' : 'dot', size: selLoot === i ? 19 : 12, on: selLoot === i, faint: off(p) && selLoot !== i,
      label: p.kind === 'container' ? p.label : `${LOOT_CATS[p.cat].label}: ${p.items[0]?.name || ''}`, hit: () => onLoot?.(selLoot === i ? null : i),
    }));
    pois.forEach((p, i) => out.push({ x: p.x, y: p.y, z: p.z, color: POI_COLOR[p.kind] || '#fff', tex: 'poi:' + p.kind, size: p.kind === 'container' ? 11 : 18, on: selPoi === i, faint: off(p) && selPoi !== i, label: p.label, hit: () => onPoi?.(selPoi === i ? null : i) }));
    for (const e of map.extracts || []) if (e.position && show[e.faction] !== false) out.push({ ...e.position, color: FACTION_COLOR[e.faction] || '#ccc', tex: 'exit', size: 17, label: e.name, faint: off(e.position) });
    for (const m of marks) out.push({ x: m.x, z: m.z, color: '#ffb300', tex: 'exit', size: 19, label: m.label });
    for (const q of quests) { const on = q.taskId === selected; out.push({ x: q.x, y: q.y, z: q.z, color: q.done ? '#7d8a83' : on ? '#fff3a0' : '#ffd25a', tex: 'quest', size: on ? 32 : 24, label: q.name, faint: (!!selected && !on) || (off(q) && !on), hit: () => onSelect?.(on ? null : q.taskId) }); }
    for (const m of myMarks) out.push({ x: m.x, z: m.z, color: '#8be0ff', tex: 'quest', size: 22, label: 'Моя метка ' + m.n });
    const me = track[track.length - 1];
    if (me) out.push({ x: me.x, y: me.y, z: me.z, color: '#ff4b2b', tex: 'you', size: 22, label: 'Вы здесь', on: true });
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, map, show, loot, selLoot, pois, selPoi, quests, selected, marks, myMarks, track, floor]);
  useEffect(() => { api.current?.points(list, track); }, [list, track, state]);
  useEffect(() => { api.current?.floor(floor); }, [floor, name]);
  useEffect(() => { if (focus && state === 'ok') api.current?.look(focus.pts); }, [focus, state]);

  return (
    <div className={fs ? 'map-wrap map3d-wrap map-fs' : 'map-wrap map3d-wrap'} role={fs ? 'dialog' : undefined} aria-modal={fs || undefined} aria-label={fs ? `Объёмная карта ${map.name}` : undefined}>
      <div className="map-stage">
        <div className="map3d" ref={wrapRef}>
          {state === 'load' && <div className="map3d-msg"><span className="spinner" /> Строю объёмную карту…</div>}
          {state === 'nogl' && <div className="map3d-msg">Браузер не смог включить 3D-графику. Обновите страницу или откройте вид «2D».</div>}
          {state === 'error' && <div className="map3d-msg">Не хватило данных, чтобы построить объёмную карту. Откройте вид «2D».</div>}
          {tip && <div className="map3d-tip" aria-hidden="true">{tip}</div>}
        </div>
        {below && <div className="map-over">{below}</div>}
      </div>
      {legend}
      <div className="map-bar">
        {floors.length > 0 && (
          <div className="map-floors">
            <select value={floor} onChange={(e) => setFloor(e.target.value)} aria-label="Этаж">
              <option value={ALL}>Все этажи</option>
              <option value="">{floorsOf(name)?.ground || '1 этаж'}</option>
              {floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
        )}
        <div className="map-tools">
          <button className="btn ghost small" onClick={() => api.current?.zoom(1.4)} aria-label="Приблизить" title="Приблизить">＋</button>
          <button className="btn ghost small" onClick={() => api.current?.zoom(1 / 1.4)} aria-label="Отдалить" title="Отдалить">－</button>
          <button className="btn ghost small" onClick={() => api.current?.home(true)} aria-label="Вид сверху" title="Вид сверху">⊤</button>
          <button className="btn ghost small map-all" onClick={() => api.current?.home()} aria-label="Вся карта" title="Вся карта">⤢</button>
          {fs ? <FsClose onClose={() => setFs(false)} /> : <button className="btn small map-fs-btn" onClick={() => setFs(true)}>На весь экран</button>}
        </div>
      </div>
      <div className="muted small map-note">
        Крутить — перетаскиванием, двигать — правой кнопкой или двумя пальцами, масштаб — колесом, щипком или кнопками.{' '}
        {plain ? 'Плана этой локации для 3D нет: пол показан там, где известны точки. ' : 'Рельеф и высота зданий примерные: рассчитаны по высотам точек лута и появлений. '}
        {noTex && 'Рисунок местности не загрузился. '}
        {plain ? 'Данные: tarkov.dev.' : 'Карта: Shebuka / tarkov.dev, лицензия CC BY-NC-SA 4.0.'}
      </div>
    </div>
  );
}
