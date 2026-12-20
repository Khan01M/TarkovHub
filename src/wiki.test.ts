import { describe, expect, it } from 'vitest';
import { RU_WIKI, wikiQuery, wikiUrl } from './wiki';

const EN = 'https://escapefromtarkov.fandom.com/wiki/Debut';

describe('wikiQuery', () => {
  it('убирает хвост [PVP ZONE] и невидимые метки', () => {
    expect(wikiQuery('Подставные лица. Часть 1 [PVP ZONE]')).toBe('Подставные лица. Часть 1');
    expect(wikiQuery('Н\u200eичего\u200e личного')).toBe('Ничего личного');
    expect(wikiQuery('  Проба   пера ')).toBe('Проба пера');
  });
  it('пусто для пустого', () => {
    expect(wikiQuery(undefined)).toBe('');
    expect(wikiQuery('  ')).toBe('');
  });
});

describe('wikiUrl', () => {
  it('ведёт в поиск русской вики с переходом на статью', () => {
    const u = wikiUrl('Проба пера', EN)!;
    expect(u.startsWith(RU_WIKI + 'Special:Search?search=')).toBe(true);
    expect(u.endsWith('&go=Go')).toBe(true);
    expect(decodeURIComponent(new URL(u).searchParams.get('search')!)).toBe('Проба пера');
  });
  it('кодирует спецсимволы названия', () => {
    const u = wikiUrl('Магазин "PMAG" & Co #2', EN)!;
    expect(new URL(u).searchParams.get('search')).toBe('Магазин "PMAG" & Co #2');
    expect(new URL(u).searchParams.get('go')).toBe('Go');
  });
  it('без ссылки на вики от tarkov.dev — ссылки нет', () => {
    expect(wikiUrl('Проба пера', undefined)).toBeUndefined();
    expect(wikiUrl('Проба пера', 'javascript:alert(1)')).toBeUndefined();
  });
  it('без названия — английская ссылка', () => {
    expect(wikiUrl('', EN)).toBe(EN);
    expect(wikiUrl(null, EN)).toBe(EN);
  });
});
