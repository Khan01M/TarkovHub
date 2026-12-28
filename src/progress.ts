// Прогресс квестов: отдельно для PvP (regular) и PvE.
// Ключи: id квеста; «o:<id цели>» — выполненная цель квеста; «h:<id уровня>» — построенный уровень модуля убежища.
// Без входа — localStorage на устройстве (ключи done:regular и done:pve).
// После входа игрока из списка — таблица quest_progress в Supabase (строка = квест выполнен).
import { failText } from './failText';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GameMode } from './api';
import { getAuth, getClient, onAuth, useAuth } from './auth';
import type { AuthState } from './auth';
import { ownerLock } from './account';
import { exclusiveCleanup, uploadPlan, withSideMarks } from './questAvail';
import { saveKey } from './storage';

type Marks = Record<string, true>;

// ---------- локальное хранилище ----------
// Сезонный персонаж живёт один сезон, поэтому его отметки лежат под номером сезона: в новом сезоне
// поднимаем SEASON — и прогресс начинается с нуля, как в игре.
// В quest_progress разрешены только режимы regular и pve (check в setup.sql), поэтому сезонные отметки
// хранятся в regular с приставкой «s2:» — базу менять не нужно. Наружу приставка не выходит.
export const SEASON = 2;
const SEASON_PREFIX = `s${SEASON}:`;
const isSeasonKey = (id: string) => /^s\d+:/.test(id);
const dbMode = (mode: GameMode) => (mode === 'pve' ? 'pve' : 'regular');
/** Ключ отметки в базе */
export const toDbKey = (mode: GameMode, id: string) => (mode === 'pvp-season' ? SEASON_PREFIX + id : id);
/** Ключ из базы → отметка режима; null — отметка другого режима или прошлого сезона */
export function fromDbKey(mode: GameMode, key: string): string | null {
  if (mode === 'pvp-season') return key.startsWith(SEASON_PREFIX) ? key.slice(SEASON_PREFIX.length) : null;
  return isSeasonKey(key) ? null : key;
}
const localKey = (mode: GameMode) => (mode === 'pvp-season' ? `done:${mode}:${SEASON}` : `done:${mode}`);
export const LEGACY_KEY = 'done';

export function readLocal(mode: GameMode): Marks {
  try {
    const raw = JSON.parse(localStorage.getItem(localKey(mode)) || '{}');
    const out: Marks = {};
    for (const [k, v] of Object.entries(raw)) if (v === true) out[k] = true;
    return out;
  } catch { return {}; }
}

// Без аккаунта: изменения, которые хранилище не приняло (переполнено, запрещено). Живут, пока открыта вкладка,
// и дописываются при следующей правке или по «Повторить».
const LOCAL_FAIL = 'браузер не сохранил отметки на устройстве: хранилище переполнено или недоступно';
const localUnsaved: Record<GameMode, Record<string, boolean>> = { regular: {}, 'pvp-season': {}, pve: {} };
const localListeners = new Set<(mode: GameMode) => void>();
const isEmpty = (o: object) => !Object.keys(o).length;

/** Отметки устройства на сейчас: то, что лежит в хранилище (могла записать и другая вкладка), и не записанное нами */
function freshLocal(mode: GameMode): Marks {
  const m = readLocal(mode);
  for (const [id, v] of Object.entries(localUnsaved[mode])) if (v) m[id] = true; else delete m[id];
  return m;
}
/** Записать изменения поверх свежих отметок устройства. false — хранилище не приняло, изменения остались в памяти. */
function saveLocal(mode: GameMode, changes: [string, boolean][]): boolean {
  const all = { ...localUnsaved[mode], ...Object.fromEntries(changes) };
  localUnsaved[mode] = all;
  const ok = saveKey(localKey(mode), JSON.stringify(freshLocal(mode)));
  if (ok) localUnsaved[mode] = {};
  localListeners.forEach((l) => l(mode));
  return ok;
}

/** Отметки из старой версии (общие для PvP и PvE). Учитываются только true. */
export function readLegacy(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LEGACY_KEY) || '{}');
    return Object.entries(raw).filter(([, v]) => v === true).map(([k]) => k);
  } catch { return []; }
}
/** Убираем старый ключ, но оставляем резервную копию на всякий случай. */
export function archiveLegacy() {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (raw != null) localStorage.setItem('done:legacy-backup', raw);
    localStorage.removeItem(LEGACY_KEY);
  } catch { /* ignore */ }
}

/** Добавить отметки на устройство. Не записались — бросает ошибку. */
export function addLocal(mode: GameMode, ids: string[]) {
  if (!saveLocal(mode, ids.map((id) => [id, true]))) throw new Error(LOCAL_FAIL);
}

// ---------- сервер ----------
const table = 'quest_progress';
const CONFLICT = { onConflict: 'user_id,mode,quest_id', ignoreDuplicates: true };
// Пачки: вставка — массивом в теле запроса, удаление — фильтром in(...) в адресе, поэтому пачка меньше
const UPSERT_CHUNK = 500;
const DELETE_CHUNK = 100;

async function fetchRemote(mode: GameMode, userId: string): Promise<Marks> {
  const c = await getClient();
  const out: Marks = {};
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await c!.from(table).select('quest_id').eq('user_id', userId).eq('mode', dbMode(mode))
      .order('quest_id').range(from, from + page - 1);
    if (error) throw error;
    for (const r of data || []) { const id = fromDbKey(mode, (r as any).quest_id); if (id) out[id] = true; }
    if (!data || data.length < page) break;
  }
  return out;
}

// Коды Postgres, когда сервер не принимает само значение ключа: check, длина, формат, not null
const KEY_CODES = new Set(['23514', '22001', '22P02', '23502', '22023', '22003']);

/** Ошибка записи; permanent — сервер не принимает сами ключи (400/409/422 или коды из KEY_CODES),
 *  повтор не поможет. Всё прочее — временное, ключи остаются в очереди: сеть, 5xx, 401/403/404
 *  (истёк вход, исключили из списка, другая сессия), ошибки PostgREST (PGRST…) про запрос в целом. */
