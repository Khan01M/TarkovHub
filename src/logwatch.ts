// Слежение за папкой Logs игры (Chrome/Edge на ПК, File System Access API).
// Папку выбирают один раз: хэндл лежит в IndexedDB этого браузера, на сервер ничего не уходит.
// Пока сайт открыт и вкладка видна, раз в ~45 с смотрим размер и время изменения логов;
// изменившиеся папки log_<дата>_<версия> перечитываем целиком (режим PvP/PvE — из application-лога
// той же папки) и отдаём новые события в App (LogWatchApplier), который применяет их к прогрессу.
//
// Чистая логика (отбор изменившихся файлов, слияние результатов, что применить) — в начале файла
// и покрыта тестами; работа с браузером — ниже, к window/document обращаемся только при вызове.
import { useSyncExternalStore } from 'react';
import type { GameMode, Task } from './api';
import type { AuthState } from './auth';
import { marksFromLogs, parseLogs, type LogResult } from './logimport';
import { flag, json, readKey, writeKey, K } from './storage';

// ---------- чистая логика ----------

/** Те же два вида файлов, что берёт parseLogs */
export const isLogFile = (name: string) => {
  const n = name.toLowerCase();
  return n.endsWith('.log') && (n.includes('push-notifications') || n.includes('application'));
};

export type Stamp = { size: number; mtime: number };
/** Путь файла (относительно выбранной папки, через «/») → размер и время изменения */
export type Seen = Record<string, Stamp>;
export type FileInfo = Stamp & { path: string };

export const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

/**
 * Какие папки перечитать: где появился новый файл или у файла сменились size/mtime.
 * В разбор идут ВСЕ логи такой папки — режим PvP/PvE определяется по application-логу той же папки.
 * extra — папки, которые надо перечитать в любом случае (не применённые в прошлый раз).
 * next — новое состояние (исчезнувшие файлы забываем).
 */
export function pickChanged(files: FileInfo[], seen: Seen, extra: string[] = []) {
  const dirs = new Set<string>();
  const known = new Set(files.map((f) => dirOf(f.path)));
  for (const d of extra) if (known.has(d)) dirs.add(d);
  const next: Seen = {};
  for (const f of files) {
    next[f.path] = { size: f.size, mtime: f.mtime };
    const was = seen[f.path];
    if (!was || was.size !== f.size || was.mtime !== f.mtime) dirs.add(dirOf(f.path));
  }
  return { dirs: [...dirs].sort(), parse: files.filter((f) => dirs.has(dirOf(f.path))), next };
}

/** Самое позднее событие по квестам в результате (0 — событий нет) */
export const maxAt = (r: LogResult) => Object.values(r.at || {}).reduce((m, x) => Math.max(m, x), 0);

/** Слить два результата одного режима (накопились, пока не применили): по квесту побеждает более позднее событие */
export function mergeResults(a: LogResult, b: LogResult): LogResult {
  const type: Record<string, 10 | 11 | 12> = {};
  const at: Record<string, number> = {};
  for (const r of [a, b]) {
    const put = (id: string, t: 10 | 11 | 12) => {
      const dt = r.at?.[id] ?? 0;
      if (!(id in at) || dt >= at[id]) { at[id] = dt; type[id] = t; }
    };
    r.finished.forEach((id) => put(id, 12));
    r.started.forEach((id) => put(id, 10));
    r.failed.forEach((id) => put(id, 11));
  }
  const pick = (t: number) => Object.keys(type).filter((id) => type[id] === t);
  const raids = Object.values(Object.fromEntries([...a.raids, ...b.raids].map((x) => [x.id, x])));
  return {
    mode: a.mode, finished: pick(12), started: pick(10), failed: pick(11), raids,
    sessions: a.sessions + b.sessions, from: Math.min(a.from, b.from), to: Math.max(a.to, b.to), at,
  };
}

type Changes = Record<string, boolean>;

