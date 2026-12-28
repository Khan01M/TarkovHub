// Позиция на карте по скриншотам — прямо в браузере. Игрок один раз выбирает папку Screenshots, и сайт
// смотрит только ИМЕНА новых файлов: EFT пишет в них координаты. Сами картинки не открываем, память игры не трогаем.
// Работает там, где есть выбор папки (Chrome и Edge на компьютере).
import { useSyncExternalStore } from 'react';
import { parseScreenshotName, type Pos } from './position';

type Perm = 'granted' | 'denied' | 'prompt';
type Dir = {
  name: string;
  keys(): AsyncIterable<string>;
  queryPermission?(d: { mode: 'read' }): Promise<Perm>;
  requestPermission?(d: { mode: 'read' }): Promise<Perm>;
};
export type ShotStatus = 'unsupported' | 'off' | 'prompt' | 'watching' | 'lost';
export type ShotState = { status: ShotStatus; folder: string; error: string };

const supported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;
const SHOT = /\.(png|jpe?g|bmp)$/i;

/** Новые скриншоты среди имён папки. Помнит увиденные; первый вызов только запоминает то, что уже лежит */
export function createShotFilter() {
  let seen: Set<string> | null = null;
  return (names: string[]): Pos[] => {
    const shots = names.filter((n) => SHOT.test(n));
    const old = seen;
    seen = new Set(shots); // удалённые из папки забываем
    if (!old) return [];
    // Имя начинается с даты и времени, поэтому порядок имён — порядок снимков
    return shots.filter((n) => !old.has(n)).sort().map(parseScreenshotName).filter((p): p is Pos => !!p && p.yaw !== null);
  };
}

// ---------- IndexedDB: одна запись — выбранная папка ----------
async function store<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await new Promise<IDBDatabase>((ok, no) => {
    const q = indexedDB.open('tarkovhub-shots', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('kv');
    q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error);
  });
  try {
    return await new Promise<T>((ok, no) => {
      const q = f(db.transaction('kv', mode).objectStore('kv'));
      q.onsuccess = () => ok(q.result as T); q.onerror = () => no(q.error);
    });
  } finally { db.close(); }
}

// ---------- состояние ----------
let state: ShotState = { status: supported() ? 'off' : 'unsupported', folder: '', error: '' };
let dir: Dir | null = null;
let filter = createShotFilter();
let worker: Worker | null = null;
let busy = false;
const subs = new Set<() => void>();
const posSubs = new Set<(p: Pos) => void>();
const set = (s: Partial<ShotState>) => { state = { ...state, ...s }; subs.forEach((f) => f()); };

export const useShotWatch = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state, () => state);
export function onShot(cb: (p: Pos) => void) { posSubs.add(cb); return () => { posSubs.delete(cb); }; }

async function scan() {
  const d = dir;
  if (!d || busy) return;
  busy = true;
  try {
    const names: string[] = [];
    for await (const n of d.keys()) names.push(n);
    if (d === dir) for (const p of filter(names)) posSubs.forEach((f) => f(p));
  } catch (e) {
    if (d !== dir) return;
    stopTimer();
    const n = (e as { name?: string })?.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') set({ status: 'prompt' });
    else set({ status: 'lost', error: 'Папка со скриншотами недоступна. Выберите её заново.' });
  } finally { busy = false; }
}
function stopTimer() { worker?.terminate(); worker = null; }
function begin(d: Dir) {
  stopTimer();
  dir = d; filter = createShotFilter();
  set({ status: 'watching', folder: d.name, error: '' });
  worker = new Worker(new URL('./tick.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = scan;
  scan();
}

let started = false;
/** Вспомнить папку с прошлого раза */
export async function initShotWatch() {
  if (started || !supported()) return;
  started = true;
  try {
    const d = await store<Dir | undefined>('readonly', (s) => s.get('dir'));
    if (!d || dir) return;
    if (!d.queryPermission || (await d.queryPermission({ mode: 'read' })) === 'granted') begin(d);
    else { dir = d; set({ status: 'prompt', folder: d.name }); }
  } catch { /* хранилище недоступно — папку выберут заново */ }
}
/** Выбрать папку. Нужен клик пользователя */
export async function pickShots() {
  let d: Dir;
  try {
    d = await (window as any).showDirectoryPicker({ id: 'tarkov-shots', mode: 'read', startIn: 'documents' });
  } catch (e) {
    if ((e as { name?: string })?.name !== 'AbortError') set({ error: 'Не удалось открыть папку.' });
    return;
  }
  begin(d);
  try { await store('readwrite', (s) => s.put(d, 'dir')); } catch { /* проследим до закрытия вкладки */ }
}
/** После перезапуска браузер просит подтвердить доступ к папке ещё раз. Нужен клик */
export async function resumeShots() {
  if (!dir) return;
  try {
    if (!dir.requestPermission || (await dir.requestPermission({ mode: 'read' })) === 'granted') begin(dir);
  } catch { set({ status: 'lost', error: 'Папка со скриншотами недоступна. Выберите её заново.' }); }
}
export async function stopShots() {
  stopTimer(); dir = null;
  set({ status: 'off', folder: '', error: '' });
  try { await store('readwrite', (s) => s.delete('dir')); } catch { /* ignore */ }
}
