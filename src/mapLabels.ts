// Подписи на карте без наложений: каждая ищет свободное место у своей точки, не нашла — ждёт, пока карту приблизят.
export type LabelIn = { x: number; y: number; text: string };
export type LabelPlace = { x: number; y: number; anchor: 'start' | 'end' | 'middle' } | null;
type Box = [number, number, number, number]; // x, y, ширина, высота

const hit = (a: Box, b: Box) => a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1];

/**
 * u — размер экранного пикселя в единицах карты, view — видимая область.
 * Возвращает для каждой подписи её место (x, y — опорная точка текста) или null. first — сколько первых подписей важнее остальных
 * и показываются всегда.
 */
export function placeLabels(items: LabelIn[], u: number, view: { x: number; y: number; w: number; h: number }, first = 0): LabelPlace[] {
  const size = 12 * u, h = 14 * u, gap = 9 * u;
  const dots: Box[] = items.map((p) => [p.x - 6 * u, p.y - 6 * u, 12 * u, 12 * u]);
  const taken: Box[] = [];
  const named = new Map<string, LabelIn[]>();
  const inView = (b: Box) => b[0] >= view.x && b[0] + b[2] <= view.x + view.w;
  return items.map((p, i) => {
    // У одного выхода бывает две точки рядом (например, для ЧВК и Дикого) — имя пишем один раз
    const same = named.get(p.text) || [];
    if (i >= first && same.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 60 * u)) return null;
    const w = p.text.length * size * 0.58;
    const spots: [LabelPlace, Box][] = [
      [{ x: p.x + gap, y: p.y + 4 * u, anchor: 'start' }, [p.x + gap, p.y - h / 2, w, h]],
      [{ x: p.x - gap, y: p.y + 4 * u, anchor: 'end' }, [p.x - gap - w, p.y - h / 2, w, h]],
      [{ x: p.x, y: p.y + 19 * u, anchor: 'middle' }, [p.x - w / 2, p.y + 8 * u, w, h]],
      [{ x: p.x, y: p.y - 11 * u, anchor: 'middle' }, [p.x - w / 2, p.y - 22 * u, w, h]],
    ];
    const free = spots.filter(([, b]) => !taken.some((t) => hit(b, t)) && !dots.some((d, j) => j !== i && hit(b, d)));
    // Сначала места, где подпись не обрезает край карты
    const best = free.find(([, b]) => inView(b)) || free[0] || (i < first ? spots[0] : undefined);
    if (!best) return null;
    taken.push(best[1]); named.set(p.text, [...same, p]);
    return best[0];
  });
}
