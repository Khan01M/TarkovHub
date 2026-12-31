import { describe, expect, it } from 'vitest';
import { factionNote, factionPairs } from './factionPairs';

type F = 'BEAR' | 'USEC';
const q = (id: string, name: string, trader: string, faction?: F, gate?: [string, number]) => ({
  id, name, trader, faction, gate: gate ? { v: gate[0], n: gate[1] } : undefined,
});

// Срез настоящих данных tarkov.dev (PvE, 12.2026)
const TASKS = [
  q('mm', 'Металлолом', 'Миротворец', 'BEAR', ['0bde44', 3]),
  q('pz', 'Проезд закрыт', 'Миротворец', 'USEC', ['0bde44', 1]),
  q('bs', 'Бессонница', 'Миротворец', 'BEAR', ['051591', 3]),
  q('pr', 'Противостояние', 'Миротворец', 'USEC', ['051591', 3]),
  q('akm', 'Оружейник. АКМ', 'Механик', 'BEAR'),
  q('m4', 'Оружейник. М4A1', 'Механик', 'USEC'),
  q('aks', 'Оружейник. АКС-74Н', 'Механик', 'BEAR', ['4f532e', 1]),
  q('p226', 'Оружейник. P226R', 'Механик', 'USEC', ['4f532e', 1]),
  q('ob1b', 'Обновка. Часть 1', 'Барахольщик', 'BEAR'),
  q('ob1u', 'Обновка. Часть 1', 'Барахольщик', 'USEC'),
  q('gs', 'Гарантия безопасности', 'Лыжник', 'BEAR'),
  q('jl', 'Жизненный урок', 'Лыжник', 'BEAR'),
  q('vp', 'Выгодное предприятие', 'Лыжник', 'USEC'),
  q('zk', 'Зеленый коридор', 'Прапор', 'BEAR'),
  q('any', 'Оружейник. Часть 1', 'Механик'),
];

describe('factionPairs', () => {
  const p = factionPairs(TASKS);

  it('Металлолом — только BEAR, пары нет (порог ветки другой)', () => {
    expect(p.mm).toEqual({ faction: 'BEAR', other: 'USEC', pair: undefined });
    expect(factionNote(p.mm)).toBe('Только для BEAR: USEC этот квест в игре не получат.');
  });

  it('пара по одинаковому порогу ветки — в обе стороны', () => {
    expect(p.bs.pair).toEqual({ id: 'pr', name: 'Противостояние', same: false });
    expect(p.pr.pair).toEqual({ id: 'bs', name: 'Бессонница', same: false });
    expect(factionNote(p.bs)).toBe('Только для BEAR. У USEC вместо него — «Противостояние».');
    expect(p.aks.pair?.id).toBe('p226');
  });

  it('пара по одинаковому названию', () => {
    expect(p.ob1b.pair?.id).toBe('ob1u');
    expect(p.ob1b.pair?.same).toBe(true);
    expect(factionNote(p.ob1u)).toBe('Только для USEC. У BEAR свой вариант с тем же названием.');
  });

  it('без порога — по началу названия, если вариант один', () => {
    expect(p.akm.pair?.id).toBe('m4');
    expect(p.m4.pair?.id).toBe('akm');
  });

  it('неоднозначно или нет кандидата — пары нет', () => {
    expect(p.gs.pair).toBeUndefined();
    expect(p.vp.pair).toBeUndefined();
    expect(p.zk.pair).toBeUndefined();
  });

  it('квесты для всех не попадают в список', () => {
    expect(p.any).toBeUndefined();
    expect(Object.keys(p)).toHaveLength(TASKS.length - 1);
  });
});
