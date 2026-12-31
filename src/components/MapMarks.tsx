// Метки 2D-карты: выход, группа точек, подпись. Рисуются внутри <svg> MapView; u — один пиксель экрана в единицах карты.
import type { CSSProperties, PointerEvent } from 'react';
import type { ExitMark as Exit } from '../mapExits';
import { FACTION } from './MapLayers';

export const exitColor = (f: string) => FACTION[f]?.color || '#ccc';
const exitFor = (fs: string[]) => fs.map((f) => FACTION[f]?.label || 'не указано').join(', ');
export const exitTitle = (m: Exit) => m.rows.map((r) => (r.factions.length ? `${r.name} — ${exitFor(r.factions)}` : r.name)).concat(m.names.filter((n) => !m.rows.some((r) => r.name === n)).map((n) => `Другое название: ${n}`)).join('\n');

const sector = (x: number, y: number, r: number, i: number, n: number) => {
  const p = (k: number) => { const a = -Math.PI / 2 + (k / n) * 2 * Math.PI; return `${x + r * Math.cos(a)} ${y + r * Math.sin(a)}`; };
  return `M${x} ${y}L${p(i)}A${r} ${r} 0 0 1 ${p(i + 1)}Z`;
};

/** Выход: кружок цвета стороны, у общего места — сектора; у выходов ООН — белое кольцо */
export function ExitDot({ m, x, y, u, ...on }: { m: Exit; x: number; y: number; u: number; onClick: (e: React.MouseEvent) => void; onPointerEnter: (e: PointerEvent) => void; onPointerLeave: () => void }) {
  const r = 6 * u, n = m.factions.length;
  return (
    <g className={'map-exit' + (m.un ? ' un' : '')} {...on}>
      <title>{exitTitle(m)}</title>
      {/* Невидимый круг побольше: попасть пальцем */}
      <circle cx={x} cy={y} r={14 * u} fill="transparent" />
      {m.un && <circle cx={x} cy={y} r={r + 3 * u} className="map-exit-un" strokeWidth={2 * u} />}
      <circle cx={x} cy={y} r={r} fill={exitColor(m.factions[0])} stroke="#0f1110" strokeWidth={2 * u} />
      {n > 1 && m.factions.map((f, i) => <path key={f} d={sector(x, y, r - u * 0.9, i, n)} fill={exitColor(f)} />)}
    </g>
  );
}

/** Группа точек: число и кольцо из цветов тех слоёв, что внутри */
export function GroupDot({ n, colors, x, y, u, cls = '', title, onClick, ...hov }: { n: number; colors: Map<string, number>; x: number; y: number; u: number; cls?: string; title: string; onClick: (e: React.MouseEvent) => void; onPointerEnter?: (e: PointerEvent) => void; onPointerLeave?: () => void }) {
  const r = (n > 99 ? 14 : n > 9 ? 12 : 10) * u;
  let from = 0;
  return (
    <g className={'map-group ' + cls} onClick={onClick} {...hov}>
      <title>{title}</title>
      <circle cx={x} cy={y} r={r + 2 * u} className="map-group-bg" />
      {[...colors].map(([c, k]) => {
        const part = k / n, at = from; from += part;
        return <circle key={c} cx={x} cy={y} r={r} fill="none" stroke={c} strokeWidth={3 * u} pathLength={1} strokeDasharray={`${part} ${1 - part}`} strokeDashoffset={-at} />;
      })}
      <text x={x} y={y + 4 * u} style={{ fontSize: 11 * u }}>{n}</text>
    </g>
  );
}

/** Несколько квестов рядом: булавка с числом */
export function PinGroup({ n, x, y, u, off, dim, title, onClick }: { n: number; x: number; y: number; u: number; off: boolean; dim: boolean; title: string; onClick: (e: React.MouseEvent) => void }) {
  const s = 1.2 * u;
  return (
    <g className={'pin pin-group' + (off ? ' off' : '') + (dim ? ' dim' : '')} onClick={onClick}>
      <title>{title}</title>
      <path d={`M ${x} ${y} C ${x - 2 * s} ${y - 6 * s}, ${x - 8 * s} ${y - 9 * s}, ${x - 8 * s} ${y - 16 * s} A ${8 * s} ${8 * s} 0 1 1 ${x + 8 * s} ${y - 16 * s} C ${x + 8 * s} ${y - 9 * s}, ${x + 2 * s} ${y - 6 * s}, ${x} ${y} Z`} style={{ strokeWidth: 1.5 * u }} />
      <text x={x} y={y - 12 * s} style={{ fontSize: 11.5 * u }}>{n}</text>
    </g>
  );
}

export type Row = { text: string; colors?: string[] };
export const ROW_H = 14;
const DOT = 9;

// Ширина текста в пикселях: canvas, до загрузки шрифта не запоминаем
const widths = new Map<string, number>();
let ctx: CanvasRenderingContext2D | null | undefined;
export function textWidth(text: string, size: number, bold = false): number {
  const key = `${bold ? 'b' : ''}${size}|${text}`;
  const known = widths.get(key);
  if (known) return known;
  if (ctx === undefined) ctx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!ctx) return text.length * size * 0.58;
  ctx.font = `${bold ? 700 : 400} ${size}px ${getComputedStyle(document.body).fontFamily}`;
  const w = Math.ceil(ctx.measureText(text).width) + 3; // обводка букв
  if (!document.fonts || document.fonts.status === 'loaded') widths.set(key, w);
  return w;
}
export const rowsSize = (rows: Row[], size: number, bold = false) => ({ w: Math.max(...rows.map((r) => textWidth(r.text, size, bold) + (r.colors?.length || 0) * DOT)), h: rows.length * (size + 2) });

/** Подпись: (x, y) — левый верхний угол в единицах карты; plate — на тёмной плашке (показана поверх соседей) */
export function LabelText({ rows, x, y, w, h, u, size, bold, cls = '', plate, align = 'left' }: { rows: Row[]; x: number; y: number; w: number; h: number; u: number; size: number; bold?: boolean; cls?: string; plate?: boolean; align?: 'left' | 'right' | 'center' }) {
  const style: CSSProperties = { fontSize: size * u, strokeWidth: 3 * u, fontWeight: bold ? 700 : undefined };
  return (
    <g className={'map-lab ' + cls}>
      {plate && <rect x={x - 3 * u} y={y - 2 * u} width={(w + 6) * u} height={(h + 4) * u} rx={3 * u} className="map-lab-plate" />}
      {rows.map((r, i) => {
        const d = r.colors?.length || 0, cy = y + (i + 0.5) * (size + 2) * u;
        const free = align === 'left' ? 0 : (w - rowsSize([r], size, bold).w) * (align === 'center' ? 0.5 : 1);
        return (
          <g key={i}>
            {r.colors?.map((c, j) => <circle key={c + j} cx={x + (free + 4 + j * DOT) * u} cy={cy} r={3.2 * u} fill={c} stroke="#0f1110" strokeWidth={u} />)}
            <text x={x + (free + d * DOT + 1.5) * u} y={cy + size * 0.34 * u} className="map-label" style={style}>{r.text}</text>
          </g>
        );
      })}
    </g>
  );
}
