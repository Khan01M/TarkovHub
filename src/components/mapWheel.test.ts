import { describe, it, expect, vi } from 'vitest';
vi.mock('../mapAssets', () => ({}));
import { wheelKind, wheelZoom } from './MapView';

const ev = (o: Partial<WheelEvent>) => ({ ctrlKey: false, deltaX: 0, deltaY: 0, deltaMode: 0, ...o }) as WheelEvent;
describe('колесо и тачпад на карте', () => {
  it('колесо мыши — масштаб', () => { expect(wheelKind(ev({ deltaY: 100 }))).toBe('mouse'); expect(wheelKind(ev({ deltaY: 3, deltaMode: 1 }))).toBe('mouse'); });
  it('тачпад двумя пальцами — сдвиг', () => {
    expect(wheelKind(ev({ deltaY: 4 }))).toBe('pan');
    expect(wheelKind(ev({ deltaY: 12.5 }))).toBe('pan');
    expect(wheelKind(ev({ deltaX: 30, deltaY: 100 }))).toBe('pan');
  });
  it('щипок — масштаб', () => { expect(wheelKind(ev({ ctrlKey: true, deltaY: 2 }))).toBe('pinch'); });
  it('масштаб плавный и ограничен', () => {
    expect(wheelZoom(ev({ deltaY: 100 }), 'mouse')).toBeCloseTo(1.197, 2);
    expect(wheelZoom(ev({ deltaY: -1000 }), 'mouse')).toBeCloseTo(1 / 1.2, 5);
    const small = wheelZoom(ev({ deltaY: 2 }), 'pinch');
    expect(small).toBeGreaterThan(1); expect(small).toBeLessThan(1.03);
  });
});