class WriteError extends Error {
  permanent: boolean;
  code: string;
  constructor(e: any, status: number, temporary = false) {
    super(e?.message || String(e));
    this.code = String(e?.code || '');
    this.permanent = !temporary && !this.code.startsWith('PGRST') && (KEY_CODES.has(this.code) || [400, 409, 422].includes(status));
  }
}

/** Записать пачкой: del — удалить, ins — добавить. Ошибка любого запроса бросается (WriteError).
 *  Удаление идёт раньше вставки: при смене уровня/ЛЛ у пишущей стороны не бывает окна {старое, новое}. */
async function writeRemote(mode: GameMode, userId: string, ins: string[], del: string[]) {
  const c = await getClient();
  if (!c) throw new WriteError(new Error('нет связи с аккаунтом'), 0);
  // Во вкладке сменился вход (другой игрок) — не пишем чужие отметки в его аккаунт
  const { data } = await c.auth.getSession();
  if (data.session?.user.id !== userId) throw new WriteError(new Error('вход в аккаунт сменился — отметки сохранятся после входа под своим аккаунтом'), 0);
  for (let i = 0; i < del.length; i += DELETE_CHUNK) {
    const { error, status } = await c.from(table).delete().eq('user_id', userId).eq('mode', dbMode(mode)).in('quest_id', del.slice(i, i + DELETE_CHUNK).map((id) => toDbKey(mode, id)));
    if (error) throw new WriteError(error, status);
  }
  for (let i = 0; i < ins.length; i += UPSERT_CHUNK) {
    const rows = ins.slice(i, i + UPSERT_CHUNK).map((id) => ({ user_id: userId, mode: dbMode(mode), quest_id: toDbKey(mode, id) }));
    const { error, status } = await c.from(table).upsert(rows, CONFLICT);
    if (error) throw new WriteError(error, status);
  }
}

/** Добавить отметки с устройства в аккаунт. Повторный вызов не создаёт дубликатов;
 *  уровень и лояльность не задваиваются — остаётся наибольшее значение. */
export async function uploadMarks(mode: GameMode, userId: string, ids: string[]) {
  if (!ids.length) return;
  const { add, remove } = uploadPlan(await fetchRemote(mode, userId), ids);
  await writeRemote(mode, userId, add, remove);
}

// ---------- очередь сохранений в аккаунт ----------
// Желаемое значение каждой несохранённой отметки лежит в localStorage — переживает F5 и потерю сети.
// Пишем пачками и по одной пачке за раз: следующая уходит только после ответа на предыдущую,
// поэтому записи одного ключа не обгоняют друг друга, а побеждает последнее значение.
// Несколько вкладок: каждая отметка лежит в localStorage отдельной записью «pending:режим:игрок:ключ» = 1 или 0.
// Общего списка нет намеренно: вкладка, переписавшая его по устаревшей копии, возвращала бы уже подтверждённые
// отметки или стирала чужие. Несохранённое из других вкладок показываем (foreign), но не отправляем.
// Там всегда последнее по времени значение ключа, поэтому перед отправкой сверяемся с ним (reconcile).
type Pending = Record<string, boolean>;
type Queue = {
  pending: Pending;                                   // ключ → желаемое значение, ещё не подтверждено сервером
  foreign: Pending;                                   // несохранённое другими вкладками (только показ)
  written: Map<string, { seq: number; v: boolean }>;  // что и когда подтверждено (для чтения, идущего параллельно)
  volatile: Set<string>;                              // ключи, которые не удалось записать в localStorage: есть только в памяти
  rejected: Set<string>;                              // ключи, которые сервер отклонил окончательно
  rejectError: string | null;
  sending: Set<string>;                               // ключи, запрос по которым сейчас в пути
  tried: Set<string>;                                 // ключи, хоть раз переданные на сервер без подтверждения:
                                                      // запрос мог дойти (ответ потерян, удаление прошло раньше вставки)
  seq: number; error: string | null; running: Promise<void> | null;
  listeners: Set<(foreign?: Pending, lost?: boolean) => void>;
};
const queues = new Map<string, Queue>();
const pendingKey = (mode: GameMode, userId: string) => `pending:${mode}${mode === 'pvp-season' ? SEASON : ''}:${userId}`;

/** Старый формат: все отметки одним JSON. Читаем и разбираем, новое в него не пишем */
function readOldPending(k: string): Pending {
  const out: Pending = {};
  try {
    for (const [id, v] of Object.entries(JSON.parse(localStorage.getItem(k) || '{}'))) if (typeof v === 'boolean') out[id] = v;
  } catch { /* ignore */ }
  return out;
}
function readPending(k: string): Pending {
  const out = readOldPending(k);
  const pre = k + ':';
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) { const x = localStorage.key(i); if (x?.startsWith(pre)) keys.push(x); }
    for (const x of keys) {
      const raw = localStorage.getItem(x);
      if (raw === '1' || raw === '0') out[x.slice(pre.length)] = raw === '1';
    }
  } catch { /* ignore */ }
  return out;
}
/** Убрать из старого списка ключи (со значением v; undefined — с любым) */
function dropOld(k: string, items: [string, boolean | undefined][]) {
  const old = readOldPending(k);
  const gone = items.filter(([id, v]) => id in old && (v === undefined || old[id] === v));
  if (!gone.length) return;
  for (const [id] of gone) delete old[id];
  if (isEmpty(old)) localStorage.removeItem(k); else saveKey(k, JSON.stringify(old));
}
/** Убрать из localStorage значения, которые больше не ждут отправки; другое значение (записала другая вкладка) остаётся */
function dropPending(k: string, items: [string, boolean][]) {
  try {
    for (const [id, v] of items) if (localStorage.getItem(`${k}:${id}`) === (v ? '1' : '0')) localStorage.removeItem(`${k}:${id}`);
    dropOld(k, items);
  } catch { /* хранилище недоступно */ }
}
/** Положить свои значения в localStorage. Не записалось — ключ живёт только в памяти (volatile), а прежнее его
 *  значение убираем: иначе после F5 оно ушло бы на сервер вместо нового. */
