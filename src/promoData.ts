// Список промокодов: public/promocodes.json — встроенная копия из сборки, свежая берётся с сайта.
// Общий загрузчик для страницы «Промокоды» и плитки на Главной (components/QuickActions.tsx).
// Сайт и приложения (EXE, APK) берут свежую версию с сайта, поэтому для
// обновления кодов достаточно поправить этот файл и сделать push — переустанавливать ничего не нужно.
// Без сети показывается копия, встроенная в приложение при сборке.
import { useEffect, useState } from 'react';
import bundled from '../public/promocodes.json';

export const LIVE_URL = 'https://khan01m.github.io/TarkovHub/promocodes.json';

export type PromoCodeMode = 'pve' | 'season' | 'pvp' | 'unknown';
export type PromoStatus = 'active' | 'check' | 'expired';
export type Code = {
  code: string; mode: PromoCodeMode; status: PromoStatus;
  added?: string; event?: string; rewards: string; noteText?: string;
};
export type PromoFile = { updated: string; note: string; codes: Code[] };

const MODES: readonly string[] = ['pve', 'season', 'pvp', 'unknown'];
const STATUSES: readonly string[] = ['active', 'check', 'expired'];

// Файл с сайта читают все установленные EXE/APK, поэтому доверять ему нельзя:
// берём только записи с понятными полями, остальные молча отбрасываем.
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
function cleanCode(x: any): Code | null {
  if (!x || typeof x !== 'object') return null;
  const code = str(x.code)?.trim();
  if (!code) return null;
  if (typeof x.status !== 'string' || !STATUSES.includes(x.status) || typeof x.mode !== 'string' || !MODES.includes(x.mode)) return null;
  return {
    code, mode: x.mode, status: x.status, rewards: str(x.rewards) || '',
    added: str(x.added), event: str(x.event), noteText: str(x.noteText),
  };
}
export function cleanPromo(d: any): PromoFile | null {
  if (!d || typeof d !== 'object' || !Array.isArray(d.codes)) return null;
  const seen = new Set<string>();
  const codes = (d.codes as unknown[]).map(cleanCode).filter((c): c is Code => {
    if (!c || seen.has(c.code)) return false; // повтор кода сломал бы key в списке
    seen.add(c.code); return true;
  });
  return { updated: str(d.updated) || '', note: str(d.note) || '', codes };
}

/** Промокоды: сразу встроенная копия, затем свежая с сайта. live — пришла с сайта (не из кэша service worker) */
export function usePromo() {
  const [data, setData] = useState<PromoFile>(() => cleanPromo(bundled) || { updated: '', note: '', codes: [] });
  const [live, setLive] = useState(false);
  useEffect(() => {
    const url = location.hostname.endsWith('github.io') ? './promocodes.json' : LIVE_URL;
    let saved = false; // X-TH-Cache: 1 — без сети ответил service worker своей копией (public/sw.js)
    fetch(url, { cache: 'no-cache' })
      .then((r) => (r.ok ? ((saved = r.headers.get('X-TH-Cache') === '1'), r.json()) : Promise.reject()))
      .then((d: unknown) => {
        const clean = cleanPromo(d);
        // Если с сайта пришёл мусор без единого годного кода — остаёмся на встроенной копии
        if (clean && (clean.codes.length > 0 || (d as any).codes.length === 0)) { setData(clean); setLive(!saved); }
      })
      .catch(() => { /* остаёмся на встроенной копии */ });
  }, []);
  return { data, live };
}

/** Сколько кодов работает и сколько стоит проверить — для плитки на Главной */
export function promoCounts(codes: Code[]): { active: number; check: number } {
  let active = 0, check = 0;
  for (const c of codes) {
    if (c.status === 'active') active++;
    else if (c.status === 'check') check++;
  }
  return { active, check };
}
