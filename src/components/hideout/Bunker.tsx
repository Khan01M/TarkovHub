// Сцена убежища: бункер в разрезе. Комнаты — отдельные SVG, станции — кнопки поверх, имя и уровень — на плите под комнатой.
// Свет: темнота лежит слоем поверх рисунка, в ней «дырка» фонаря; чем выше генератор и освещение, тем она прозрачнее.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { Station } from '../../api';
import { StationArt } from './art';
import { Pips, WIDE, useMedia } from '../kit';
import { FLOORS, GENERATOR, ILLUMINATION, SOLAR, placed, shortName } from './rooms';
import type { Room, Slot } from './rooms';
import type { HideoutView } from './view';

const H = 220, WALL = 168, FLOOR = 190;
/** Непрозрачность темноты: нет генератора; дальше — по уровню освещения 0–3 */
const darkness = (gen: number, light: number) => (gen === 0 ? 0.66 : [0.56, 0.34, 0.16, 0][Math.min(3, light)]);

export default function Bunker({ v, selected, onSelect, highlight }: {
  v: HideoutView; selected: string | null; onSelect: (id: string) => void; highlight: boolean;
}) {
  const stage = useRef<HTMLDivElement>(null), scene = useRef<HTMLDivElement>(null), dark = useRef<HTMLDivElement>(null);
  const wide = useMedia(WIDE);
  const [cam, setCam] = useState('none');
  const gen = v.levelOf(GENERATOR), light = v.levelOf(ILLUMINATION);
  const extra = v.stations.filter((s) => !placed.has(s.id));

  // Фонарь: на ПК идёт за курсором, на телефоне — за прокруткой (середина экрана). Двигаем только transform.
  useEffect(() => {
    const st = stage.current, sc = scene.current, d = dark.current;
    if (!st || !sc || !d || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0, x = 0, y = 0;
    const paint = () => { raf = 0; d.style.transform = `translate(${x}px, ${y}px)`; };
    const at = (cx: number, cy: number) => {
      const r = sc.getBoundingClientRect(), s = r.width / sc.offsetWidth || 1;
      x = (cx - r.left) / s; y = (cy - r.top) / s;
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const move = (e: PointerEvent) => { if (e.pointerType === 'mouse') at(e.clientX, e.clientY); };
    const scroll = () => { const r = st.getBoundingClientRect(); at(r.left + r.width / 2, innerHeight * 0.45); };
    const touch = window.matchMedia('(hover: none)').matches;
    if (touch) { scroll(); addEventListener('scroll', scroll, { passive: true }); }
    else { const r = st.getBoundingClientRect(); at(r.left + r.width * 0.42, r.top + 210); st.addEventListener('pointermove', move); }
    return () => { cancelAnimationFrame(raf); removeEventListener('scroll', scroll); st.removeEventListener('pointermove', move); };
  }, []);

  // Камера: подъезжаем к выбранной станции, оставляя её в свободной от панели части экрана
  const aim = (id: string | null) => {
    const st = stage.current, sc = scene.current;
    const b = id && sc?.querySelector<HTMLElement>(`[data-st="${id}"]`);
    if (!wide || !st || !sc || !b) { setCam('none'); return; }
    let px = b.offsetWidth / 2, py = b.offsetHeight / 2;
    for (let e: HTMLElement | null = b; e && e !== sc; e = e.offsetParent as HTMLElement | null) { px += e.offsetLeft; py += e.offsetTop; }
    const r = st.getBoundingClientRect(), s = 1.55;
    const right = Math.min(r.right, innerWidth - 460), top = Math.max(r.top, 64), bottom = Math.min(r.bottom, innerHeight);
    const cx = (r.left + right) / 2 - r.left, cy = (top + bottom) / 2 - r.top;
    const clamp = (n: number, lo: number, hi: number) => Math.max(Math.min(lo, hi), Math.min(hi, n));
    const tx = clamp(cx - s * px, right - r.left - s * sc.offsetWidth, 0), ty = clamp(cy - s * py, r.height - s * sc.offsetHeight, 0);
    setCam(`translate(${Math.round(tx)}px, ${Math.round(ty)}px) scale(${s})`);
  };
  useLayoutEffect(() => { aim(selected); }, [selected, wide]); // eslint-disable-line react-hooks/exhaustive-deps

  const slot = (s: Slot, room: Room, x: number) => {
    const st = v.stationById[s.id];
    if (!st) return null;
    return <StationButton key={s.id} st={st} v={v} selected={selected === s.id} highlight={highlight}
      onSelect={onSelect} onAim={() => { if (selected) aim(s.id); }} style={{ left: `${(x / room.w) * 100}%`, width: `${(s.w / room.w) * 100}%` }} />;
  };

  return (
    <div ref={stage} className={`bk ${selected && wide ? 'near' : ''} ${highlight ? 'hl' : ''} ${gen ? 'powered' : 'off'}`} data-light={gen ? light : 0}
      style={{ '--dark': darkness(gen, light) } as CSSProperties}>
      <div ref={scene} className="bk-scene" style={{ transform: cam }}>
        <Surface v={v} selected={selected} onSelect={onSelect} highlight={highlight} onAim={() => { if (selected) aim(SOLAR); }} />
        {FLOORS.map((rooms, i) => (
          <div key={i} className="bk-floor">
            {rooms.map((room) => {
              let x = 0;
              const pos = room.slots.map((s) => { const at = x; x += s.w; return { s, at }; });
              const any = room.slots.some((s) => v.levelOf(s.id) > 0);
              return (
                <div key={room.id} className={`bk-room ${room.half ? 'half' : ''} ${any ? 'lived' : ''}`} style={{ '--w': room.w } as CSSProperties} role="group" aria-label={room.title}>
                  <svg className="bk-art" viewBox={`0 0 ${room.w} ${H}`} aria-hidden="true" focusable="false">
                    <Shell w={room.w} kind={room.wall} />
                    {pos.map(({ s, at }) => v.stationById[s.id] && (
                      <g key={s.id} data-art={s.id} transform={`translate(${at + s.w / 2 + (s.dx || 0)} ${FLOOR})`}>
                        <StationArt id={s.id} level={v.levelOf(s.id)} can={v.canBuild(v.stationById[s.id])} />
                      </g>
                    ))}
                  </svg>
                  <span className="bk-lamp" aria-hidden="true" />
                  <span className="bk-name" aria-hidden="true">{room.title}</span>
                  {pos.map(({ s, at }) => slot(s, room, at))}
                </div>
              );
            })}
          </div>
        ))}
        <div ref={dark} className="bk-dark" aria-hidden="true" />
      </div>
      {extra.length > 0 && (
        <div className="bk-extra">{extra.map((s) => <button key={s.id} type="button" className="btn" onClick={() => onSelect(s.id)}>{s.name}: {v.built(s)} из {s.levels.length}</button>)}</div>
      )}
    </div>
  );
}

function StationButton({ st, v, selected, highlight, onSelect, onAim, style }: {
  st: Station; v: HideoutView; selected: boolean; highlight: boolean; onSelect: (id: string) => void; onAim: () => void; style?: CSSProperties;
}) {
  const b = v.built(st), can = v.canBuild(st), max = st.levels.length;
  return (
    <button type="button" data-st={st.id} className={`bk-st ${b ? 'has' : 'none'} ${b === max ? 'full' : ''} ${can ? 'can' : ''} ${selected ? 'on' : ''} ${highlight && !can ? 'fade' : ''}`}
      style={style} onClick={() => onSelect(st.id)} aria-haspopup="dialog" aria-expanded={selected}
      onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) onAim(); }}
      aria-label={`${st.name}: ${b ? `уровень ${b} из ${max}` : 'не построен'}${can ? ', можно строить' : ''}`}>
      <span className="bk-plate"><span className="bk-label">{shortName(st)}</span><Pips level={b} max={max} /></span>
    </button>
  );
}

