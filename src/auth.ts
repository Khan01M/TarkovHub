// Вход через Discord (Supabase Auth, PKCE).
// PKCE возвращает «?code=…» в строке запроса, а не токены в «#…», поэтому не мешает маршрутам вида #/quests.
import { useEffect, useState } from 'react';
import type { SupabaseClient, Session } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config';
import { desktop } from './position';
import { backoff, RETRY_MIN_MS } from './backoff';

export type AuthStatus =
  | 'off'        // Supabase не настроен
  | 'app'        // EXE/APK: вход только на сайте
  | 'loading'
  | 'signedOut'
  | 'allowed'
  | 'denied'     // вошёл, но не в списке игроков
  | 'error';

export type AuthState = { status: AuthStatus; userId?: string; name?: string; avatar?: string; error?: string };

const configured = !!(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
const inApp = !!desktop || !!(window as any).Capacitor?.isNativePlatform?.() || location.protocol === 'file:';

let client: SupabaseClient | null = null;
let state: AuthState = { status: !configured ? 'off' : inApp ? 'app' : 'loading' };
const listeners = new Set<(s: AuthState) => void>();
/** Пауза между повторами проверки входа */
const pause = backoff();
const set = (s: AuthState) => { state = s; if (s.status !== 'error') pause.reset(); listeners.forEach((l) => l(s)); };

const RETURN_KEY = 'auth:returnHash';
/** Где лежит сохранённый вход этого проекта. Имя то же, что supabase-js 2.118 берёт сам (sb-<проект>-auth-token),
 *  но задаём явно: его читает savedUser(), а у другого проекта на том же адресе — свой ключ. Менять нельзя — всех выкинет. */
const SESSION_KEY = configured ? `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token` : '';

export async function getClient(): Promise<SupabaseClient | null> {
  if (!configured || inApp) return null;
  if (!client) {
    const { createClient } = await import('@supabase/supabase-js');
    client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { storageKey: SESSION_KEY, flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
  }
  return client;
}

const CHECK_MAX_MS = 20_000;   // дольше ждать проверку не заставляем: показываем ошибку и повторяем

/** Чей вход сохранён на устройстве. Клиент без сети отдаёт пустую сессию, хотя вход остался: такого игрока
 *  нельзя считать анонимом — его отметки ушли бы на устройство. При настоящем выходе клиент ключ стирает. */
function savedUser(): Pick<AuthState, 'userId' | 'name' | 'avatar'> | null {
  try {
    const u = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null')?.user;
    if (u?.id) return person(u);
  } catch { /* хранилище недоступно или запись испорчена */ }
  return null;
}
function person(u: any) {
  const m = u.user_metadata || {};
  return { userId: u.id as string, name: m.custom_claims?.global_name || m.full_name || m.name || m.user_name || 'Игрок', avatar: m.avatar_url };
}

// Поколение проверки входа: поздний ответ am_i_allowed после выхода или новой сессии не перезапишет состояние
let gen = 0;

async function applySession(session: Session | null) {
  const my = ++gen;
  if (!session) { notChecked('нет связи с сервером'); return; }
  const u = session.user;
  const base = person(u);
  try {
    const c = await getClient();
    const { data, error } = await c!.rpc('am_i_allowed');
    if (my !== gen) return;
    if (error) throw error;
    set({ ...base, status: data === true ? 'allowed' : 'denied' });
  } catch (e: any) {
    if (my !== gen) return;
    // Кратковременный сбой проверки (сеть, 5xx) у уже допущенного игрока не выкидывает его из аккаунта:
    // иначе прогресс молча переключился бы на локальный
    if (state.status === 'allowed' && state.userId === u.id) { console.warn('am_i_allowed:', e?.message || e); set({ ...base, status: 'allowed' }); return; }
    set({ ...base, status: 'error', error: e?.message || String(e) });
  }
}

/** Проверить вход не вышло: сохранённый вход есть — ошибка с повтором, нет — обычный аноним */
function notChecked(why: string) {
  const u = savedUser();
  set(u ? { ...u, status: 'error', error: why } : { status: 'signedOut' });
}

let connected = false;
/** Загрузить клиент и подписаться на вход; не загрузился — бросает, можно звать снова */
async function connect(): Promise<SupabaseClient | null> {
  const c = await getClient();
  if (!c || connected) return c;
  connected = true;
  c.auth.onAuthStateChange((event, session) => {
    // Обработку откладываем: внутри колбэка нельзя ждать другие вызовы клиента
    if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
      setTimeout(() => applySession(session), 0);
    }
    if (event === 'SIGNED_IN') cleanUrl();
  });
  return c;
}

const checkFailed = () => state.status === 'error' && !!state.userId;

/** «Повторить»: проверить вход сразу, если прошлая проверка не удалась; пауза автоповтора начинается заново */
export async function recheckAuth(): Promise<void> {
  pause.reset();
  await recheck();
}
async function recheck(): Promise<void> {
  if (!checkFailed()) return;
  pause.hit();
  try {
    const c = await connect();
    const { data } = await c!.auth.getSession();
    if (checkFailed()) await applySession(data.session);
  } catch (e: any) {
    if (checkFailed()) notChecked(e?.message || String(e));
  }
}

let started = false;
async function start() {
  if (started || state.status === 'off' || state.status === 'app') return;
  started = true;
  const returning = new URLSearchParams(location.search).has('code'); // вернулись из Discord — вход завершается
  // Входа на устройстве нет — ждать нечего: анониму без сети отметки доступны сразу
  if (state.status === 'loading' && !returning && !savedUser()) set({ status: 'signedOut' });
  // Проверка упала (сеть, 5xx) — повторяем сами: по времени всё реже, сразу — когда сеть вернулась,
  // не чаще раза в полминуты — когда вкладку открыли снова
  const visible = () => document.visibilityState !== 'hidden';
  setInterval(() => { if (visible() && pause.due()) recheck(); }, RETRY_MIN_MS);
  window.addEventListener('online', () => { pause.reset(); if (visible()) recheck(); });
  document.addEventListener('visibilitychange', () => { if (visible() && pause.since(RETRY_MIN_MS)) recheck(); });
  setTimeout(() => { if (state.status === 'loading') notChecked('сервер не отвечает'); }, CHECK_MAX_MS);
  try { await connect(); } catch (e: any) {
    console.warn('auth:', e?.message || e);
    if (state.status === 'loading') notChecked(e?.message || String(e));
  }
}

// Убираем ?code=… из адреса и возвращаем страницу, с которой начинали вход
function cleanUrl() {
  const url = new URL(location.href);
  if (url.searchParams.has('code') || url.searchParams.has('error')) {
    url.searchParams.delete('code'); url.searchParams.delete('error'); url.searchParams.delete('error_description');
    let hash = url.hash;
    try { hash = sessionStorage.getItem(RETURN_KEY) || hash; sessionStorage.removeItem(RETURN_KEY); } catch { /* ignore */ }
    history.replaceState(null, '', url.pathname + url.search + hash);
    dispatchEvent(new HashChangeEvent('hashchange'));
  }
}

export async function signIn() {
  const c = await getClient();
  if (!c) return;
  try { sessionStorage.setItem(RETURN_KEY, location.hash || '#/quests'); } catch { /* ignore */ }
  const { error } = await c.auth.signInWithOAuth({
    provider: 'discord',
    options: { redirectTo: location.origin + location.pathname },
  });
  if (error) set({ ...state, status: 'error', error: error.message });
}

/** Выйти. false — вход остался на устройстве (нет сети, а токен истёк: без обновления клиент
 *  не может ни отозвать вход на сервере, ни снять его локально) — интерфейс «вышел» не показывает.
 *  supabase-js 2.118: при сбое отзыва на сервере локальная сессия всё равно стирается, но если не
 *  удалось сначала прочитать сессию (истёкший токен не обновился), не стирается ничего. Поэтому при
 *  ошибке — второй вызов scope:'local': сессии уже нет — он просто подтверждает выход; есть — ещё раз
 *  пробует снять её только на этом устройстве. */
export async function signOut(): Promise<boolean> {
  const c = await getClient();
  if (!c) return true;
  const { error } = await c.auth.signOut();
  if (error) {
    console.warn('signOut:', error.message);
    const local = await c.auth.signOut({ scope: 'local' });
    if (local.error) { console.warn('signOut local:', local.error.message); return false; }
  }
  gen++; // проверка входа, начатая до выхода, уже не применится
  set({ status: 'signedOut' });
  return true;
}

export function useAuth(): AuthState {
  const [s, setS] = useState(state);
  useEffect(() => {
    listeners.add(setS);
    setS(state);
    start();
    return () => { listeners.delete(setS); };
  }, []);
  return s;
}

export function getAuth() { return state; }
export function onAuth(l: (s: AuthState) => void) { listeners.add(l); return () => listeners.delete(l); }

// Если в адресе ошибка от Discord/Supabase (например, отказ от входа) — показать её
const params = new URLSearchParams(location.search);
if (configured && !inApp && params.get('error')) {
  state = { status: 'error', error: params.get('error_description') || params.get('error') || '' };
  setTimeout(cleanUrl, 0);
}
