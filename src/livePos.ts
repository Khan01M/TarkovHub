// Трансляция позиции с ПК на телефон (как «remote» у tarkov.dev).
// ПК-версия берёт позицию из имени скриншота и рассылает её через Supabase Realtime Broadcast
// в канал по коду связи. Телефон/сайт с тем же кодом видит точку на своей карте.
// Ничего не хранится в базе: сообщения идут только тем, кто сейчас подписан на канал.
// Читаем только скриншоты, которые игра сама сохраняет, — никакой памяти игры.
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config';
import type { Pos } from './position';

export type LiveMsg = { map: string; x?: number; y?: number; z?: number; yaw?: number | null; t: number };

// Без похожих символов (0/O, 1/I/L), чтобы код легко переписать с экрана
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;

export function newCode(): string {
  const a = new Uint32Array(6);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => ABC[n % ABC.length]).join('');
}

export const normCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

/** Проверяет и чистит пришедшее сообщение: в канал может написать любой, кто знает код */
export function parseMsg(p: unknown): LiveMsg | null {
  const o = p as Record<string, unknown> | null;
  if (!o || typeof o.map !== 'string' || !/^[a-z0-9-]{1,40}$/.test(o.map)) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e5 ? v : undefined);
  const m: LiveMsg = { map: o.map, t: typeof o.t === 'number' ? o.t : Date.now() };
  const x = num(o.x), y = num(o.y), z = num(o.z);
  if (x !== undefined && z !== undefined) { m.x = x; m.y = y ?? 0; m.z = z; m.yaw = num(o.yaw) ?? null; }
  return m;
}

export function msgToPos(m: LiveMsg): Pos | null {
  return m.x === undefined || m.z === undefined ? null : { x: m.x, y: m.y ?? 0, z: m.z, yaw: m.yaw ?? null, time: m.t };
}

// Отдельный клиент только для Realtime: без входа и без сессии, работает и в ПК-версии/APK,
// где обычный вход через Discord отключён
let rt: SupabaseClient | null = null;
async function getRealtime(): Promise<SupabaseClient | null> {
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) return null;
  if (!rt) {
    const { createClient } = await import('@supabase/supabase-js');
    rt = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'th-live' } });
  }
  return rt;
}

export type LiveConn = { send: (m: LiveMsg) => void; close: () => void };

/**
 * Подключиться к каналу. onMsg — входящие позиции (для зрителя), onState — «подключено/ошибка».
 * Свои сообщения отправителю не возвращаются.
 */
export async function connectLive(
  code: string,
  onMsg: (m: LiveMsg) => void,
  onState: (s: 'on' | 'off' | 'error') => void,
): Promise<LiveConn | null> {
  const sb = await getRealtime();
  if (!sb) { onState('error'); return null; }
  let last: LiveMsg | null = null;
  const ch: RealtimeChannel = sb.channel(`th-live-${code}`, { config: { broadcast: { self: false } } });
  ch.on('broadcast', { event: 'pos' }, ({ payload }) => { const m = parseMsg(payload); if (m) onMsg(m); })
    // Новый зритель просит последнюю позицию — отправитель отвечает
    .on('broadcast', { event: 'hello' }, () => { if (last) ch.send({ type: 'broadcast', event: 'pos', payload: last }); })
    .subscribe((st) => {
      if (st === 'SUBSCRIBED') { onState('on'); ch.send({ type: 'broadcast', event: 'hello', payload: {} }); }
      else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') onState('error');
      else if (st === 'CLOSED') onState('off');
    });
  return {
    send: (m) => { last = m; ch.send({ type: 'broadcast', event: 'pos', payload: m }); },
    close: () => { sb.removeChannel(ch); },
  };
}