/**
 * Изменения отметок по логам — ровно как «Применить» в импорте: ids — что отметить выполненным
 * (по логам и предыдущие по цепочкам); выполненным снимаем «взят»/«провален»; взятым ставим «a:»,
 * проваленным «f:» (только квестам из справочника, known). keepDone — не ставить «взят»/«провален»
 * квестам, уже выполненным в cur (для автоприменения: не спорим с ручной отметкой).
 */
export function logChanges(r: Pick<LogResult, 'finished' | 'started' | 'failed'>, ids: string[], known: (id: string) => boolean, keepDone?: Record<string, true>): Changes {
  const ch: Changes = {};
  for (const id of ids) ch[id] = true;
  for (const id of r.finished) { ch['a:' + id] = false; ch['f:' + id] = false; }
  for (const id of r.started) if (known(id) && !ch[id] && !keepDone?.[id]) { ch['a:' + id] = true; ch['f:' + id] = false; }
  for (const id of r.failed) if (known(id) && !keepDone?.[id]) { ch['f:' + id] = true; ch['a:' + id] = false; }
  return ch;
}

export type AutoPlan = { changes: Changes; done: number; taken: number; failed: number };

/**
 * Что применить автоматически: только события позже since (уже применённые или отменённые
 * не возвращаем) и только то, чего ещё нет в прогрессе cur. Ничего не снимаем сверх того, что
 * снимает обычный импорт; «взят»/«провален» уже выполненным квестам не ставим.
 * Пустой changes — применять нечего (тост не показываем).
 */
export function planAuto(r: LogResult, tasks: Task[], cur: Record<string, true>, since: number): AutoPlan {
  const newer = (id: string) => (r.at?.[id] ?? 0) > since;
  const fresh = { ...r, finished: r.finished.filter(newer), started: r.started.filter(newer), failed: r.failed.filter(newer) };
  const known = new Set(tasks.map((t) => t.id));
  const m = marksFromLogs(fresh, tasks);
  const ids = [...m.fromLog, ...m.inferred].filter((id) => !cur[id]);
  const all = logChanges(fresh, ids, (id) => known.has(id), cur);
  const changes: Changes = {};
  for (const [k, v] of Object.entries(all)) if (!!cur[k] !== v) changes[k] = v;
  const set = (p: string) => Object.keys(changes).filter((k) => k.startsWith(p) && changes[k]).length;
  return { changes, done: ids.length, taken: set('a:'), failed: set('f:') };
}

/** Можно ли применять сейчас: прогресс загружен и точно известно, чей он (аккаунт или это устройство) */
export const canAutoApply = (p: { canEdit: boolean; auth: AuthState }) =>
  p.canEdit && p.auth.status !== 'loading' && !(p.auth.status === 'error' && !!p.auth.userId);

/** «По логам: +2 выполнено, 1 взят…» — пустые части не пишем */
export function autoToastText(p: AutoPlan, mode: GameMode, siteMode: GameMode) {
  const parts = [p.done && `+${p.done} выполнено`, p.taken && `${p.taken} взято`, p.failed && `${p.failed} провалено`].filter(Boolean);
  return `По логам${mode !== siteMode ? ` (${mode === 'pve' ? 'PvE' : 'PvP'})` : ''}: ${parts.join(', ')}`;
}

// ---------- File System Access API: минимальные типы (в lib.dom их может не быть) ----------

type Perm = 'granted' | 'denied' | 'prompt';
type PermDesc = { mode: 'read' };
interface FsFile { kind: 'file'; name: string; getFile(): Promise<File> }
interface FsDir {
  kind: 'directory'; name: string;
  values(): AsyncIterable<FsFile | FsDir>;
  queryPermission(d: PermDesc): Promise<Perm>;
  requestPermission(d: PermDesc): Promise<Perm>;
}
type PickerWindow = { showDirectoryPicker(o: { id?: string; mode?: 'read' | 'readwrite' }): Promise<FsDir> };