function persist(q: Queue, k: string, set: [string, boolean][]) {
  for (const [id, v] of set) {
    if (saveKey(`${k}:${id}`, v ? '1' : '0')) { q.volatile.delete(id); continue; }
    q.volatile.add(id);
    try { localStorage.removeItem(`${k}:${id}`); } catch { /* хранилище недоступно */ }
  }
  try { dropOld(k, set.map(([id]) => [id, undefined])); } catch { /* хранилище недоступно */ }
}

function queueOf(mode: GameMode, userId: string): Queue {
  const k = pendingKey(mode, userId);
  let q = queues.get(k);
  if (!q) {
    const pending = readPending(k);
    q = { pending, foreign: {}, written: new Map(), volatile: new Set(), rejected: new Set(), rejectError: null, sending: new Set(),
      // Несохранённое из прошлой загрузки страницы могло уже уйти на сервер — считаем отправленным
      tried: new Set(Object.keys(pending)), seq: 0, error: null, running: null, listeners: new Set() };
    queues.set(k, q);
  }
  return q;
}
const notify = (q: Queue, foreign?: Pending, lost?: boolean) => q.listeners.forEach((l) => l(foreign, lost));

/** Сверить свой несохранённый список с localStorage: значение сменила другая вкладка — берём новое; ключ исчез
 *  (она его сохранила) — не досылаем устаревшее. lost — такие ключи были: что на сервере, знает только он. */
function reconcile(q: Queue, k: string): { changed: boolean; lost: boolean } {
  const ls = readPending(k);
  const n = { ...q.pending };
  let changed = false, lost = false;
  for (const id of Object.keys(n)) {
    // Свой volatile-ключ в хранилище не лежит; если он там есть — его позже записала другая вкладка
    if (q.volatile.has(id)) { if (!(id in ls)) continue; q.volatile.delete(id); }
    if (ls[id] === n[id]) continue;
    changed = true;
    if (id in ls) { n[id] = ls[id]; q.tried.add(id); } // та вкладка могла уже отправить
    else { delete n[id]; q.tried.delete(id); lost = true; }
  }
  if (changed) { q.pending = n; if (isEmpty(n)) q.error = null; }
  const f: Pending = {};
  for (const [id, v] of Object.entries(ls)) if (!(id in n)) f[id] = v;
  q.foreign = f;
  return { changed, lost };
}

/** Другая вкладка поменяла свой несохранённый список: сверяемся и показываем то, чего нет у нас */
function syncForeign(mode: GameMode, userId: string) {
  const q = queueOf(mode, userId);
  const { lost } = reconcile(q, pendingKey(mode, userId));
  notify(q, q.foreign, lost);
}

// Каждая отметка — отдельное событие storage, а импорт пишет их сотнями: первое применяем сразу, остальные разом
const SYNC_MS = 50;
const syncing = new Map<string, boolean>(); // ключ очереди → за время паузы пришло что-то ещё
/** Обработчик события storage: касается ли оно несохранённого этого игрока, и если да — сверяемся */
function onPendingEvent(key: string | null, mode: GameMode, userId: string) {
  const k = pendingKey(mode, userId);
  if (key !== null && key !== k && !key.startsWith(k + ':')) return;
  if (syncing.has(k)) { syncing.set(k, true); return; }
  const run = () => {
    syncing.set(k, false);
    setTimeout(() => { const again = syncing.get(k); syncing.delete(k); if (again) run(); }, SYNC_MS);
    syncForeign(mode, userId);
  };
  run();
}

/** Отправить всё несохранённое. Промис завершается, когда очередь пуста, или с ошибкой (временной). */
function flush(mode: GameMode, userId: string): Promise<void> {
  const q = queueOf(mode, userId);
  const k = pendingKey(mode, userId);
  // Уже отправляем: новые отметки подхватит текущий цикл
  if (q.running) return q.running;
  if (!Object.keys(q.pending).length) return Promise.resolve();

  // Подтверждённые убираем, если за время запроса их не поменяли ещё раз
  const confirm = (part: [string, boolean][]) => {
    const n = { ...q.pending };
    q.seq++;
    for (const [id, v] of part) {
      if (n[id] === v) { delete n[id]; q.volatile.delete(id); }
      q.written.set(id, { seq: q.seq, v });
      q.tried.delete(id); // на сервере теперь точно v
    }
    q.pending = n; q.error = null;
    dropPending(k, part);
    notify(q);
  };
  // Пачку, которую сервер отклонил, делим пополам до одиночных ключей; одиночный — убираем из очереди.
  // Предохранитель: два разных ключа подряд отклонены одной и той же ошибкой — значит, дело не в ключах
  // (права, схема): первый возвращаем в очередь, остальное не трогаем, ошибка считается временной.
  let last: { id: string; v: boolean; sig: string } | null = null;
  const send = async (part: [string, boolean][]): Promise<void> => {
    try {
      for (const [id] of part) { q.sending.add(id); q.tried.add(id); }
      try {
        await writeRemote(mode, userId, part.filter(([, v]) => v).map(([id]) => id), part.filter(([, v]) => !v).map(([id]) => id));
      } finally {
        for (const [id] of part) q.sending.delete(id);
      }
      confirm(part);
      last = null;
    } catch (e: any) {
      if (!(e instanceof WriteError) || !e.permanent) throw e;
      if (part.length > 1) {
        const h = Math.ceil(part.length / 2);
        await send(part.slice(0, h));
        await send(part.slice(h));
        return;
      }
      const [id, v] = part[0];
      const sig = e.code + '|' + e.message;
      if (last && last.sig === sig && last.id !== id) {
        const prev = last;
        if (!(prev.id in q.pending)) { q.pending = { ...q.pending, [prev.id]: prev.v }; persist(q, k, [[prev.id, prev.v]]); }
        q.tried.add(prev.id); // ключ уже уходил на сервер: откат должен идти записью, а не снятием с очереди
        q.rejected.delete(prev.id);
        if (!q.rejected.size) q.rejectError = null;
        console.warn('quest_progress: одинаковая ошибка у разных отметок — похоже на сбой сервера или прав', e.message);
        throw new WriteError(e, 0, true);
      }
      last = { id, v, sig };
      console.warn('quest_progress: сервер отклонил отметку', id, v, e.message);
      // Значение за время запроса уже поменяли (правка, откат) — отклонено устаревшее: новое ждёт в очереди,
      // в «отклонённые» ключ не записываем
      if (q.pending[id] === v) {
        const n = { ...q.pending };
        delete n[id];
        q.pending = n; q.volatile.delete(id);
        q.rejected.add(id); q.rejectError = e.message;
      }
      q.error = null;
      q.tried.delete(id); // одиночный ключ отклонён — сервер его не применил
      dropPending(k, part);
      notify(q);
    }
  };

  q.running = (async () => {
    try {
      for (;;) {
        // Событие storage могло ещё не прийти, а другая вкладка — уже поменять или сохранить эти ключи
        const { changed, lost } = reconcile(q, k);
        if (changed) notify(q, q.foreign, lost);
        const part = Object.entries(q.pending).slice(0, UPSERT_CHUNK);
        if (!part.length) break;
        await send(part);
      }
    } catch (e: any) {
      q.error = failText(e);
      notify(q);
      throw e;
    } finally {
      q.running = null;
    }
  })();
  q.running.catch(() => { /* ошибку показывает saveError */ });
  return q.running;
}