/** Земля над бункером: небо, руины, люк и солнечная батарея */
function Surface({ v, selected, onSelect, highlight, onAim }: { v: HideoutView; selected: string | null; onSelect: (id: string) => void; highlight: boolean; onAim: () => void }) {
  const st = v.stationById[SOLAR];
  return (
    <div className="bk-top">
      <svg className="bk-sky" viewBox="0 0 1240 120" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
        <path className="far" d="M0 98V70h40V52h34v20h30V44h12V30h30v46h60V60h50v18h90V56l24-14l24 14v26h70V64h44v14h110V48h16V36h26v12h14v32h80V62h60v16h90V50h36v30h60V66h40v12h110V58h36v40z" />
        <path className="ground" d="M0 120V96q160-10 300-2t330-4q180 0 330 6t280-4v28z" />
        <path className="pole" d="M430 94V34M418 42h24M424 50h12M430 38q60 26 120 8" />
        <g transform="translate(560 94)"><path className="c2" d="M-34 0L-26-20H26L34 0z" /><path className="c3" d="M-26-20L-18-26H18L26-20z" /><path className="k" d="M-13 0V-15H13V0z" /><path className="ln" d="M-7-15V0M7-15V0M-7-10H7M-7-5H7" /></g>
        <g transform="translate(700 94)"><path className="pipe" d="M0 4V-22H16V-14" /><path className="pipe s" d="M30 4V-14" /><path className="m2" d="M24-20h12v6H24z" /></g>
      </svg>
      {st && <div className="bk-solar">
        <svg viewBox="-75 -72 150 84" aria-hidden="true" focusable="false" data-art={SOLAR}><StationArt id={SOLAR} level={v.levelOf(SOLAR)} can={v.canBuild(st)} /></svg>
        <StationButton st={st} v={v} selected={selected === SOLAR} highlight={highlight} onSelect={onSelect} onAim={onAim} />
      </div>}
    </div>
  );
}