export const watchSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

// ---------- IndexedDB: одна таблица «ключ → значение» ----------

const DB = 'tarkovhub-logwatch';
const STORE = 'kv';
const HANDLE = 'dir';

function db(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const rq = indexedDB.open(DB, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
    rq.onsuccess = () => ok(rq.result);
    rq.onerror = () => fail(rq.error);
  });
}
async function idb<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  try {
    return await new Promise<T>((ok, fail) => {
      const rq = f(d.transaction(STORE, mode).objectStore(STORE));
      rq.onsuccess = () => ok(rq.result as T);
      rq.onerror = () => fail(rq.error);
    });
  } finally { d.close(); }
}
const loadHandle = () => idb<FsDir | undefined>('readonly', (s) => s.get(HANDLE));
const saveHandle = (h: FsDir) => idb<unknown>('readwrite', (s) => s.put(h, HANDLE));
const dropHandle = () => idb<unknown>('readwrite', (s) => s.delete(HANDLE));

// ---------- состояние слежения на устройстве ----------

const isSeen = (x: unknown): x is Seen => !!x && typeof x === 'object' && !Array.isArray(x);
const isSince = (x: unknown): x is Partial<Record<GameMode, number>> => !!x && typeof x === 'object' && !Array.isArray(x);
const isList = (x: unknown): x is string[] => Array.isArray(x) && x.every((s) => typeof s === 'string');
const ls = () => { try { return window.localStorage; } catch { return null; } };

const readSeen = () => readKey<Seen>(ls(), K.logwatch.files, {}, json(isSeen));
const writeSeen = (v: Seen) => writeKey<Seen>(ls(), K.logwatch.files, v, {}, json(isSeen));
const readDirty = () => readKey<string[]>(ls(), K.logwatch.dirty, [], json(isList));
const writeDirty = (v: string[]) => writeKey<string[]>(ls(), K.logwatch.dirty, v, [], json(isList));
/** Режимы, по которым окно первого чтения ещё ждёт «Применить» или «Отмена» (переживает перезагрузку) */
const readWaiting = () => readKey<string[]>(ls(), K.logwatch.review, [], json(isList));
const writeWaiting = (v: string[]) => writeKey<string[]>(ls(), K.logwatch.review, v, [], json(isList));
const readPaused = () => readKey(ls(), K.logwatch.paused, false, flag);
const writePaused = (v: boolean) => writeKey(ls(), K.logwatch.paused, v, false, flag);
/** Время последнего применённого события по режиму: более ранние события автоматически не применяем */
export const getSince = (mode: GameMode) => readKey(ls(), K.logwatch.since, {}, json(isSince))[mode] ?? 0;
function setSince(mode: GameMode, t: number) {
  const cur = readKey(ls(), K.logwatch.since, {}, json(isSince));
  if ((cur[mode] ?? 0) >= t) return;
  writeKey(ls(), K.logwatch.since, { ...cur, [mode]: t }, {}, json(isSince));
}

/**
 * init — ещё не проверили; unsupported — нет API (не Chrome/Edge на ПК); off — папка не выбрана; prompt — нужно разрешение
 * (кнопка «Продолжить следить»); lost — хэндл потерян или доступ запрещён, выбрать заново;
 * watching — следим; paused — пауза по кнопке.
 */
export type WatchStatus = 'init' | 'unsupported' | 'off' | 'prompt' | 'lost' | 'watching' | 'paused';
export type WatchState = {
  status: WatchStatus;
  folder: string;
  checkedAt: number | null;
  busy: boolean;
  error: string | null;
  /** Итог первого чтения папки — показываем окно «Применить к PvE/PvP» */
  review: LogResult[] | null;
  /** Первое чтение ничего не нашло */
  empty: boolean;
  /** Новые события для автоприменения, по режимам */
  pending: Partial<Record<GameMode, LogResult>>;
};