function enqueue(mode: GameMode, userId: string, changes: [string, boolean][]): Promise<void> {
  const q = queueOf(mode, userId);
  q.pending = { ...q.pending };
  for (const [id, v] of changes) { q.pending[id] = v; delete q.foreign[id]; q.rejected.delete(id); }
  persist(q, pendingKey(mode, userId), changes);
  notify(q);
  return flush(mode, userId);
}

/** Отмена ещё не отправленных значений: ключ просто убираем из очереди, если в нём лежит именно v
 *  и на сервер его ни разу не передавали (ни сейчас, ни в неудачной попытке — запрос мог дойти).
 *  Возвращает убранные ключи — их записывать не нужно. */
function dropUnsent(mode: GameMode, userId: string, items: [string, boolean][]): Set<string> {
  const q = queueOf(mode, userId);
  const drop = items.filter(([id, v]) => q.pending[id] === v && !q.sending.has(id) && !q.tried.has(id));
  if (!drop.length) return new Set();
  const n = { ...q.pending };
  for (const [id] of drop) { delete n[id]; q.volatile.delete(id); }
  q.pending = n;
  if (!Object.keys(n).length) q.error = null;
  dropPending(pendingKey(mode, userId), drop);
  notify(q);
  return new Set(drop.map(([id]) => id));
}

/** Лёгкая подписка на очередь сохранений (для значка в шапке): без чтения прогресса с сервера.
 *  unsaved — сколько отметок ещё не ушло в аккаунт, error — последняя ошибка записи, retry — отправить снова.
 *  Без userId — то же про отметки на устройстве, которые не приняло хранилище. */
export function useSaveState(mode: GameMode, userId?: string | null) {
  const [, rerender] = useState(0);
  useEffect(() => {
    if (!userId) {
      const l = () => rerender((x) => x + 1);
      localListeners.add(l);
      return () => { localListeners.delete(l); };
    }
    const q = queueOf(mode, userId);
    const f = () => rerender((x) => x + 1);
    q.listeners.add(f);
    // Сверяемся с другими вкладками: то, что они уже сохранили, у нас несохранённым не считается
    syncForeign(mode, userId);
    f(); // очередь могла измениться между отрисовкой и подпиской
    const storage = (e: StorageEvent) => onPendingEvent(e.key, mode, userId);
    window.addEventListener('storage', storage);
    return () => { q.listeners.delete(f); window.removeEventListener('storage', storage); };
  }, [mode, userId]);
  const retry = useCallback(() => {
    if (!userId) { saveLocal(mode, []); return; }
    syncForeign(mode, userId);
    flush(mode, userId).catch(noop);
  }, [mode, userId]);
  const q = userId ? queueOf(mode, userId) : null;
  if (!q) { const n = Object.keys(localUnsaved[mode]).length; return { unsaved: n, error: n ? LOCAL_FAIL : null, volatile: n, retry }; }
  const ids = Object.keys(q.pending);
  // volatile — сколько из них не легло и в localStorage: такие пропадут вместе с вкладкой
  return { unsaved: ids.length, error: q.error, volatile: ids.filter((id) => q.volatile.has(id)).length, retry };
}

/** Наложить на отметки то, что ещё не сохранено (своё и других вкладок), и то, что подтверждено после sinceSeq */
function overlay(m: Marks, q: Queue, sinceSeq: number) {
  const apply = (id: string, v: boolean) => { if (v) m[id] = true; else delete m[id]; };
  q.written.forEach((w, id) => { if (w.seq > sinceSeq) apply(id, w.v); });
  for (const [id, v] of Object.entries(q.foreign)) apply(id, v);
  for (const [id, v] of Object.entries(q.pending)) apply(id, v);
}

const noop = () => { /* ошибку показывает saveError */ };
/** Отклонённый промис, который не считается «необработанным», если вызывающий его не ждёт */
const quietReject = (msg: string) => { const p: Promise<number> = Promise.reject(new Error(msg)); p.catch(noop); return p; };

// ---------- хук для страницы квестов ----------
export type ProgressSource = 'local' | 'account';
type Changes = Record<string, boolean>;
/** Фактически изменённые ключи с прежними значениями: [ключ, было] */
export type MarkDiff = [string, boolean][];

