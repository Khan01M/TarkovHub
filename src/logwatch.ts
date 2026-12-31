// Слежение за папкой Logs игры (Chrome/Edge на ПК, File System Access API).
// Папку выбирают один раз: хэндл лежит в IndexedDB этого браузера, на сервер ничего не уходит.
// Пока сайт открыт и вкладка видна, раз в ~45 с смотрим размер и время изменения логов;
// изменившиеся папки log_<дата>_<версия> перечитываем целиком (режим PvP/PvE — из application-лога
// той же папки) и отдаём новые события в App (LogWatchApplier), который применяет их к прогрессу.
// Отметка «применено до…» своя у каждого владельца прогресса (аккаунт или это устройство) и двигается только
// после того, как отметки сохранены: сбой, закрытая вкладка или смена входа событий не съедают.
//
// Чистая логика (отбор изменившихся файлов, слияние результатов, что применить) — в начале файла
// и покрыта тестами; работа с браузером — ниже, к window/document обращаемся только при вызове.
import { useSyncExternalStore } from 'react';
import { GAME_MODES, MODE_NAME } from './api';
import type { GameMode, Task } from './api';
import { ownerLock } from './account';
import type { AuthState } from './auth';
import { isOutputLog } from './logDumps';
import { marksFromLogs, parseLogs, type LogResult } from './logimport';
import { clearQuests } from './logQuests';
import { flag, json, readKey, str, writeKey, K } from './storage';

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
  const taken = { ...a.taken };
  for (const [id, t] of Object.entries(b.taken || {})) taken[id] = Math.max(t, taken[id] ?? 0);
  const raids = Object.values(Object.fromEntries([...a.raids, ...b.raids].map((x) => [x.id, x])));
  return {
    mode: a.mode, finished: pick(12), started: pick(10), failed: pick(11), raids,
    sessions: a.sessions + b.sessions, from: Math.min(a.from, b.from), to: Math.max(a.to, b.to), at, taken,
    dirs: { ...a.dirs, ...b.dirs },
  };
}

type EvType = 10 | 11 | 12;
type QuestEvent = { id: string; type: EvType; dt: number };
const eventsOf = (r: LogResult): QuestEvent[] => ([['finished', 12], ['started', 10], ['failed', 11]] as const)
  .flatMap(([k, type]) => r[k].map((id) => ({ id, type, dt: r.at?.[id] ?? 0 })));

/** До какого события применили: t — его время (сек), ids — применённые события этой секунды (время в логах — целые
 *  секунды, второе событие той же секунды может прийти позже). Без ids — применено всё по t включительно. */
export type Mark = { t: number; ids?: string[] };
const evKey = (e: QuestEvent) => `${e.type}:${e.id}`;
const isNew = (e: QuestEvent, m: Mark) => e.dt > m.t || (e.dt === m.t && !!m.ids && !m.ids.includes(evKey(e)));
const hasNew = (r: LogResult, m: Mark) => eventsOf(r).some((e) => isNew(e, m));
export function markOf(r: LogResult): Mark {
  const t = maxAt(r);
  return { t, ids: eventsOf(r).filter((e) => e.dt === t).map(evKey) };
}
/** Отметка только вперёд; в одну и ту же секунду применённые события складываются */
export function joinMarks(a: Mark | undefined, b: Mark): Mark {
  if (!a || b.t > a.t) return b;
  if (b.t < a.t || !a.ids) return a;
  return { t: a.t, ids: [...new Set([...a.ids, ...(b.ids || [])])] };
}
const only = (r: LogResult, ok: (e: QuestEvent) => boolean): LogResult => {
  const ev = eventsOf(r).filter(ok);
  const ids = (t: EvType) => ev.filter((e) => e.type === t).map((e) => e.id);
  return { ...r, finished: ids(12), started: ids(10), failed: ids(11) };
};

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
  for (const id of r.failed) if (known(id) && !ch[id] && !keepDone?.[id]) { ch['f:' + id] = true; ch['a:' + id] = false; }
  return ch;
}

export type AutoPlan = { all: Changes; changes: Changes; done: number; taken: number; failed: number; unknown: LogResult };