let state: WatchState = { status: 'init', folder: '', checkedAt: null, busy: false, error: null, review: null, empty: false, pending: {} };
let handle: FsDir | null = null;
const subs = new Set<() => void>();
function set(p: Partial<WatchState>) {
  state = { ...state, ...p };
  subs.forEach((f) => f());
  schedule();
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const snapshot = () => state;
/** Текущее состояние вне React (тесты) */
export const getWatchState = snapshot;

/** Состояние слежения для компонентов */
export function useLogWatch() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

// ---------- обход папки ----------

const MAX_ENTRIES = 5000; // если выбрали не ту папку (диск целиком) — не обходим бесконечно

/** Логи в выбранной папке и на 1–2 уровня глубже: подойдёт и сама log_…, и Logs, и папка над Logs */
async function walk(root: FsDir) {
  const out: { path: string; file: File }[] = [];
  let seen = 0;
  const go = async (dir: FsDir, prefix: string, depth: number) => {
    for await (const e of dir.values()) {
      if (++seen > MAX_ENTRIES) return;
      if (e.kind === 'file') {
        if (isLogFile(e.name)) out.push({ path: prefix + e.name, file: await e.getFile() });
      } else if (depth < 2) await go(e, prefix + e.name + '/', depth + 1);
    }
  };
  await go(root, '', 0);
  return out;
}

async function parse(list: { path: string; file: File }[]) {
  const paths = new Map(list.map((x) => [x.file, x.path] as const));
  return parseLogs(list.map((x) => x.file), (f) => paths.get(f) || f.name);
}

const errName = (e: unknown) => (e as { name?: string } | null)?.name || '';
const errText = (e: unknown) => (e as { message?: string } | null)?.message || String(e);

// Игра дописывает лог прямо сейчас: снимок файла устарел между getFile и чтением — Chrome даёт NotReadableError
const stale = (e: unknown) => errName(e) === 'NotReadableError';
/** Обойти папку и разобрать логи заново, если файл поменялся во время чтения */
async function retryStale<T>(f: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await f(); } catch (e) { if (!stale(e) || i >= tries) throw e; }
  }
}

function fail(e: unknown) {
  const n = errName(e);
  if (stale(e)) set({ busy: false }); // не ошибка: перечитаем при следующем опросе
  else if (n === 'NotAllowedError' || n === 'SecurityError') set({ status: 'prompt', busy: false });
  else if (n === 'NotFoundError') set({ status: 'lost', busy: false, error: 'Папка не найдена — выберите её заново.' });
  else set({ busy: false, error: 'Не удалось прочитать логи: ' + errText(e) });
}

// gen — поколение папки: ответ опроса по прежней папке (или до «Отключить») отбрасываем.
// baselining — идёт первое чтение: опрос в это время не запускаем (иначе применил бы всю историю без окна).
let gen = 0;
let baselining = false;
const DAY_MS = 86_400_000; // запас на расхождение часов: время события — серверное, время файла — этого ПК
/**
 * Чтение папки целиком. Режим, за которым ещё не следили, — в окно «Применить» и ждёт решения.
 * Режим, за которым уже следили (папку выбрали ещё раз), — события после since применяем сами, как при опросе.
 * since здесь не двигаем: иначе всё, что не успели применить до перезагрузки, пропало бы молча.
 * showAll — показать в окне и уже отслеживаемые режимы (папку выбрал игрок).
 */
