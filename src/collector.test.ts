import { describe, expect, it } from 'vitest';
import type { Task } from './api';
import { COLLECTOR_ID, collectorRows, findCollector, missingReqs, viewCollector } from './collector';

const task = (p: Partial<Task>): Task => ({
  id: 'x', name: 'X', minPlayerLevel: 1, kappaRequired: false, trader: 'Скупщик', map: null, maps: [],
  objectives: [], requires: [], reqs: [], loyalty: 1, traderReqs: [], ...p,
});

const collector = task({
  id: COLLECTOR_ID, name: 'Коллекционер', kappaRequired: true,
  objectives: [
    { id: 'o1', description: '', optional: false, give: { items: ['axe'], count: 1, fir: true } },
    { id: 'o2', description: '', optional: false, give: { items: ['book'], count: 1, fir: true } },
    { id: 'o3', description: 'не сдача', optional: false },
  ],
  reqs: [{ id: 'q1', status: ['complete'] }, { id: 'q2', status: ['complete'] }, { id: 'q3', status: ['active'] }],
});

describe('collector', () => {
  it('находит квест по id, иначе по ссылке на вики', () => {
    expect(findCollector([task({}), collector])?.id).toBe(COLLECTOR_ID);
    expect(findCollector([task({ id: 'other', wikiLink: 'https://escapefromtarkov.fandom.com/wiki/Collector' })])?.id).toBe('other');
    expect(findCollector([task({})])).toBeUndefined();
  });

  it('строки — только сдача предметов, отметка — цель квеста', () => {
    const rows = collectorRows(collector, { 'o:o2': true });
    expect(rows.map((r) => [r.objId, r.itemId, r.found])).toEqual([['o1', 'axe', false], ['o2', 'book', true]]);
    expect(viewCollector(rows, 'left').map((r) => r.itemId)).toEqual(['axe']);
    expect(viewCollector(rows, 'found').map((r) => r.itemId)).toEqual(['book']);
    expect(viewCollector(rows, 'all')).toHaveLength(2);
  });

  it('сданный квест — всё найдено', () => {
    expect(collectorRows(collector, { [COLLECTOR_ID]: true }).every((r) => r.found)).toBe(true);
  });

  it('не выполненные обязательные квесты — по названиям, «взять» не требует выполнения', () => {
    const all = [collector, task({ id: 'q1', name: 'Первый' }), task({ id: 'q2', name: 'Второй' }), task({ id: 'q3', name: 'Третий' })];
    expect(missingReqs(collector, all, { q1: true })).toEqual(['Второй']);
  });
});
