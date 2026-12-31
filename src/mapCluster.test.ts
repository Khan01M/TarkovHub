import { describe, expect, it } from 'vitest';
import { clusterPoints, nextInStack } from './mapCluster';

describe('clusterPoints', () => {
  it('близкие — вместе, далёкие — отдельно', () => {
    const c = clusterPoints([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 100, y: 0 }], 20);
    expect(c.map((g) => g.idx)).toEqual([[0, 1], [2]]);
    expect(c[0].x).toBe(5);
  });
  it('при приближении группа распадается', () => {
    const at = (s: number) => clusterPoints([{ x: 0, y: 0 }, { x: 10 * s, y: 0 }], 20).length;
    expect([at(1), at(3)]).toEqual([1, 2]);
  });
  it('граница ячейки сетки не разделяет соседей', () => expect(clusterPoints([{ x: 19, y: -1 }, { x: 21, y: 1 }], 20)).toHaveLength(1));
  it('разные ключи не смешивает', () => expect(clusterPoints([{ x: 0, y: 0, key: 'a' }, { x: 1, y: 0, key: 'b' }], 20)).toHaveLength(2));
  it('каждая точка ровно в одной группе', () => {
    const pts = Array.from({ length: 1500 }, (_, i) => ({ x: (i * 37) % 900, y: (i * 91) % 600 }));
    expect(clusterPoints(pts, 22).flatMap((c) => c.idx).sort((a, b) => a - b)).toEqual(pts.map((_, i) => i));
  });
});

describe('nextInStack', () => {
  const pts = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 1, y: 0 }];
  it('листает точки одного места по кругу', () => { expect(nextInStack(pts, 0, 2)).toBe(2); expect(nextInStack(pts, 2, 2)).toBe(0); });
  it('одиночная точка — null', () => expect(nextInStack(pts, 1, 2)).toBeNull());
});