async function baseline(showAll: boolean) {
  if (!handle) return;
  const my = ++gen;
  baselining = true;
  set({ busy: true, error: null, review: null, empty: false });
  try {
    const h = handle;
    const { list, res } = await retryStale(async () => { const list = await walk(h); return { list, res: await parse(list) }; });
    if (my !== gen) return;
    writeSeen(pickChanged(list.map((x) => ({ path: x.path, size: x.file.size, mtime: x.file.lastModified })), {}).next);
    const waiting = res.filter((r) => !getSince(r.mode));
    const pending: WatchState['pending'] = {};
    for (const r of res) if (!waiting.includes(r) && maxAt(r) > getSince(r.mode)) pending[r.mode] = r;
    // Пока не применили — помним папки, где могут быть события позже since (см. checkNow)
    const from = Math.min(...Object.values(pending).map((r) => getSince(r.mode))) * 1000 - DAY_MS;
    writeDirty([...new Set(list.filter((x) => x.file.lastModified >= from).map((x) => dirOf(x.path)))]);
    writeWaiting(waiting.map((r) => r.mode));
    const review = showAll ? res : waiting;
    set({ busy: false, review: review.length ? review : null, empty: !res.length, checkedAt: Date.now(), pending });
  } catch (e) { if (my === gen) fail(e); } finally { if (my === gen) baselining = false; }
}

let running = false;
/** Опрос: перечитать изменившиеся папки и добавить новое к ожидающему применения */
export async function checkNow() {
  if (!handle || state.status !== 'watching' || running || baselining) return;
  // Состояния файлов нет (очистили хранилище) — не применяем всю историю молча, а показываем окно
  if (!Object.keys(readSeen()).length) { await baseline(true); return; }
  // Вкладку закрыли, не ответив в окне первого чтения, — показываем его снова
  if (readWaiting().some((m) => !state.review?.some((r) => r.mode === m))) { await baseline(false); return; }
  running = true;
  const my = gen;
  try {
    const h = handle;
    const { dirs, next, res } = await retryStale(async () => {
      const list = await walk(h);
      const files = list.map((x) => ({ path: x.path, size: x.file.size, mtime: x.file.lastModified }));
      const { dirs, next } = pickChanged(files, readSeen(), readDirty());
      const res = dirs.length ? await parse(list.filter((x) => dirs.includes(dirOf(x.path)))) : [];
      return { dirs, next, res };
    });
    if (my !== gen) return;
    if (dirs.length) {
      const pending = { ...state.pending };
      let review = state.review;
      const waiting = readWaiting();
      for (const r of res) {
        // Окно режима ещё открыто — новое добавляем в него: примени мы только новое, since перескочил бы через старое
        if (waiting.includes(r.mode) && review?.some((x) => x.mode === r.mode)) review = review.map((x) => (x.mode === r.mode ? mergeResults(x, r) : x));
        else pending[r.mode] = pending[r.mode] ? mergeResults(pending[r.mode]!, r) : r;
      }
      writeSeen(next);
      // Пока не применили — помним папки: если вкладку закроют раньше, перечитаем при следующем запуске
      if (res.length) writeDirty([...new Set([...readDirty(), ...dirs])]);
      set({ pending, review, checkedAt: Date.now(), error: null });
    } else {
      writeSeen(next);
      set({ checkedAt: Date.now(), error: null });
    }
  } catch (e) { if (my === gen) fail(e); } finally { running = false; }
}

/** Забрать новые события режима для применения (App) */
export function takePending(mode: GameMode): LogResult | null {
  const r = state.pending[mode] || null;
  if (r) { const pending = { ...state.pending }; delete pending[mode]; set({ pending }); }
  return r;
}

/** События режима применены (или применять было нечего): дальше их не предлагаем */
export function markApplied(mode: GameMode, r: LogResult) {
  setSince(mode, maxAt(r));
  if (!state.pending.regular && !state.pending.pve) writeDirty([]);
}

