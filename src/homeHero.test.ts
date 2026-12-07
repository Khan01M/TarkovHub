import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { heroCta } from './homeHero';

describe('heroCta', () => {
  it('аноним — вход, вошедший и EXE/APK — Обзор, проверка входа — пусто', () => {
    expect(heroCta({ status: 'signedOut' })).toBe('login');
    expect(heroCta({ status: 'error' })).toBe('login');
    expect(heroCta({ status: 'error', userId: 'u1' })).toBe('overview');
    expect(heroCta({ status: 'allowed', userId: 'u1' })).toBe('overview');
    expect(heroCta({ status: 'denied', userId: 'u1' })).toBe('overview');
    expect(heroCta({ status: 'off' })).toBe('overview');
    expect(heroCta({ status: 'app' })).toBe('overview');
    expect(heroCta({ status: 'loading' })).toBe('wait');
  });
});

describe('manifest.webmanifest', () => {
  const m = JSON.parse(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));
  it('ярлыки: Квесты, Цены, Обзор — относительные адреса и иконка', () => {
    expect(m.shortcuts.map((s: { url: string }) => s.url)).toEqual(['./#/quests', './#/market', './#/overview']);
    for (const s of m.shortcuts) {
      expect(s.name && s.short_name).toBeTruthy();
      expect(s.icons[0].src).toBe('./icons/icon-192.png');
    }
  });
});
