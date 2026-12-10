/**
 * Фон hero на Главной: топографические горизонтали, кольца дальности и медленная развёртка радара.
 * Рисуем сами (никаких ассетов из игры). Цвета и анимация — в styles/r6-look.css и r6-motion.css,
 * здесь только геометрия: presentation-атрибуты не задевают CSP (style-src 'self').
 */

const C = 200; // центр радара в координатах viewBox 0 0 400 400
const R = 186;

/** Замкнутая «горизонталь»: окружность, искажённая суммой синусов — детерминированно, без случайности */
function contour(cx: number, cy: number, r: number, seed: number, n = 72): string {
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + 0.13 * Math.sin(3 * a + seed) + 0.07 * Math.sin(5 * a + seed * 1.7) + 0.035 * Math.sin(9 * a + seed * 0.6);
    pts.push(`${(cx + r * k * Math.cos(a)).toFixed(1)} ${(cy + r * k * 0.8 * Math.sin(a)).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
}

const pt = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return [(C + r * Math.cos(a)).toFixed(1), (C + r * Math.sin(a)).toFixed(1)];
};

// Две «высоты»: большая справа внизу, малая слева вверху; горизонтали тем плотнее, чем выше
const HILLS = [
  ...[34, 62, 92, 124, 158, 194, 232].map((r, i) => ({ d: contour(258, 236, r, 0.9 + i * 0.35), major: i % 3 === 2 })),
  ...[22, 46, 72].map((r, i) => ({ d: contour(70, 82, r, 2.4 + i * 0.5), major: i === 2 })),
];

// Шкала по внешнему кольцу: каждые 10°, через 30° — длиннее
const TICKS = Array.from({ length: 36 }, (_, i) => {
  const long = i % 3 === 0;
  const [x1, y1] = pt(i * 10, R);
  const [x2, y2] = pt(i * 10, R - (long ? 10 : 5));
  return { x1, y1, x2, y2, long };
});

// Шлейф развёртки: шесть узких секторов с убывающей яркостью (угловое затухание без градиентов и id)
const WEDGES = Array.from({ length: 6 }, (_, i) => {
  const a0 = -i * 7, a1 = -(i + 1) * 7;
  const [x0, y0] = pt(a0, R);
  const [x1, y1] = pt(a1, R);
  return { d: `M${C} ${C}L${x0} ${y0}A${R} ${R} 0 0 0 ${x1} ${y1}Z`, o: (0.26 - i * 0.04).toFixed(2) };
});

// Отметки (угол по часовой от оси X / дальность): 30°/120, 145°/150, 260°/82. Это HTML-точки .r6-blip-1…3,
// их место в % и задержка вспышки (угол / 360 × период развёртки) — в styles/r6-look.css и r6-motion.css.

/**
 * Неподвижная карта (горизонтали, кольца, шкала) — один <svg>; развёртка — второй <svg>, который вращается целиком:
 * transform у HTML-бокса считается на композиторе, без перерисовки каждый кадр. Отметки — span, мигают opacity.
 */
export default function HeroRadar() {
  const [lx, ly] = pt(0, R);
  return (
    <div className="r6-radar" aria-hidden="true">
      <svg className="r6-radar-map" viewBox="0 0 400 400" focusable="false">
        <g className="r6-topo" fill="none">
          {HILLS.map((h, i) => <path key={i} d={h.d} className={h.major ? 'major' : undefined} />)}
        </g>
        <g className="r6-rings" fill="none">
          <circle cx={C} cy={C} r={R} />
          <circle cx={C} cy={C} r={124} className="dash" />
          <circle cx={C} cy={C} r={62} className="dash" />
          <path d={`M${C - R} ${C}H${C + R}M${C} ${C - R}V${C + R}`} className="dash" />
          {TICKS.map((t, i) => <line key={i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} className={t.long ? 'long' : undefined} />)}
        </g>
        <circle cx={C} cy={C} r={3} className="r6-core" />
      </svg>
      <svg className="r6-radar-sweep" viewBox="0 0 400 400" focusable="false">
        {WEDGES.map((w, i) => <path key={i} d={w.d} fillOpacity={w.o} />)}
        <line x1={C} y1={C} x2={lx} y2={ly} className="lead" />
      </svg>
      <i className="r6-blip r6-blip-1" />
      <i className="r6-blip r6-blip-2" />
      <i className="r6-blip r6-blip-3" />
    </div>
  );
}