/** Окно первого чтения: по итогу r решили (применили или «Отмена») — убрать его, дальше только новое */
export function closeReview(r: LogResult) {
  const cur = state.review?.find((x) => x.mode === r.mode);
  const rest = (state.review || []).filter((x) => x.mode !== r.mode);
  const pending = { ...state.pending };
  const waiting = readWaiting();
  // Уже отслеживаемому режиму since не двигаем: его события применяются сами, и могли ещё не успеть
  if (waiting.includes(r.mode)) {
    setSince(r.mode, maxAt(r));
    writeWaiting(waiting.filter((m) => m !== r.mode));
    // Пока применяли, опрос добавил новое — его в r не было, применим отдельно
    if (cur && maxAt(cur) > maxAt(r)) pending[r.mode] = cur;
    if (!Object.keys(pending).length && !rest.length) writeDirty([]);
  }
  set({ review: rest.length ? rest : null, empty: false, pending });
}

// ---------- опрос по таймеру ----------

const POLL_MS = 45_000;
let timer: ReturnType<typeof setInterval> | undefined;
let polling = false;
function schedule() {
  const want = state.status === 'watching' && typeof document !== 'undefined' && document.visibilityState === 'visible';
  if (want === polling) return;
  polling = want;
  clearInterval(timer);
  if (want) timer = setInterval(() => { checkNow(); }, POLL_MS);
}

let started = false;
/** Запуск один раз при старте приложения (App) */
export async function initLogWatch() {
  if (started) return;
  started = true;
  if (!watchSupported()) { set({ status: 'unsupported' }); return; }
  document.addEventListener('visibilitychange', () => {
    schedule();
    if (document.visibilityState === 'visible') checkNow();
  });
  try {
    handle = (await loadHandle()) || null;
    if (!handle) { set({ status: 'off' }); return; }
    const p = await handle.queryPermission({ mode: 'read' });
    if (p === 'granted') { set({ status: readPaused() ? 'paused' : 'watching', folder: handle.name }); checkNow(); }
    else if (p === 'prompt') set({ status: 'prompt', folder: handle.name });
    else set({ status: 'lost', folder: handle.name });
  } catch {
    handle = null;
    set({ status: 'lost' });
  }
}

/** Выбрать папку (первый раз или «Сменить папку»). Нужен жест пользователя. */
export async function pickFolder() {
  let h: FsDir;
  try {
    h = await (window as unknown as PickerWindow).showDirectoryPicker({ id: 'tarkov-logs', mode: 'read' });
  } catch (e) {
    if (errName(e) !== 'AbortError') set({ error: 'Не удалось открыть папку: ' + errText(e) });
    return;
  }
  handle = h;
  writePaused(false);
  try { await saveHandle(h); } catch { /* не сохранилось — проследим до закрытия вкладки */ }
  set({ status: 'watching', folder: h.name, error: null });
  await baseline(true);
}

/** «Продолжить следить»: после перезапуска браузера (разрешение) или после паузы */
export async function resumeWatch() {
  if (!handle) { set({ status: 'lost' }); return; }
  try {
    // Из «prompt» сразу спрашиваем разрешение — пока жив жест пользователя (клик по кнопке)
    const p = state.status === 'prompt' ? await handle.requestPermission({ mode: 'read' }) : await handle.queryPermission({ mode: 'read' });
    if (p !== 'granted' && (await handle.requestPermission({ mode: 'read' })) !== 'granted') {
      set({ status: 'prompt' });
      return;
    }
  } catch { set({ status: 'lost' }); return; }
  writePaused(false);
  set({ status: 'watching', error: null });
  checkNow();
}

export function pauseWatch() {
  writePaused(true);
  set({ status: 'paused' });
}

/** «Отключить»: забыть папку и состояние файлов на этом устройстве */
export async function disconnectWatch() {
  handle = null;
  gen++;
  baselining = false;
  writeSeen({}); writeDirty([]); writeWaiting([]); writePaused(false);
  writeKey(ls(), K.logwatch.since, {}, {}, json(isSince));
  set({ status: 'off', folder: '', checkedAt: null, error: null, review: null, empty: false, pending: {} });
  try { await dropHandle(); } catch { /* ignore */ }
}