/** Применить изменения к отметкам. real — что реально поменялось (ключ, новое значение), prev — как было. */
export function diffMarks(cur: Record<string, true>, all: Changes) {
  const next = { ...cur };
  const real: [string, boolean][] = [];
  const prev: MarkDiff = [];
  for (const [id, v] of Object.entries(all)) {
    if (!!next[id] === v) continue;
    if (v) next[id] = true; else delete next[id];
    real.push([id, v]);
    prev.push([id, !v]);
  }
  return { next, real, prev };
}

/** Изменения для отката: прежние значения тех ключей, что с тех пор не меняли ещё раз */
export function undoChanges(cur: Record<string, true>, prev: MarkDiff): Changes {
  const out: Changes = {};
  for (const [id, was] of prev) if (!!cur[id] !== was) out[id] = was;
  return out;
}

/** Откат: ok — сделан; busy — отметки сейчас нельзя менять (грузятся), можно попробовать позже;
 *  gone — уже откатили или сменился вход */
export type UndoResult = 'ok' | 'busy' | 'gone';
/** Результат правки с возможностью отката: undo — null, если ничего не поменялось или правка запрещена */
export type MarkEdit = { saved: Promise<number>; undo: (() => UndoResult) | null };

/** Записать изменения отметок как есть (без побочных): account — в очередь аккаунта, иначе на устройство.
 *  Для отката undoOf — ключи, которые лежали в очереди ещё до исходной правки: их пишем заново; остальные,
 *  если их ни разу не передавали на сервер, просто снимаем с очереди (не пишем туда-обратно).
 *  queued в ответе — такие ключи для будущего отката этой правки. next — новые отметки.
 *  saved: 0 — всё сохранено (сервером или на устройстве); N > 0 — столько отметок сервер отклонил насовсем;
 *  отклонён — не сохранено: сеть, временный отказ сервера (отметки ждут в очереди) или хранилище устройства. */
export function commitMarks(mode: GameMode, account: string | null, cur: Record<string, true>, all: Changes, undoOf?: Set<string>) {
  const queued = new Set<string>();
  const { next, real, prev } = diffMarks(cur, all);
  const ids = Object.keys(all);
  if (!account) {
    // Менять нечего, но прошлая запись этих же отметок не удалась — «сохранено» ответить нельзя, пишем ещё раз
    if (!real.length && !ids.some((id) => id in localUnsaved[mode])) return { saved: Promise.resolve(0), next, prev, queued };
    // Пишем только свои изменения поверх свежих отметок: копия этой вкладки могла отстать от другой
    const saved = saveLocal(mode, real) ? Promise.resolve(0) : quietReject(LOCAL_FAIL);
    return { saved, next: freshLocal(mode), prev, queued };
  }
  const q = queueOf(mode, account);
  // То же для аккаунта: отметки уже на экране, но ещё не на сервере — досылаем и ждём; отклонённые насовсем считаем
  const changed = new Set(real.map(([id]) => id));
  const waiting = ids.filter((id) => !changed.has(id) && (id in q.pending || id in q.foreign));
  if (!real.length) {
    const saved = (waiting.length ? enqueue(mode, account, waiting.map((id) => [id, all[id]])) : Promise.resolve())
      .then(() => ids.filter((id) => q.rejected.has(id)).length);
    saved.catch(noop);
    return { saved, next, prev, queued };
  }
  for (const [id] of real) if (id in q.pending || id in q.foreign) queued.add(id);
  const dropped = undoOf ? dropUnsent(mode, account, real.filter(([id]) => !undoOf.has(id)).map(([id, v]) => [id, !v])) : new Set<string>();
  // Вместе с новыми — те, что уже на экране, но ещё не сохранены: иначе «сохранено» было бы неправдой
  const send = [...real.filter(([id]) => !dropped.has(id)), ...waiting.map((id): [string, boolean] => [id, all[id]])];
  const sent = ids.filter((id) => !dropped.has(id));
  const saved = (send.length ? enqueue(mode, account, send) : Promise.resolve()).then(() => sent.filter((id) => q.rejected.has(id)).length);
  saved.catch(noop); // вызывающий может не ждать — ошибку покажет saveError
  return { saved, next, prev, queued };
}

/** Для тестов: состояние очереди аккаунта (копии) */
export function queueSnapshot(mode: GameMode, userId: string) {
  const q = queueOf(mode, userId);
  return { pending: { ...q.pending }, error: q.error, running: q.running, tried: new Set(q.tried), rejected: new Set(q.rejected), rejectError: q.rejectError };
}

// Экземпляры useProgress одного режима и входа видят правки друг друга (страница и фоновое
// применение логов в App): иначе отстающий экземпляр без входа перезаписал бы чужие отметки целиком.
type Peer = { mode: GameMode; account: string | null; sync: (prev: MarkDiff) => void };
const peers = new Set<Peer>();

// Вернулись на вкладку — перечитываем аккаунт (отметки могли поменять на другом устройстве), но не чаще
const REREAD_MS = 60_000;

