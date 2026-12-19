import { describe, it, expect } from 'vitest';
import { tilesFor } from './MapView';

// Лаборатория из maps.json tarkov.dev: плитка 175 px, transform [0.575, 281.2, 0.575, 193.7], поворот 270.
// После project() границы [[-80, -477], [-287, -193]] дают sx ∈ [-477, -193], sy ∈ [-287, -80].
const labs = { url: 'x/{z}/{x}/{y}.png', size: 175, min: 2, max: 6, transform: [0.575, 281.2, 0.575, 193.7] as [number, number, number, number] };
const area = { x: -477, y: -287, w: 284, h: 207 };

describe('tilesFor', () => {
  it('на мелком уровне берёт всю сетку в границах карты (проверено: 0..3 есть на сервере, 4 — 404)', () => {
    const { z, list } = tilesFor(labs, area, area, 0, 2);
    expect(z).toBe(2);
    const xs = list.map((t) => t.x), ys = list.map((t) => t.y);
    expect(Math.min(...xs)).toBe(0); expect(Math.max(...xs)).toBe(3);
    expect(Math.min(...ys)).toBe(0); expect(Math.max(...ys)).toBe(3);
  });

  it('плитка лежит там, куда её кладёт формула tarkov.dev (пиксель = 2^z·(a·sx + b))', () => {
    const { list } = tilesFor(labs, area, area, 0, 2);
    const t = list.find((p) => p.x === 1 && p.y === 1)!;
    // левый верхний угол плитки (1,1) на уровне 2: пиксель 175 → sx = (175/4 − 281.2)/0.575
    expect(t.sx).toBeCloseTo((175 / 4 - 281.2) / 0.575, 6);
    expect(t.sy).toBeCloseTo((175 / 4 - 193.7) / 0.575, 6);
    expect(t.sw).toBeCloseTo(175 / 4 / 0.575, 6);
  });

  it('уровень растёт с плотностью экрана и не выходит за min/max', () => {
    expect(tilesFor(labs, area, area, 0.01).z).toBe(2);
    expect(tilesFor(labs, area, area, 1000).z).toBe(6);
    // 0.575 · 2^4 = 9.2 пикселя плитки на единицу — хватает для 9 экранных пикселей на единицу
    expect(tilesFor(labs, area, area, 9).z).toBe(4);
  });

  it('берёт только плитки, видимые в окне', () => {
    const view = { x: -340, y: -190, w: 10, h: 10 };
    const { z, list } = tilesFor(labs, view, area, 50);
    expect(z).toBe(6); // плитка — 175/(64·0.575) ≈ 4.75 единицы, окно 10×10 задевает не больше 3×3
    expect(list.length).toBeGreaterThan(0);
    expect(list.length).toBeLessThanOrEqual(9);
  });

  it('окно вне карты — плиток нет', () => {
    expect(tilesFor(labs, { x: 1000, y: 1000, w: 10, h: 10 }, area, 5).list).toEqual([]);
  });
});
