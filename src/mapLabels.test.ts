import { describe, expect, it } from 'vitest';
import { placeLabels } from './mapLabels';

const view = { x: 0, y: 0, w: 800, h: 600 };
describe('подписи на карте', () => {
  it('одна подпись — справа от точки', () => {
    expect(placeLabels([{ x: 100, y: 100, text: 'Выход' }], 1, view)[0]).toMatchObject({ anchor: 'start' });
  });
  it('у правого края — слева, чтобы не обрезалась', () => {
    expect(placeLabels([{ x: 780, y: 100, text: 'Длинный выход' }], 1, view)[0]).toMatchObject({ anchor: 'end' });
  });
  it('в куче часть подписей ждёт приближения, вблизи видны все', () => {
    const heap = Array.from({ length: 12 }, (_, i) => ({ x: 400 + i * 3, y: 300 + (i % 3) * 3, text: 'Ворота номер ' + i }));
    const shown = (u: number) => placeLabels(heap, u, view).filter(Boolean).length;
    expect(shown(1)).toBeLessThan(12);
    expect(shown(0.02)).toBe(12);
  });
  it('одно имя у двух соседних точек — один раз, у далёких — дважды', () => {
    const at = (x: number) => placeLabels([{ x: 100, y: 100, text: 'Окраины' }, { x, y: 100, text: 'Окраины' }], 1, view).filter(Boolean).length;
    expect(at(104)).toBe(1); expect(at(500)).toBe(2);
  });
  it('важные показываются всегда', () => {
    const same = [{ x: 9, y: 9, text: 'Терминал' }, { x: 9, y: 9, text: 'Терминал' }];
    expect(placeLabels(same, 1, view, 2)).not.toContain(null);
  });
});