export function useProgress(mode: GameMode) {
  const auth = useAuth();
  const account = auth.status === 'allowed' && auth.userId ? auth.userId : null;
  const source: ProgressSource = account ? 'account' : 'local';

  const [done, setDone] = useState<Marks>(() => readLocal(mode));
  const [reading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Чей прогресс прочитан и на экране. Вход подтвердился — до первого чтения (в том числе в кадре до эффекта)
  // на экране ещё отметки устройства, менять их как отметки аккаунта нельзя.
  const owner = `${mode}|${account || ''}`;
  const [readFor, setReadFor] = useState<string | null>(null);
  const loading = reading || (!!account && readFor !== owner && !loadError);
  const gen = useRef(0);
  const doneRef = useRef(done);
  doneRef.current = done;
  const loadErrorRef = useRef(loadError);
  loadErrorRef.current = loadError;

  const apply = (n: Marks) => { doneRef.current = n; setDone(n); };
  const busy = useRef(false);  // идёт обычная загрузка (reload)
  const readAt = useRef(0);    // когда последний раз читали аккаунт

  /** Прочитанное с сервера → на экран: поверх — несохранённое и сохранённое за время чтения */
  const accept = (m: Marks, q: Queue, since: number, account: string) => {
    overlay(m, q, since);
    // Задвоенные уровень/лояльность (после переноса или старой гонки записей) чистим
    const fix = Object.entries(exclusiveCleanup(m));
    for (const [id] of fix) delete m[id];
    apply(m);
    if (fix.length) enqueue(mode, account, fix).catch(noop);
  };

  const reload = useCallback(async () => {
    const my = ++gen.current;
    setLoadError(null);
    if (!account) { busy.current = false; apply(freshLocal(mode)); setReadFor(owner); setLoading(false); return; }
    busy.current = true; readAt.current = Date.now();
    setLoading(true);
    const q = queueOf(mode, account);
    // Сначала сверяемся с несохранённым других вкладок, потом досылаем своё — независимо от того, удастся ли чтение
    syncForeign(mode, account);
    flush(mode, account).catch(noop);
    const since = q.seq;
    try {
      const m = await fetchRemote(mode, account);
      if (my !== gen.current) return;
      accept(m, q, since, account);
      setReadFor(owner);
    } catch (e: any) {
      if (my !== gen.current) return;
      // Прогресс из аккаунта не прочитан: правка заблокирована, показываем хотя бы несохранённое поверх того, что есть
      const m = { ...doneRef.current };
      overlay(m, q, -1);
      apply(m);
      setLoadError(failText(e));
    } finally {
      if (my === gen.current) { busy.current = false; setLoading(false); }
    }
  }, [mode, account]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { reload(); }, [reload]);

  /** Перечитать аккаунт незаметно: без «Загружаю…» и блокировки; не вышло — остаётся то, что на экране */
  const reread = useCallback(async () => {
    if (!account || busy.current) return;
    const my = ++gen.current;
    readAt.current = Date.now();
    const q = queueOf(mode, account);
    const since = q.seq;
    try {
      const m = await fetchRemote(mode, account);
      if (my === gen.current) accept(m, q, since, account);
    } catch (e: any) { console.warn('quest_progress: не перечитан', e?.message || e); }
  }, [mode, account]); // eslint-disable-line react-hooks/exhaustive-deps

  // Состояние очереди (несохранённые отметки и ошибки) — общее для всех страниц
  const [, rerender] = useState(0);
  useEffect(() => {
    if (!account) {
      // Отметки на устройстве поменяли: другая вкладка, перенос старых отметок, соседний экземпляр
      const l = (m: GameMode) => { if (m === mode) apply(freshLocal(mode)); };
      const storage = (e: StorageEvent) => { if (e.key === localKey(mode) || e.key === null) apply(freshLocal(mode)); };
      localListeners.add(l);
      window.addEventListener('storage', storage);
      return () => { localListeners.delete(l); window.removeEventListener('storage', storage); };
    }
    const q = queueOf(mode, account);
    const f = (foreign?: Pending, lost?: boolean) => {
      if (foreign) { const m = { ...doneRef.current }; overlay(m, q, Infinity); apply(m); }
      rerender((x) => x + 1);
      // Наш ключ сохранила другая вкладка: какое значение на сервере, узнаём у него
      if (lost) { if (busy.current) reload(); else reread(); }
    };
    q.listeners.add(f);
    // Сеть вернулась — досылаем; если прогресс не прочитался — читаем заново
    const online = () => { if (loadErrorRef.current) reload(); else flush(mode, account).catch(noop); };
    const storage = (e: StorageEvent) => onPendingEvent(e.key, mode, account);
    // Вернулись на вкладку: досылаем своё и смотрим, что изменилось на других устройствах
    const back = () => {
      if (document.visibilityState !== 'visible' || busy.current || Date.now() - readAt.current < REREAD_MS) return;
      if (loadErrorRef.current) { reload(); return; }
      syncForeign(mode, account);
      flush(mode, account).catch(noop);
      if (Date.now() - readAt.current >= REREAD_MS) reread(); // syncForeign мог уже начать чтение
    };
    window.addEventListener('online', online);
    window.addEventListener('storage', storage);
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      q.listeners.delete(f);
      window.removeEventListener('online', online); window.removeEventListener('storage', storage);
      window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back);
    };
  }, [mode, account, reload, reread]);

  // Править можно, когда известно, чьи это отметки, и они загружены (в аккаунте — прочитаны с сервера)
  const locked = ownerLock(auth) || (loading || (account && loadError) ? 'Прогресс из аккаунта не загружен — отметки пока нельзя менять' : null);
  const canEdit = !locked;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  const accountRef = useRef(account);
  accountRef.current = account;

  const self = useRef<Peer | null>(null);
  useEffect(() => {
    const p: Peer = {
      mode, account,
      sync: (prev) => {
        const m = { ...doneRef.current };
        for (const [id, was] of prev) { if (was) delete m[id]; else m[id] = true; }
        apply(m);
      },
    };
    self.current = p;
    peers.add(p);
    return () => { peers.delete(p); if (self.current === p) self.current = null; };
  }, [mode, account]);

  /** Записать изменения как есть (без побочных отметок); см. commitMarks */
  const commit = useCallback((all: Changes, undoOf?: Set<string>) => {
    if (lockedRef.current) return { saved: quietReject(lockedRef.current), prev: [] as MarkDiff, queued: new Set<string>() };
    const r = commitMarks(mode, account, doneRef.current, all, undoOf);
    if (r.prev.length) {
      apply(r.next);
      for (const p of peers) if (p !== self.current && p.mode === mode && p.account === account) p.sync(r.prev);
    }
    return r;
  }, [mode, account]);

  /** Отметки, от которых считаем изменение: без аккаунта — свежие с устройства (другая вкладка могла их поменять) */
  const current = useCallback(() => {
    if (!account && !lockedRef.current) apply(freshLocal(mode));
    return doneRef.current;
  }, [mode, account]);

  /** Как setMarks, но с откатом: undo возвращает прежние значения именно тех ключей, что поменялись
   *  (вместе с побочными «a:»/«f:»), если их с тех пор не меняли ещё раз. */
  const setMarksUndoable = useCallback((changes: Changes | ((cur: Record<string, true>) => Changes)): MarkEdit => {
    const cur = current();
    const all = withSideMarks(typeof changes === 'function' ? changes(cur) : changes);
    const { saved, prev, queued } = commit(all);
    if (!prev.length) return { saved, undo: null };
    const who = account;
    let used = false;
    const undo = (): UndoResult => {
      // Сменился вход — откат относится к чужому аккаунту
      if (used || accountRef.current !== who) return 'gone';
      if (lockedRef.current) return 'busy';
      used = true;
      commit(undoChanges(current(), prev), queued).saved.catch(noop);
      return 'ok';
    };
    return { saved, undo };
  }, [commit, current, account]);

  /** Задать сразу несколько отметок (например, уровни модуля убежища). changes можно посчитать
   *  от текущих отметок функцией. Промис завершается, когда всё сохранено (в аккаунте — подтверждено сервером);
   *  результат — сколько из этих отметок сервер не принял окончательно. Не сохранено или правка сейчас
   *  запрещена — промис отклонён с причиной. */
  const setMarks = useCallback((changes: Changes | ((cur: Record<string, true>) => Changes)): Promise<number> =>
    setMarksUndoable(changes).saved, [setMarksUndoable]);

  const toggle = useCallback((id: string) => {
    const v = !doneRef.current[id]; // то, что видел игрок: свежие отметки могут отличаться
    setMarks({ [id]: v }).catch(noop);
  }, [setMarks]);

  const retry = useCallback(() => {
    if (account) flush(mode, account).catch(noop); else saveLocal(mode, []);
  }, [mode, account]);

  const q = account ? queueOf(mode, account) : null;
  // «Не сохранено» показываем, только если запись не удалась (пока запрос идёт, это не ошибка)
  const unsaved: Changes = q ? (q.error ? q.pending : {}) : localUnsaved[mode];
  const saveError = q ? q.error : isEmpty(localUnsaved[mode]) ? null : LOCAL_FAIL;
  // Отметки, которые сервер не принял окончательно (убраны из очереди)
  const rejected = q ? q.rejected.size : 0;
  const rejectError = q?.rejectError || null;

  return { done, toggle, setMarks, setMarksUndoable, source, loading, loadError, canEdit, unsaved, saveError, rejected, rejectError, retry, reload, auth };
}

