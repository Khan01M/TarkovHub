import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_MAP_KEY, decodeMap, encodeMap, findMap, lastRaid, readSavedMap, resolveMap, saveMap, takeMapLink } from './currentMap';

const MAPS = [
  { id: 'id-customs', name: 'Таможня', normalizedName: 'customs', nameId: 'bigmap' },
  { id: 'id-night', name: 'Ночной Завод', normalizedName: 'night-factory', nameId: 'factory4_night' },
  { id: 'id-day', name: 'Завод', normalizedName: 'factory', nameId: 'factory4_day' },
  { id: 'id-shore', name: 'Берег', normalizedName: 'shoreline', nameId: 'Shoreline' },
  { id: 'id-21', name: 'Эпицентр 21+', normalizedName: 'ground-zero-21', nameId: 'Sandbox_high' },
];
const shown = (raid: { map: string; t: number } | null = null) => resolveMap(MAPS, raid, readSavedMap()).map?.normalizedName;

const session = new Map<string, string>();
beforeEach(() => {
  session.clear();
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => session.get(k) ?? null });
  localStorage.clear();
  saveMap('x', 1); // сбрасывает память модуля после теста с переполнением
  localStorage.clear();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('сохранение выбора', () => {
  it('выбрали на одной странице — видно на другой', () => {
    saveMap('customs');
    expect(shown()).toBe('customs');
  });
  it('запись туда-обратно, битое значение', () => {
    expect(decodeMap(encodeMap({ map: 'Улицы Таркова', at: 1700000000000 }))).toEqual({ map: 'Улицы Таркова', at: 1700000000000 });
    for (const bad of [null, '', '|customs', 'abc|customs', '5|']) expect(decodeMap(bad)).toBeNull();
  });
  it('хранилище переполнено — выбор живёт до перезагрузки, прежняя запись его не перебивает', () => {
    saveMap('customs', 100);
    // vitest.setup — обычный объект, поэтому подменяем метод у него самого
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    saveMap('shoreline', 200);
    expect(shown()).toBe('shoreline');
    spy.mockRestore();
    saveMap('factory', 300);
    expect(shown()).toBe('factory');
  });
});

describe('старые ключи — вход', () => {
  it('«Рейд»: название карты и время из sessionStorage', () => {
    session.set('s:raid:map', '500|Таможня');
    expect(readSavedMap()).toEqual({ map: 'Таможня', at: 500 });
    expect(shown()).toBe('customs');
    expect(shown({ map: 'Shoreline', t: 400 })).toBe('customs');
  });
  it('«Карты»: normalizedName без времени; рейд из логов новее', () => {
    localStorage.setItem('map', 'shoreline');
    expect(shown()).toBe('shoreline');
    expect(shown({ map: 'bigmap', t: 1 })).toBe('customs');
  });
  it('новый ключ важнее старых', () => {
    session.set('s:raid:map', '500|Таможня');
    localStorage.setItem('map', 'factory');
    localStorage.setItem(CURRENT_MAP_KEY, '1|shoreline');
    expect(shown()).toBe('shoreline');
  });
  it('mapById, mapByName, mapTask: карта и квест, ключи одноразовые', () => {
    localStorage.setItem('mapById', 'id-shore');
    expect(takeMapLink(MAPS)).toEqual({ map: MAPS[3], task: '' });
    expect(takeMapLink(MAPS)).toBeNull();
    localStorage.setItem('mapByName', 'Таможня'); localStorage.setItem('mapTask', 'q1');
    expect(takeMapLink(MAPS)).toEqual({ map: MAPS[0], task: 'q1' });
    expect(localStorage.getItem('mapTask')).toBeNull();
  });
  it('карты ещё не загрузились — ссылка ждёт; неизвестная карта — ссылки нет', () => {
    localStorage.setItem('mapByName', 'Луна');
    expect(takeMapLink([])).toBeNull();
    expect(localStorage.getItem('mapByName')).toBe('Луна');
    expect(takeMapLink(MAPS)).toBeNull();
    expect(localStorage.getItem('mapByName')).toBeNull();
  });
  it('новый выбор отменяет незавершённый переход', () => {
    localStorage.setItem('mapById', 'id-shore');
    saveMap('customs');
    expect(takeMapLink(MAPS)).toBeNull();
  });
});

describe('какую карту показать', () => {
  const saved = (map: string, at: number) => ({ map, at });
  const at = (raid: { map: string; t: number } | null, s: ReturnType<typeof saved> | null) => {
    const r = resolveMap(MAPS, raid, s);
    return [r.map?.normalizedName, r.chosen];
  };
  it('позже то и важнее: рейд или выбор', () => {
    expect(at({ map: 'bigmap', t: 100 }, saved('shoreline', 200))).toEqual(['shoreline', true]);
    expect(at({ map: 'bigmap', t: 300 }, saved('shoreline', 200))).toEqual(['customs', true]);
  });
  it('ночной Завод из логов — ночной; событие и неизвестный вариант — основная карта', () => {
    expect(at({ map: 'factory4_night', t: 1 }, null)).toEqual(['night-factory', true]);
    expect(at({ map: 'bigmap_event', t: 1 }, null)).toEqual(['customs', true]);
  });
  it('ничего не выбрано или карта пропала — первая по алфавиту, без пометки «выбрана»', () => {
    expect(at(null, null)).toEqual(['shoreline', false]);
    expect(at({ map: 'moon', t: 5 }, saved('mars', 1))).toEqual(['shoreline', false]);
    expect(resolveMap([], null, saved('customs', 1)).map).toBeUndefined();
  });
  it('ничего не выбрано — карта, где больше всего квестов; выбор и рейд важнее', () => {
    const r = (raid: { map: string; t: number } | null, s: ReturnType<typeof saved> | null) => { const x = resolveMap(MAPS, raid, s, 'Таможня'); return [x.map?.normalizedName, x.chosen]; };
    expect(r(null, null)).toEqual(['customs', false]);
    expect(r(null, saved('shoreline', 1))).toEqual(['shoreline', true]);
    expect(resolveMap(MAPS, null, null, 'Марс').map?.normalizedName).toBe('shoreline');
  });
  it('findMap: основная карта раньше варианта, вариант — когда другой нет', () => {
    expect(findMap(MAPS, 'Завод')?.id).toBe('id-day');
    expect(findMap(MAPS, 'Завод (ночь)')?.id).toBe('id-day');
    expect(findMap(MAPS, 'Эпицентр')?.id).toBe('id-21');
    expect(findMap(MAPS, 'id-night')?.id).toBe('id-night');
    expect(findMap(MAPS, '')).toBeUndefined();
  });
  it('lastRaid — по времени, а не по порядку', () => {
    expect(lastRaid([{ t: 5, map: 'a' }, { t: 9, map: 'b' }, { t: 1, map: 'c' }])?.map).toBe('b');
    expect(lastRaid([])).toBeNull();
  });
});
