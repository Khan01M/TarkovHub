import { useEffect, useRef, useState } from 'react';
import type { Item } from '../api';
import { clampPitch, clampZoom, itemDepth, project3, slices, type View3 } from '../item3d';

const START: View3 = { yaw: -0.55, pitch: 0.28, zoom: 1 };
const SIZE = 512;   // сторона рабочей картинки
const N = 9;        // слоёв на половину толщины

const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

type Model = { w: number; h: number; layers: { img: HTMLCanvasElement; from: number; to: number }[] };

/** Режет картинку на слои: каждый следующий — силуэт, сдвинутый внутрь. Пиксели не читаем (картинка с чужого сайта) */
function build(img: HTMLImageElement, it: Item): Model {
  const k = SIZE / Math.max(img.naturalWidth, img.naturalHeight);
  const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
  const { depth, round } = itemDepth(it);
  const base = canvas(w, h);
  base.getContext('2d')!.drawImage(img, 0, 0, w, h);
  let prev = base, was = 0;
  const layers = slices(depth * SIZE, round * SIZE, N).map((s) => {
    const r = s.inset - was;
    if (r > 0) {
      const next = canvas(w, h), g = next.getContext('2d')!;
      g.drawImage(prev, 0, 0);
      g.globalCompositeOperation = 'destination-in';
      for (let i = 0; i < 8; i++) g.drawImage(prev, Math.cos((i * Math.PI) / 4) * r, Math.sin((i * Math.PI) / 4) * r);
      prev = next; was = s.inset;
    }
    return { img: prev, from: s.from, to: s.to };
  });
  return { w, h, layers };
}

/** Предмет в объёме: крутить — перетаскиванием, масштаб — колесом, щипком и кнопками. onFail — показать обычную картинку */
export default function Item3D({ item, sources, onFail }: { item: Item; sources: string[]; onFail: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const view = useRef<View3>({ ...START });
  const redraw = useRef<() => void>(() => {});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const cv = ref.current!, g = cv.getContext('2d');
    if (!g) { onFail(); return; }
    let alive = true, raf = 0, model: Model | null = null;
    view.current = { ...START }; setReady(false);
    const draw = () => {
      raf = 0;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
      if (!model || !W || !H) return;
      const v = view.current, p = project3(v);
      const s = Math.min((W * 0.88) / model.w, (H * 0.88) / model.h) * v.zoom;
      const put = (img: HTMLCanvasElement, z: number) => {
        g.setTransform(p.a * s, p.b * s, p.c * s, p.d * s, W / 2 + p.dx * z * s, H / 2 + p.dy * z * s);
        g.drawImage(img, -model!.w / 2, -model!.h / 2);
      };
      // Шаг по глубине — около пикселя экрана, чтобы сбоку не было щелей
      const shift = Math.hypot(p.dx, p.dy) * s;
      const half = (dir: number, order: Model['layers']) => {
        for (const l of order) {
          const n = Math.max(1, Math.min(40, Math.ceil((l.to - l.from) * shift / 1.2)));
          for (let i = 0; i < n; i++) { const t = (dir > 0 ? i + 1 : n - i) / n; put(l.img, (dir * (p.front >= 0 ? 1 : -1)) * (l.from + (l.to - l.from) * t)); }
        }
      };
      half(-1, [...model.layers].reverse()); // дальняя половина: от дальней стенки к середине
      half(1, model.layers);                 // ближняя: от середины к лицу
      // Боковой свет: чем сильнее поворот, тем темнее; рисуем только поверх предмета
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = `rgba(0,0,0,${(0.42 * (1 - Math.abs(p.front))).toFixed(3)})`;
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'source-over';
    };
    redraw.current = () => { if (!raf) raf = requestAnimationFrame(draw); };

    const tryAt = (i: number) => {
      if (!alive) return;
      if (i >= sources.length) { onFail(); return; }
      const img = new Image();
      img.onload = () => {
        if (!alive) return;
        try { model = build(img, item); } catch { onFail(); return; }
        setReady(true); redraw.current();
      };
      img.onerror = () => tryAt(i + 1);
      img.src = sources[i];
    };
    tryAt(0);

    const ptr = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const down = (e: PointerEvent) => { cv.setPointerCapture?.(e.pointerId); ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); pinch = 0; };
    const move = (e: PointerEvent) => {
      const old = ptr.get(e.pointerId);
      if (!old) return;
      const v = view.current;
      if (ptr.size === 1) {
        v.yaw += (e.clientX - old.x) * 0.011; v.pitch = clampPitch(v.pitch - (e.clientY - old.y) * 0.009);
      }
      ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptr.size === 2) {
        const [a, b] = [...ptr.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) v.zoom = clampZoom((v.zoom * d) / pinch);
        pinch = d;
      }
      redraw.current();
    };
    const up = (e: PointerEvent) => { ptr.delete(e.pointerId); pinch = 0; };
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * 0.002)); };
    cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', wheel, { passive: false });
    const ro = new ResizeObserver(() => redraw.current()); ro.observe(cv);
    return () => {
      alive = false; if (raf) cancelAnimationFrame(raf); ro.disconnect();
      cv.removeEventListener('pointerdown', down); cv.removeEventListener('pointermove', move);
      cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); cv.removeEventListener('wheel', wheel);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, sources]);

  function zoom(f: number) { view.current.zoom = clampZoom(view.current.zoom * f); redraw.current(); }
  const key = (e: React.KeyboardEvent) => {
    const v = view.current, d = 0.15;
    if (e.key === 'ArrowLeft') v.yaw -= d; else if (e.key === 'ArrowRight') v.yaw += d;
    else if (e.key === 'ArrowUp') v.pitch = clampPitch(v.pitch + d); else if (e.key === 'ArrowDown') v.pitch = clampPitch(v.pitch - d);
    else if (e.key === '+' || e.key === '=') v.zoom = clampZoom(v.zoom * 1.25); else if (e.key === '-') v.zoom = clampZoom(v.zoom / 1.25);
    else return;
    e.preventDefault(); redraw.current();
  };
  return (
    <>
      <canvas ref={ref} className="item3d" tabIndex={0} role="img" onKeyDown={key}
        aria-label={`${item.name}: объёмная модель. Поворот — стрелками, масштаб — плюс и минус`} />
      {!ready && <div className="item3d-wait small"><span className="spinner" /> Собираю модель…</div>}
      <div className="item3d-tools">
        <button type="button" className="btn ghost small" onClick={() => zoom(1.3)} aria-label="Приблизить" title="Приблизить">＋</button>
        <button type="button" className="btn ghost small" onClick={() => zoom(1 / 1.3)} aria-label="Отдалить" title="Отдалить">－</button>
        <button type="button" className="btn ghost small" onClick={() => { view.current = { ...START }; redraw.current(); }} aria-label="Вернуть вид" title="Вернуть вид">⟲</button>
      </div>
    </>
  );
}
