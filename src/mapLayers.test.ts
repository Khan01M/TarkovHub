import { describe, expect, it } from 'vitest';
import { buildPois, poiEnabled, type Poi } from './mapLayers';
import type { UnPlace } from './mapUn';

const at = (x: number, z: number) => ({ x, y: 0, z });
const data = {
  mobs: { bossSanitar: { name: 'Санитар', normalizedName: 'sanitar' }, untarQRF: { name: 'untarQRF' }, pmcUSEC: { name: 'USEC', normalizedName: 'usec' }, bossBullyBlackDiv: { name: 'Black\nDivision' } },
  maps: [{
    normalizedName: 'shoreline',
    spawns: [
      { zoneName: 'ZonePort', position: at(1, 1), categories: ['boss', 'bot'] },
      { zoneName: 'ZonePort', position: at(2, 2), categories: ['season02untarqrf', 'boss'] },
      { zoneName: 'ZonePort', position: at(3, 3), categories: ['season02untar'] },
    ],
    bosses: [
      { mob: 'bossSanitar', spawnChance: 0.3, spawnLocations: [{ name: 'Порт', spawnKey: 'ZonePort', chance: 1 }] },
      { mob: 'bossSanitar', spawnChance: 0.8, spawnLocations: [{ name: 'Порт', spawnKey: 'ZonePort', chance: 1 }] },
      { mob: 'untarQRF', spawnChance: 1, spawnLocations: [{ spawnKey: 'ZonePort', positions: [at(9, 9)] }] },
      { mob: 'pmcUSEC', spawnChance: 1, spawnLocations: [{ spawnKey: 'Z', positions: [at(5, 5)] }] },
      { mob: 'bossBullyBlackDiv', spawnChance: 1, spawnLocations: [{ spawnKey: 'Z', positions: [at(6, 6)] }] },
    ],
  }],
};
const build = (mode?: 'pve' | 'regular' | 'pvp-season', un: UnPlace[] = []) => buildPois(data, null, {}, mode, un).shoreline;
const untar = (l: Poi[]) => l.filter((p) => /untar/i.test(p.label) || p.x === 9);

describe('buildPois', () => {
  it('в PvE и обычном режиме бойцов ООН нет: ни отрядов, ни их точек появления', () => {
    for (const mode of [undefined, 'pve', 'regular'] as const) {
      const l = build(mode);
      expect(untar(l)).toEqual([]);
      expect(l.some((p) => p.x === 2 || p.x === 3)).toBe(false);
      expect(l.some((p) => p.kind === 'un')).toBe(false);
    }
  });
  it('в «Сезоне» отряды остаются как были', () => expect(untar(build('pvp-season'))).toHaveLength(1));
  it('у босса, записанного дважды, — больший шанс и страница босса', () => {
    const s = build().filter((p) => p.label === 'Санитар');
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ kind: 'boss', chance: 0.8, zone: 'ZonePort', slug: 'sanitar' });
  });
  it('боты-ЧВК — отдельно от боссов', () => expect(build().filter((p) => p.kind === 'aipmc').map((p) => p.label)).toEqual(['USEC']));
  it('перевод строки в имени заменяет пробелом', () => expect(build().some((p) => p.label === 'Black Division')).toBe(true));
  it('места ООН видны во всех режимах', () => {
    const un: UnPlace[] = [{ map: 'shoreline', name: 'Лагерь ООН', kind: 'camp', x: 7, z: 7, source: 'player', approx: true }];
    for (const mode of ['pve', 'regular', 'pvp-season'] as const)
      expect(build(mode, un).filter((p) => p.kind === 'un')).toEqual([{ kind: 'un', x: 7, z: 7, label: 'Лагерь ООН', sub: 'Лагерь · место отмечено примерно', approx: true }]);
  });
});

describe('poiEnabled', () => {
  it('без выбора включены боссы и места ООН, выбор игрока важнее', () => {
    expect((['boss', 'un', 'aipmc', 'stash'] as const).map((k) => poiEnabled({}, k))).toEqual([true, true, false, false]);
    expect([poiEnabled({ un: false }, 'un'), poiEnabled({ stash: true }, 'stash')]).toEqual([false, true]);
  });
});
