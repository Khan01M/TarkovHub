import { describe, expect, it } from 'vitest';
import { IMAGES, inMapArea } from './mapImages';
import { mapKey } from './mapFloors';
import { mergeExits } from './mapExits';
import { UN_PLACES, markUnExits, unPlacesOn, unSub, type UnPlace } from './mapUn';

const P: UnPlace = { map: 'factory', name: 'Лагерь ООН', kind: 'camp', x: 1, z: 2, source: 'player' };

describe('места ООН', () => {
  it('каждое место — на известной карте и в её границах', () => {
    for (const p of UN_PLACES) { expect(IMAGES[mapKey(p.map)], p.name).toBeTruthy(); expect(inMapArea(p.map, p), p.name).toBe(true); }
  });
  it('у варианта карты места те же, у чужой карты их нет', () => {
    expect(unPlacesOn('night-factory', [P])).toEqual([P]);
    expect(unPlacesOn('woods', [P])).toEqual([]);
  });
  it('примерное место так и подписано', () => {
    expect(unSub(P)).toBe('Лагерь');
    expect(unSub({ ...P, approx: true })).toContain('примерно');
    expect(unSub({ ...P, source: 'web', approx: true })).toBe('Лагерь · примерно, по гайдам');
  });
  it('на Резерве, Заводе и в Эпицентре мест нет, лагерь МЧС — на Лесу и примерный', () => {
    for (const m of ['reserve', 'factory', 'night-factory', 'ground-zero', 'ground-zero-21']) expect(unPlacesOn(m)).toEqual([]);
    expect(unPlacesOn('woods').find((p) => p.name.includes('МЧС'))).toMatchObject({ source: 'player', approx: true });
  });
  it('место на выходе: второго значка нет, отмечен сам выход', () => {
    const ex = mergeExits([{ name: 'Блокпост ООН', faction: 'pmc', position: { x: 1, z: 2 } }, { name: 'Перекресток', faction: 'scav', position: { x: 1, z: 2 } }]);
    const r = markUnExits(ex, [{ i: 5, x: 1, z: 2, label: 'Пост' }]);
    expect([...r.hidden]).toEqual([5]);
    expect(r.exits[0].rows).toHaveLength(2);
  });
  it('видно только выход Дикого — название места добавлено, сторон у него нет', () => {
    const r = markUnExits(mergeExits([{ name: 'Перекресток', faction: 'scav', position: { x: 1, z: 2 } }]), [{ i: 0, x: 1, z: 2, label: 'Блокпост ООН' }]);
    expect(r.exits[0]).toMatchObject({ un: true, factions: ['scav'], rows: [{ name: 'Перекресток' }, { name: 'Блокпост ООН', factions: [] }] });
  });
  it('примерное место и место без выхода рядом рисуются сами', () => {
    const ex = mergeExits([{ name: 'Южная дорога', faction: 'pmc', position: { x: 1, z: 2 } }]);
    const r = markUnExits(ex, [{ i: 0, x: 1, z: 2, label: 'Пост', approx: true }, { i: 1, x: 90, z: 2, label: 'Лагерь' }]);
    expect(r.hidden.size).toBe(0);
    expect(r.exits).toEqual(ex);
  });
});