/** Коробка комнаты: задняя стена, пол, потолок и боковые стены в перспективе */
function Shell({ w, kind }: { w: number; kind: Room['wall'] }) {
  const L = 20, T = 18, r = w - L;
  return (
    <g className={`shell s-${kind}`}>
      <rect width={w} height={H} className="side" />
      <path d={`M0 0H${w}L${r} ${T}H${L}z`} className="ceil" />
      <path d={`M0 ${H}L${L} ${WALL}H${r}L${w} ${H}z`} className="floor" />
      <rect x={L} y={T} width={w - 2 * L} height={WALL - T} className="back" />
      {kind === 'tile' && <g className="seam">{range(9).map((i) => <path key={i} d={`M${L} ${WALL - 8 - i * 11}H${r}`} />)}{range(Math.floor((w - 2 * L) / 14)).map((i) => <path key={'v' + i} d={`M${L + 14 + i * 14} ${WALL}V${WALL - 96}`} />)}</g>}
      {kind === 'wood' && <g className="seam">{range(Math.floor((w - 2 * L) / 22)).map((i) => <path key={i} d={`M${L + 22 + i * 22} ${T}V${WALL}`} />)}<path d={`M${L} 118H${r}`} /></g>}
      {kind === 'metal' && <g className="seam">{range(Math.floor((w - 2 * L) / 62)).map((i) => <path key={i} d={`M${L + 62 + i * 62} ${T}V${WALL}`} />)}<path d={`M${L} 84H${r}`} /></g>}
      {kind === 'brick' && <g className="seam">{range(12).map((i) => <path key={i} d={`M${L} ${T + 12 + i * 12}H${r}`} />)}{range(12).flatMap((j) => range(Math.floor((w - 2 * L) / 26)).map((i) => <path key={`${j}-${i}`} d={`M${L + 14 + (j % 2) * 13 + i * 26} ${T + j * 12}v12`} />))}</g>}
      {kind === 'concrete' && <g className="seam"><path d={`M${L} 66H${r}M${L} 118H${r}`} />{range(Math.floor((w - 2 * L) / 84)).map((i) => <path key={i} d={`M${L + 84 + i * 84} ${T}V${WALL}`} />)}</g>}
      <path d={`M${L} ${WALL}H${r}`} className="edge" />
      <path d={`M0 0L${L} ${T}V${WALL}L0 ${H}M${w} 0L${r} ${T}V${WALL}L${w} ${H}M${L} ${T}H${r}`} className="edge soft" />
      {range(4).map((i) => <path key={i} d={`M${L - (i + 1) * 3.2} ${WALL + (i + 1) * 9 + i * i}H${r + (i + 1) * 3.2}`} className="seam-f" />)}
      <path d={`M0 7H${w}`} className="duct" />
    </g>
  );
}
const range = (n: number) => Array.from({ length: Math.max(0, n) }, (_, i) => i);