/**
 * Что применить автоматически: только события позже since (уже применённые или отменённые
 * не возвращаем) и отложенные later — квесты, которых раньше не было в справочнике. Ничего не снимаем сверх того,
 * что снимает обычный импорт; «взят»/«провален» уже выполненным квестам не ставим.
 * all — полный набор для записи: и то, что уже на экране, — только так запись ответит, сохранено ли оно.
 * changes — чего ещё нет в прогрессе cur (для тоста). unknown — события квестов не из справочника: отложить.
 */
export function planAuto(r: LogResult, tasks: Task[], cur: Record<string, true>, since: number | Mark, later: LogResult | null = null): AutoPlan {
  const mark = typeof since === 'number' ? { t: since } : since;
  const known = new Set(tasks.map((t) => t.id));
  const newer = only(r, (e) => isNew(e, mark));
  const found = later ? mergeResults(later, newer) : newer;
  const fresh = only(found, (e) => known.has(e.id));
  // Своё событие предыдущего квеста могло быть применено раньше (или лежать в другой папке) — сверяем и с ним
  const own = later ? mergeResults(later, r) : r;
  const m = marksFromLogs(fresh, tasks, (id) => !cur[id] && (!!cur['a:' + id] || !!cur['f:' + id]), own);
  const ids = [...m.fromLog, ...m.inferred];
  const all = logChanges(fresh, ids, (id) => known.has(id), cur);
  const changes: Changes = {};
  for (const [k, v] of Object.entries(all)) if (!!cur[k] !== v) changes[k] = v;
  const set = (p: string) => Object.keys(changes).filter((k) => k.startsWith(p) && changes[k]).length;
  return { all, changes, done: ids.filter((id) => !cur[id]).length, taken: set('a:'), failed: set('f:'), unknown: only(found, (e) => !known.has(e.id)) };
}

/** Пусто: применить только отложенные события */
export const NO_EVENTS = (mode: GameMode): LogResult => ({ mode, finished: [], started: [], failed: [], raids: [], sessions: 0, from: 0, to: 0 });

/** Что записать по «Применить» в окне импорта: ids — выполненные с предыдущими по цепочкам, all — полный набор отметок.
 *  Уже отмеченное не выбрасываем: на экране оно есть и когда не сохранилось, а повтор должен это заметить. */
export function importChanges(r: LogResult, tasks: Task[]) {
  const known = new Set(tasks.map((t) => t.id));
  const m = marksFromLogs(r, tasks);
  const ids = [...m.fromLog, ...m.inferred];
  return { ids, all: logChanges(only(r, (e) => known.has(e.id)), ids, (id) => known.has(id)) };
}

/** Чей прогресс ведём: аккаунт или это устройство; null — пока не ясно (вход проверяется) */
export const ownerOf = (auth: AuthState): string | null =>
  ownerLock(auth) ? null : auth.status === 'allowed' && auth.userId ? `u:${auth.userId}` : 'device';

/** Можно ли применять сейчас: прогресс загружен и точно известно, чей он (аккаунт или это устройство) */
export const canAutoApply = (p: { canEdit: boolean; auth: AuthState }) =>
  p.canEdit && !ownerLock(p.auth);

