import { describe, it, expect } from 'vitest';
import { createShotFilter } from './shotwatch';
import { lastLocation } from './logwatch';

const shot = (t: string, x: number) => `2026-12-28[${t}]_${x}.0, 2.53, -73.97_0.00000, -0.83160, 0.00000, 0.55541_14.08 (0).png`;

describe('позиция по скриншотам', () => {
  it('старые снимки не ставят точку, новые — по порядку и один раз', () => {
    const f = createShotFilter();
    const a = shot('20-10', 1), b = shot('20-11', 2), c = shot('20-12', 3);
    expect(f([a])).toEqual([]);
    expect(f([c, a, b, 'desktop.ini', '2026-12-28[20-13] (0).png']).map((p) => p.x)).toEqual([2, 3]);
    expect(f([c, a, b])).toEqual([]);
  });
  it('карта из лога — последняя загруженная', () => {
    expect(lastLocation("Location: bigmap, Sid: x\nprofileStatus: 'Status: Busy, Location: Shoreline, Sid: y'")).toBe('Shoreline');
    expect(lastLocation('ничего')).toBe('');
  });
});
