// Подписи на карте: где поставить текст у метки, чтобы подписи не налезали друг на друга, на метки и на край карты.
// Чистые функции в пикселях экрана: (0, 0) — левый верхний угол видимой области.

export type Rect = { x: number; y: number; w: number; h: number };
/** Вариант размера подписи: в одну строку, в две… Чем раньше в списке, тем лучше */
export type Size = { w: number; h: number };
export type LabelIn = { id: string; x: number; y: number; /** радиус метки */ r: number; /** больше — раньше занимает место */ prio: number; sizes: Size[] };
/** own — id подписи, чья это метка: своей подписи она не мешает */
export type Obstacle = Rect & { own?: string };
export type Placed = { id: string; size: number; x: number; y: number; w: number; h: number };

const GAP = 4;
const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (a: Rect, area: Rect) => a.x >= area.x && a.y >= area.y && a.x + a.w <= area.x + area.w && a.y + a.h <= area.y + area.h;

/** Места вокруг метки по порядку предпочтения: справа, слева, сверху, снизу, затем углы */
export function spots(l: Pick<LabelIn, 'x' | 'y' | 'r'>, s: Size): [number, number][] {
  const d = l.r + GAP, c = l.r * 0.7 + GAP, up = l.y - s.h - l.r * 0.3, down = l.y + l.r * 0.3;
  return [
    [l.x + d, l.y - s.h / 2], [l.x - d - s.w, l.y - s.h / 2], [l.x - s.w / 2, l.y - d - s.h], [l.x - s.w / 2, l.y + d],
    [l.x + c, up], [l.x + c, down], [l.x - c - s.w, up], [l.x - c - s.w, down],
  ];
}

/**
 * Расставляет подписи по приоритету. hard — туда нельзя (метки выходов, кнопки на карте),
 * soft — нежелательно (прочие метки). Кому места нет, того в ответе нет: метка остаётся, подпись появится
 * при приближении, наведении или нажатии.
 */
export function placeLabels(labels: LabelIn[], area: Rect, hard: Obstacle[] = [], soft: Obstacle[] = []): Placed[] {
  const out: Placed[] = [];
  const order = labels.map((l, i) => ({ l, i })).sort((a, b) => b.l.prio - a.l.prio || a.i - b.i);
  for (const { l } of order) {
    if (l.x < area.x || l.y < area.y || l.x > area.x + area.w || l.y > area.y + area.h) continue;
    let best: Placed | null = null, cost = Infinity;
    l.sizes.forEach((s, si) => spots(l, s).forEach(([x, y], k) => {
      const base = k * 0.5 + si * 1.2;
      if (base >= cost) return;
      const box = { x, y, w: s.w, h: s.h };
      if (!inside(box, area) || out.some((o) => hit(o, box)) || hard.some((o) => o.own !== l.id && hit(o, box))) return;
      let c = base;
      for (const o of soft) if (o.own !== l.id && hit(o, box) && (c += 3) >= cost) return;
      cost = c; best = { id: l.id, size: si, ...box };
    }));
    if (best) out.push(best);
  }
  return out;
}

/** Подпись, которую просили показать (наведение, выбранный квест): место есть всегда, но с заходом на соседей; из области не вылезает */
export function forceLabel(l: LabelIn, area: Rect, hard: Obstacle[] = []): Placed {
  const free = placeLabels([l], area, hard)[0];
  if (free) return free;
  const size = l.sizes.length - 1, s = l.sizes[size];
  const [x, y] = spots(l, s)[2];
  return { id: l.id, size, w: s.w, h: s.h,
    x: Math.max(area.x, Math.min(x, area.x + area.w - s.w)), y: Math.max(area.y, Math.min(y, area.y + area.h - s.h)) };
}

/** Длинное имя — в две строки примерно поровну; короткое или из одного слова не делим */
export function splitName(name: string, min = 14): [string, string] | null {
  if (name.length < min) return null;
  let best: [string, string] | null = null;
  for (let i = name.indexOf(' '); i > 0; i = name.indexOf(' ', i + 1)) {
    const p: [string, string] = [name.slice(0, i), name.slice(i + 1)];
    if (!best || Math.max(p[0].length, p[1].length) < Math.max(best[0].length, best[1].length)) best = p;
  }
  return best;
}