/** Числовое поле, которое сохраняет не на каждый символ, а по уходу с поля, Enter или через delay мс
 *  после последнего ввода. commit получает введённый текст. */
export function useLazyNumber(value: number, commit: (s: string) => void, delay = 600, disabled = false) {
  const [draft, setDraft] = useState<string | null>(null); // null — не редактируют, показываем value
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const pending = useRef<string | null>(null);
  const focused = useRef(false);
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const fire = (force = false) => {
    clearTimeout(timer.current);
    // Поле заблокировано (прогресс грузится) — набранное держим и сохраним после разблокировки
    if (disabledRef.current && !force) return;
    if (pending.current != null) { const s = pending.current; pending.current = null; commitRef.current(s); }
    // Поле уже не в фокусе — показываем сохранённое значение
    if (!focused.current) setDraft(null);
  };
  // Ушли со страницы, не дождавшись задержки, — всё равно пробуем сохранить
  useEffect(() => () => fire(true), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Поле стало недоступно (blur в этом случае может не прийти) — снимаем фокус, черновик не теряем;
  // снова доступно — сохраняем то, что набрали
  useEffect(() => {
    if (disabled) { focused.current = false; clearTimeout(timer.current); } else if (pending.current != null) fire();
  }, [disabled]); // eslint-disable-line react-hooks/exhaustive-deps
  // Значение поменялось извне, а поле не редактируют — показываем новое
  useEffect(() => { if (!focused.current && pending.current == null) setDraft(null); }, [value]);
  return {
    value: draft ?? (value ? String(value) : ''),
    onFocus: () => { focused.current = true; },
    onChange: (e: { target: { value: string } }) => {
      const s = e.target.value;
      setDraft(s); pending.current = s;
      clearTimeout(timer.current);
      timer.current = setTimeout(fire, delay);
    },
    onBlur: () => { focused.current = false; fire(); },
    onKeyDown: (e: { key: string }) => { if (e.key === 'Enter') fire(); },
  };
}

// ---------- команда: прогресс друг друга (только просмотр) ----------
export type Teammate = { userId: string; name: string; avatar?: string; done: Set<string>; me: boolean };

/** Сохраняет имя и аватар из Discord, чтобы товарищи видели, чей прогресс. */
export async function saveProfile(userId: string, name: string, avatar?: string) {
  const c = await getClient();
  const safeAvatar = avatar && avatar.startsWith('https://cdn.discordapp.com/') ? avatar : null;
  const { error } = await c!.from('players').upsert(
    { user_id: userId, name: (name || 'Игрок').slice(0, 64), avatar: safeAvatar, updated_at: new Date().toISOString() },
    { onConflict: 'user_id' },
  );
  if (error) throw error;
}

async function fetchTeam(mode: GameMode, myId: string): Promise<Teammate[]> {
  const c = await getClient();
  const { data: players, error: e1 } = await c!.from('players').select('user_id,name,avatar');
  if (e1) throw e1;
  const done: Record<string, Set<string>> = {};
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await c!.from(table).select('user_id,quest_id').eq('mode', dbMode(mode))
      .order('user_id').order('quest_id').range(from, from + page - 1);
    if (error) throw error;
    for (const r of (data || []) as any[]) { const id = fromDbKey(mode, r.quest_id); if (id) (done[r.user_id] ||= new Set()).add(id); }
    if (!data || data.length < page) break;
  }
  const list: Teammate[] = (players || []).map((p: any) => ({
    userId: p.user_id, name: p.name, avatar: p.avatar || undefined, done: done[p.user_id] || new Set(), me: p.user_id === myId,
  }));
  // Сначала я, потом остальные по имени
  return list.sort((a, b) => (a.me ? -1 : b.me ? 1 : a.name.localeCompare(b.name, 'ru')));
}