/** «По логам: +2 выполнено, 1 взят…» — пустые части не пишем */
export function autoToastText(p: Pick<AutoPlan, 'done' | 'taken' | 'failed'>, mode: GameMode, siteMode: GameMode) {
  const parts = [p.done && `+${p.done} выполнено`, p.taken && `${p.taken} взято`, p.failed && `${p.failed} провалено`].filter(Boolean);
  return `По логам${mode !== siteMode ? ` (${MODE_NAME[mode]})` : ''}: ${parts.join(', ')}`;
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
function isObj<T extends object>(x: unknown): x is T { return !!x && typeof x === 'object' && !Array.isArray(x); }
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
/** Чей прогресс вели при последнем чтении папки: сменился — перечитываем её целиком */
const readOwner = () => readKey(ls(), K.logwatch.owner, '', str);
const writeOwner = (v: string) => writeKey(ls(), K.logwatch.owner, v, '', str);

type Marks = Record<string, Partial<Record<GameMode, Mark>>>;
const readMarks = () => readKey<Marks>(ls(), K.logwatch.marks, {}, json(isObj<Marks>));
const writeMarks = (v: Marks) => writeKey<Marks>(ls(), K.logwatch.marks, v, {}, json(isObj<Marks>));
/** Старый lw:since — один на браузер. Отдаём его первому, чей прогресс определился; остальные начнут с окна «Применить» */
function adoptOldSince(who: string) {
  const old = readKey(ls(), K.logwatch.since, {}, json(isSince));
  if (!Object.keys(old).length || Object.keys(readMarks()).length) return;
  writeMarks({ [who]: Object.fromEntries(Object.entries(old).map(([m, t]) => [m, { t }])) });
  if (readMarks()[who]) writeKey(ls(), K.logwatch.since, {}, {}, json(isSince));
}
/** До какого события применили режим текущему владельцу; undefined — за режимом ещё не следили */
export const getMark = (mode: GameMode): Mark | undefined => (owner ? readMarks()[owner]?.[mode] : undefined);
export const getSince = (mode: GameMode) => getMark(mode)?.t ?? 0;
function setMark(who: string, mode: GameMode, m: Mark) {
  if (!handle) return; // слежение отключили, пока сохраняли: отметка вернула бы забытое
  const all = readMarks();
  writeMarks({ ...all, [who]: { ...all[who], [mode]: joinMarks(all[who]?.[mode], m) } });
}

// События квестов, которых нет в справочнике: квест нового патча появится там позже. Ивентовые сообщения не появятся
// никогда, поэтому храним ограниченно: последние LATER_MAX на режим и не старше LATER_DAYS.
type Later = Record<string, [EvType, number]>;
type LaterAll = Record<string, Partial<Record<GameMode, Later>>>;
const LATER_MAX = 200;
const LATER_DAYS = 90;
const readLater = () => readKey<LaterAll>(ls(), K.logwatch.unknown, {}, json(isObj<LaterAll>));
const writeLater = (v: LaterAll) => writeKey<LaterAll>(ls(), K.logwatch.unknown, v, {}, json(isObj<LaterAll>));
const laterModes = () => GAME_MODES.filter((m) => owner && Object.keys(readLater()[owner]?.[m] || {}).length);
/** Отложенные события режима — повторить, когда обновится справочник */
export function getLater(mode: GameMode): LogResult | null {
  const l = Object.entries((owner && readLater()[owner]?.[mode]) || {});
  if (!l.length) return null;
  const ids = (t: EvType) => l.filter(([, e]) => e[0] === t).map(([id]) => id);
  const times = l.map(([, e]) => e[1]);
  return {
    mode, finished: ids(12), started: ids(10), failed: ids(11), raids: [], sessions: 0,
    from: Math.min(...times), to: Math.max(...times), at: Object.fromEntries(l.map(([id, e]) => [id, e[1]])),
  };
}
/** Отложить события r, которых нет в справочнике (known); появившиеся в нём — уже применены, забываем */
export function keepUnknown(mode: GameMode, r: LogResult, known: (id: string) => boolean, who = owner) {
  if (!who) return;
  const all = readLater();
  const next: Later = {};
  const put = (id: string, e: [EvType, number]) => { if (!known(id) && !(next[id]?.[1] > e[1])) next[id] = e; };
  for (const [id, e] of Object.entries(all[who]?.[mode] || {})) put(id, e);
  for (const e of eventsOf(r)) put(e.id, [e.type, e.dt]);
  const from = Date.now() / 1000 - LATER_DAYS * 86_400;
  const keep = Object.entries(next).filter(([, e]) => e[1] >= from).sort((a, b) => b[1][1] - a[1][1]).slice(0, LATER_MAX);
  if (!keep.length && !all[who]?.[mode]) return;
  writeLater({ ...all, [who]: { ...all[who], [mode]: Object.fromEntries(keep) } });
  set({ later: laterModes() });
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
  /** Режимы, где есть отложенные события квестов не из справочника */
  later: GameMode[];
};

let state: WatchState = { status: 'init', folder: '', checkedAt: null, busy: false, error: null, review: null, empty: false, pending: {}, later: [] };
let handle: FsDir | null = null;
// owner — чей прогресс в state (окно и ожидающие события); ownerKnown — ясно ли это прямо сейчас
let owner: string | null = null;
let ownerKnown = false;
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

/** Чей прогресс ведём (App, по входу; см. ownerOf). null — пока не ясно: логи не читаем, показанное не трогаем.
 *  Сменился — ожидающее было не для него: перечитываем папку от его отметки. */
export function setWatchOwner(who: string | null) {
  ownerKnown = !!who;
  if (!who) return;
  if (who !== owner) {
    owner = who;
    adoptOldSince(who);
    gen++;
    baselining = false;
    set({ pending: {}, review: null, empty: false, busy: false, later: laterModes() });
  }
  checkNow();
}

/** Состояние слежения для компонентов */
export function useLogWatch() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

// ---------- обход папки ----------

const MAX_ENTRIES = 5000; // если выбрали не ту папку (диск целиком) — не обходим бесконечно
const TOO_MANY = 'В папке слишком много файлов: прочитаны только самые новые логи, старые пропущены. Если это не папка Logs игры — смените папку.';

/** Порядок обхода: log_<дата>_… от новых к старым, затем Logs, затем остальное — предел не должен съесть свежие логи */
const rank = (name: string) => (/^log_/i.test(name) ? 0 : /^logs$/i.test(name) ? 1 : 2);
const newestFirst = (a: FsDir, b: FsDir) => rank(a.name) - rank(b.name) || b.name.localeCompare(a.name, 'en', { numeric: true });

/** Логи в выбранной папке и на 1–2 уровня глубже: подойдёт и сама log_…, и Logs, и папка над Logs.
 *  cut — предел исчерпан и логи прочитаны не все (или не найдены) */
async function walk(root: FsDir, take: (name: string) => boolean = isLogFile) {
  const list: { path: string; file: File }[] = [];
  let seen = 0;
  let cut = false;
  const go = async (dir: FsDir, prefix: string, depth: number) => {
    const dirs: FsDir[] = [];
    for await (const e of dir.values()) {
      if (e.kind === 'directory') { if (depth < 2) dirs.push(e); continue; }
      if (++seen > MAX_ENTRIES) { if (rank(dir.name) < 2 || !list.length) cut = true; break; }
      if (take(e.name)) list.push({ path: prefix + e.name, file: await e.getFile() });
    }
    for (const d of dirs.sort(newestFirst)) {
      if (++seen > MAX_ENTRIES) { if (rank(d.name) < 2 || !list.length) cut = true; return; }
      await go(d, prefix + d.name + '/', depth + 1);
    }
  };
  await go(root, '', 0);
  return { list, cut };
}

/** Отпечаток файлов папки: изменился — папку с тех пор дочитали (мы или другая вкладка) */
const dirSig = (dir: string, seen: Seen) =>
  JSON.stringify(Object.entries(seen).filter(([p]) => dirOf(p) === dir).map(([p, x]) => [p, x.size, x.mtime]).sort());
const sigs = (dirs: string[], seen: Seen) => Object.fromEntries(dirs.map((d) => [d, dirSig(d, seen)]));

/** Файлы папки для поиска квестов без сообщений (logDumps.ts): вместе с output-логами. Только чтение и только по кнопке —
 *  состояние слежения не меняется. null — папки нет или браузер ждёт разрешения */
export async function folderFiles(): Promise<{ path: string; file: File }[] | null> {
  if (!handle || (await handle.queryPermission({ mode: 'read' })) !== 'granted') return null;
  return (await walk(handle, (n) => isLogFile(n) || isOutputLog(n))).list;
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
/** Результаты этой вкладки, которые ещё не применены: события на применение и окно режима без решения */
const unapplied = () => [...Object.values(state.pending), ...(state.review || []).filter((r) => readWaiting().includes(r.mode))];
/** r применён: его папки больше не помним, кроме нужных другому режиму и дочитанных с тех пор другой вкладкой */
function release(r: LogResult) {
  const seen = readSeen();
  const still = new Set(unapplied().flatMap((x) => Object.keys(x.dirs || {})));
  writeDirty(readDirty().filter((d) => !r.dirs?.[d] || still.has(d) || r.dirs[d] !== dirSig(d, seen)));
}
const DAY_MS = 86_400_000; // запас на расхождение часов: время события — серверное, время файла — этого ПК
/**
 * Чтение папки целиком. Режим, за которым ещё не следили, — в окно «Применить» и ждёт решения.
 * Режим, за которым уже следили (папку выбрали ещё раз), — события после since применяем сами, как при опросе.
 * since здесь не двигаем: иначе всё, что не успели применить до перезагрузки, пропало бы молча.
 * showAll — показать в окне и уже отслеживаемые режимы (папку выбрал игрок).
 */
async function baseline(showAll: boolean) {
  if (!handle || !ownerKnown) return; // владелец станет известен — setWatchOwner вызовет checkNow
  const my = ++gen;
  baselining = true;
  set({ busy: true, error: null, review: null, empty: false });
  try {
    const h = handle;
    const { list, cut, res } = await retryStale(async () => { const w = await walk(h); return { ...w, res: await parse(w.list) }; });
    if (my !== gen) return;
    const { next } = pickChanged(list.map((x) => ({ path: x.path, size: x.file.size, mtime: x.file.lastModified })), {});
    const waiting = res.filter((r) => !getMark(r.mode));
    const pending: WatchState['pending'] = {};
    for (const r of res) {
      const m = getMark(r.mode);
      if (!m || !hasNew(r, m)) continue;
      // Пока не применили — помним папки, где могут быть события позже отметки (см. checkNow)
      const from = m.t * 1000 - DAY_MS;
      pending[r.mode] = { ...r, dirs: sigs([...new Set(list.filter((x) => x.file.lastModified >= from).map((x) => dirOf(x.path)))], next) };
    }
    writeDirty([...new Set(Object.values(pending).flatMap((r) => Object.keys(r.dirs!)))]);
    writeWaiting(waiting.map((r) => r.mode));
    writeSeen(next);
    writeOwner(owner!);
    const review = showAll ? res : waiting;
    set({ busy: false, review: review.length ? review : null, empty: !res.length, checkedAt: Date.now(), error: cut ? TOO_MANY : null, pending });
  } catch (e) { if (my === gen) fail(e); } finally { if (my === gen) baselining = false; }
}

let running = false;
/** Опрос: перечитать изменившиеся папки и добавить новое к ожидающему применения */
export async function checkNow() {
  if (!handle || state.status !== 'watching' || !ownerKnown || running || baselining) return;
  // Состояния файлов нет (очистили хранилище) — не применяем всю историю молча, а показываем окно
  if (!Object.keys(readSeen()).length) { await baseline(true); return; }
  // Читали для другого владельца (или до обновления сайта): файлы ему знакомы, а этому — нет
  if (readOwner() !== owner) { await baseline(false); return; }
  // Вкладку закрыли, не ответив в окне первого чтения, — показываем его снова
  if (readWaiting().some((m) => !state.review?.some((r) => r.mode === m))) { await baseline(false); return; }
  running = true;
  const my = gen;
  try {
    const h = handle;
    const { dirs, next, res, cut } = await retryStale(async () => {
      const { list, cut } = await walk(h);
      const files = list.map((x) => ({ path: x.path, size: x.file.size, mtime: x.file.lastModified }));
      const seen = readSeen();
      // Неприменённые папки перечитываем, если их содержимого у этой вкладки ещё нет
      const held = unapplied();
      const extra = readDirty().filter((d) => !held.some((r) => r.dirs?.[d] && r.dirs[d] === dirSig(d, seen)));
      const { dirs, next } = pickChanged(files, seen, extra);
      const res = dirs.length ? await parse(list.filter((x) => dirs.includes(dirOf(x.path)))) : [];
      return { dirs, next, cut, res: res.map((r) => ({ ...r, dirs: sigs(dirs, next) })) };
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
      // Пока не применили — помним папки: если вкладку закроют раньше, перечитаем при следующем запуске
      if (res.length) writeDirty([...new Set([...readDirty(), ...dirs])]);
      writeSeen(next);
      set({ pending, review, checkedAt: Date.now(), error: cut ? TOO_MANY : null });
    } else {
      writeSeen(next);
      set({ checkedAt: Date.now(), error: cut ? TOO_MANY : null });
    }
  } catch (e) { if (my === gen) fail(e); } finally {
    running = false;
    if (my !== gen) checkNow(); // пока читали, сменился владелец — его чтение ждало нас
  }
}

/** События режима применены и сохранены (или применять было нечего): дальше их не предлагаем.
 *  who — чей прогресс получил отметки: пока сохраняли, вход мог смениться */
export function markApplied(mode: GameMode, r: LogResult, who = owner) {
  if (who) setMark(who, mode, markOf(r));
  if (who !== owner) return;
  // Пока сохраняли, опрос мог добавить новое — тогда в pending уже другой результат, его применим отдельно
  if (state.pending[mode] === r) { const pending = { ...state.pending }; delete pending[mode]; set({ pending }); }
  release(r);
}

/** Окно первого чтения: по итогу r решили (применили или «Отмена») — убрать его, дальше только новое */
export function closeReview(r: LogResult, who = owner) {
  if (who !== owner) { if (who) setMark(who, r.mode, markOf(r)); return; }
  const cur = state.review?.find((x) => x.mode === r.mode);
  const rest = (state.review || []).filter((x) => x.mode !== r.mode);
  const pending = { ...state.pending };
  const waiting = readWaiting();
  // Уже отслеживаемому режиму отметку не двигаем: его события применяются сами, и могли ещё не успеть
  const first = waiting.includes(r.mode);
  if (first && who) {
    setMark(who, r.mode, markOf(r));
    writeWaiting(waiting.filter((m) => m !== r.mode));
    // Пока применяли, опрос добавил новое — его в r не было, применим отдельно
    if (cur && hasNew(cur, getMark(r.mode)!)) pending[r.mode] = cur;
  }
  set({ review: rest.length ? rest : null, empty: false, pending });
  if (first) release(r);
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
  writeSeen({}); // файлы прежней папки: закроют вкладку посреди чтения — прочитаем новую с окном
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
  writeSeen({}); writeDirty([]); writeWaiting([]); writePaused(false); writeOwner(''); writeMarks({}); writeLater({});
  writeKey(ls(), K.logwatch.since, {}, {}, json(isSince));
  clearQuests();
  set({ status: 'off', folder: '', checkedAt: null, error: null, review: null, empty: false, pending: {}, later: [] });
  try { await dropHandle(); } catch { /* ignore */ }
}

// ---------- карта текущего рейда ----------
/** Последняя «Location: <id>» в куске лога */
export const lastLocation = (text: string) => [...text.matchAll(/Location:\s*([A-Za-z0-9_]+)/g)].pop()?.[1] || '';

/** Какую карту игра загрузила последней — по хвосту самого нового лога в подключённой папке. Нет папки или доступа — '' */
export async function raidLocation(): Promise<string> {
  const root = handle;
  if (!root) return '';
  try {
    if ((await root.queryPermission({ mode: 'read' })) !== 'granted') return '';
    let best: FsFile | null = null, bestDir = '';
    const go = async (d: FsDir, depth: number) => {
      const dirs: FsDir[] = [];
      for await (const e of d.values()) {
        if (e.kind === 'directory') { if (depth < 2 && /^(log_|logs$|build$)/i.test(e.name)) dirs.push(e); }
        else if (/application.*\.log$/i.test(e.name) && (!best || d.name + e.name > bestDir)) { best = e; bestDir = d.name + e.name; }
      }
      const logs = dirs.filter((x) => /^log_/i.test(x.name)).sort(newestFirst).slice(0, 1); // только последний запуск игры
      for (const x of [...logs, ...dirs.filter((y) => !/^log_/i.test(y.name))]) await go(x, depth + 1);
    };
    await go(root, 0);
    if (!best) return '';
    const f = await (best as FsFile).getFile();
    return lastLocation(await f.slice(Math.max(0, f.size - 1024 * 1024)).text());
  } catch { return ''; }
}