/** Кэш промисов по ключу: одновременные запросы получают один и тот же промис, готовый ответ живёт ttl мс,
 *  force — запросить заново (если запрос уже идёт — ждём его, он и так свежий). Ошибка не кэшируется. */
export function createCache<T>(ttl: number, now: () => number = Date.now) {
  type Entry = { p: Promise<T>; at: number; data?: T; settled: boolean };
  const m = new Map<string, Entry>();
  const fresh = (e?: Entry) => !!e && e.settled && now() - e.at < ttl;
  return {
    get(key: string, load: () => Promise<T>, force = false): Promise<T> {
      const e = m.get(key);
      if (e && (!e.settled || (!force && fresh(e)))) return e.p;
      const entry: Entry = { p: null as unknown as Promise<T>, at: now(), data: e?.data, settled: false };
      entry.p = load().then((data) => {
        entry.data = data; entry.at = now(); entry.settled = true;
        return data;
      }, (err) => {
        if (m.get(key) === entry) { if (e) m.set(key, e); else m.delete(key); }
        throw err;
      });
      m.set(key, entry);
      return entry.p;
    },
    /** Последний полученный ответ (даже устаревший) — показать сразу, пока идёт обновление */
    peek: (key: string): T | undefined => m.get(key)?.data,
    /** Есть свежий ответ — запроса не будет */
    fresh: (key: string) => fresh(m.get(key)),
    clear: () => m.clear(),
  };
}

// Прогресс команды читается целиком (все строки режима), поэтому один запрос на всех и не чаще раза в 45 с
const TEAM_TTL = 45_000;
const teamCache = createCache<Teammate[]>(TEAM_TTL);
// Профиль (ник и аватар) пишем раз за сессию — и заново, только если он поменялся
const profileCache = createCache<void>(Infinity);
const EMPTY: Teammate[] = [];

// Чей это кэш: id допущенного игрока, иначе null. Сменился вход, вышли (кнопкой, в другой вкладке,
// вход отозван) или игрока убрали из списка — прогресс команды и отметку «профиль записан» не держим.
// Подписываемся при первом обращении к кэшу: всё, что в него попадает, попадает уже под присмотром.
let teamOwner: string | null | undefined; // undefined — ещё не подписались
const ownerOf = (s: AuthState) => (s.status === 'allowed' && s.userId) || null;
function watchTeamOwner() {
  if (teamOwner !== undefined) return teamOwner;
  teamOwner = ownerOf(getAuth());
  onAuth((s) => {
    const o = ownerOf(s);
    if (o === teamOwner) return;
    teamOwner = o;
    teamCache.clear(); profileCache.clear();
  });
  return teamOwner;
}

/** Прогресс команды через кэш (без React). Вход уже не тот, под которым просят, — в сеть не ходим и
 *  в кэш не кладём: смонтированная страница могла попросить по visibilitychange сразу после выхода. */
export async function loadTeam(mode: GameMode, myId: string, name: string, avatar?: string, force = false): Promise<Teammate[]> {
  if (watchTeamOwner() !== myId) return EMPTY;
  return teamCache.get(`${mode}|${myId}`, async () => {
    await profileCache.get(`${myId}|${name}|${avatar || ''}`, () => saveProfile(myId, name, avatar));
    return fetchTeam(mode, myId);
  }, force);
}

export function useTeam(mode: GameMode, enabled: boolean, myId?: string, myName?: string, myAvatar?: string, myDone?: Record<string, true>) {
  const key = enabled && myId ? `${mode}|${myId}` : '';
  const [team, setTeam] = useState<Teammate[]>(() => (key && teamCache.peek(key)) || EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [missingTable, setMissingTable] = useState(false);
  const gen = useRef(0);

  const load = useCallback(async (force = false) => {
    const my = ++gen.current;
    if (!key || !myId) { setTeam(EMPTY); setLoading(false); return; }
    const name = myName || 'Игрок';
    // Ответ уже есть и свежий — показываем без «Обновляю…»
    if (force || !teamCache.fresh(key)) setLoading(true);
    setError(null);
    try {
      const t = await loadTeam(mode, myId, name, myAvatar, force);
      if (my !== gen.current) return;
      setTeam(t); // из кэша приходит тот же массив — React не перерисовывает
      setMissingTable(false);
    } catch (e: any) {
      if (my !== gen.current) return;
      const msg = e?.message || String(e);
      // Таблицы players ещё нет — значит, team.sql не запускали. Просто не показываем блок команды.
      if (/players/.test(msg) && /(schema cache|does not exist|PGRST205)/i.test(msg + (e?.code || ''))) setMissingTable(true);
      else setError(failText(e));
    } finally { if (my === gen.current) setLoading(false); }
  }, [mode, key, myId, myName, myAvatar]);

  useEffect(() => { load(); }, [load]);
  // Обновляем, когда игрок возвращается на вкладку (не чаще TTL — дальше отвечает кэш)
  useEffect(() => {
    if (!key) return;
    const f = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, [key, load]);

  // Кнопка «Обновить» — мимо кэша
  const reload = useCallback(() => { load(true); }, [load]);

  // Мои отметки берём из локального состояния страницы, чтобы они обновлялись сразу.
  // Пересчитываем, только когда поменялась команда или мои отметки.
  const merged = useMemo(
    () => (myDone ? team.map((t) => (t.me ? { ...t, done: new Set(Object.keys(myDone)) } : t)) : team),
    [team, myDone],
  );
  return { team: merged, error, loading, missingTable, reload };
}
