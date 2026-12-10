// Хранилище готовых наборов данных (результаты load() из api.ts): сначала IndexedDB (база th-data),
// без неё — localStorage, как раньше. Отметки прогресса (done:, pending: в progress.ts) живут в localStorage
// и сюда не попадают: наборы весят мегабайты и раньше вытесняли их из общих 5 МБ.
//
// Чистая логика (решение «отдать кэш / обновлять») и хранилище в памяти — для тестов; IndexedDB трогаем только при вызове.

export type Cached = { t: number; data: any };

export interface DataStore {
  readonly kind: 'idb' | 'local' | 'memory';
  get(key: string): Promise<Cached | null>;
  set(key: string, v: Cached): Promise<void>;
  /** Удалить все наборы этого хранилища (кнопка «Сбросить кэш данных») */
  clear(): Promise<void>;
}

// ---------- решение: что делать с кэшем ----------

export type CachePlan = {
  /** Отдать сохранённую копию сразу */
  serve: boolean;
  /** Сходить в сеть: в фоне (serve) или с ожиданием (!serve) */
  refresh: boolean;
};

/** cachedAt — когда сохранена копия (null — копии нет). Копия любой давности лучше пустого экрана. */
export function cachePlan(cachedAt: number | null, now: number, ttl: number): CachePlan {
  if (cachedAt == null) return { serve: false, refresh: true };
  // Часы ушли назад (cachedAt в будущем) — считаем устаревшей, но всё равно показываем
  const fresh = cachedAt <= now && now - cachedAt < ttl;
  return { serve: true, refresh: !fresh };
}

const isCached = (v: any): v is Cached => !!v && typeof v === 'object' && v.data != null;
const norm = (v: any): Cached | null => (isCached(v) ? { t: Number(v.t) || 0, data: v.data } : null);

// ---------- в памяти (тесты) ----------

export function memoryStore(init: Record<string, Cached> = {}): DataStore & { map: Map<string, Cached> } {
  const map = new Map(Object.entries(init));
  return {
    kind: 'memory', map,
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => { map.set(k, v); },
    clear: async () => { map.clear(); },
  };
}

// ---------- localStorage (запасной вариант и старый формат) ----------

/** То же, что было в api.ts: JSON-строка { t, data }; при нехватке места чистим наборы другого режима и пробуем ещё раз. */
export function localStore(ls: Storage, prefix: string): DataStore {
  return {
    kind: 'local',
    get: async (k) => {
      try { const s = ls.getItem(k); return s ? norm(JSON.parse(s)) : null; } catch { return null; }
    },
    set: async (k, v) => {
      const s = JSON.stringify(v);
      try { ls.setItem(k, s); return; } catch { /* скорее всего квота */ }
      try {
        const mode = k.slice(k.lastIndexOf(':') + 1);
        const other: string[] = [];
        for (let i = 0; i < ls.length; i++) {
          const x = ls.key(i);
          if (x && x.startsWith(prefix) && !x.endsWith(`:${mode}`)) other.push(x);
        }
        other.forEach((x) => ls.removeItem(x));
        ls.setItem(k, s);
      } catch { /* всё равно не влезло — не страшно, работаем из памяти */ }
    },
    clear: async () => {
      try {
        const keys: string[] = [];
        for (let i = 0; i < ls.length; i++) { const x = ls.key(i); if (x && x.startsWith(prefix)) keys.push(x); }
        keys.forEach((x) => ls.removeItem(x));
      } catch { /* ignore */ }
    },
  };
}

// ---------- IndexedDB ----------

const OBJ = 'sets';
const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, bad) => { r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });

/** База th-data или null, если IndexedDB нет, запрещена (приватный режим, file:// с запретом) или не ответила за timeout мс. */
export function openIdb(name = 'th-data', timeout = 3000): Promise<IDBDatabase | null> {
  return new Promise((done) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => { if (settled) { db?.close(); return; } settled = true; clearTimeout(timer); done(db); };
    const timer = setTimeout(() => finish(null), timeout);
    try {
      if (typeof indexedDB === 'undefined' || !indexedDB) { finish(null); return; }
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(OBJ)) r.result.createObjectStore(OBJ); };
      r.onsuccess = () => finish(r.result);
      r.onerror = () => finish(null);
      r.onblocked = () => finish(null);
    } catch { finish(null); }
  });
}

/** Чтение дольше этого считаем зависшим (бывает в WebView/Safari): отдаём «копии нет» и идём в сеть */
const IDB_GET_TIMEOUT_MS = 2000;
const within = <T>(p: Promise<T>, ms: number, fallback: T) =>
  Promise.race([p, new Promise<T>((ok) => setTimeout(() => ok(fallback), ms))]);

export function idbStore(db: IDBDatabase): DataStore {
  const tx = (mode: IDBTransactionMode) => db.transaction(OBJ, mode).objectStore(OBJ);
  return {
    kind: 'idb',
    get: async (k) => { try { return norm(await within(req(tx('readonly').get(k)), IDB_GET_TIMEOUT_MS, null)); } catch { return null; } },
    set: (k, v) => new Promise<void>((ok) => {
      // Ошибка записи (квота, закрытая база) не должна ронять загрузку: данные уже в памяти
      try {
        const t = db.transaction(OBJ, 'readwrite');
        t.objectStore(OBJ).put(v, k);
        t.oncomplete = () => ok(); t.onerror = () => ok(); t.onabort = () => ok();
      } catch { ok(); }
    }),
    clear: () => new Promise<void>((ok) => {
      try {
        const t = db.transaction(OBJ, 'readwrite');
        t.objectStore(OBJ).clear();
        t.oncomplete = () => ok(); t.onerror = () => ok(); t.onabort = () => ok();
      } catch { ok(); }
    }),
  };
}

/** Удаляет из IndexedDB наборы старых версий кэша (ключ не начинается с prefix) */
export function pruneIdb(db: IDBDatabase, prefix: string): Promise<void> {
  return new Promise((ok) => {
    try {
      const t = db.transaction(OBJ, 'readwrite');
      const r = t.objectStore(OBJ).openCursor();
      r.onsuccess = () => {
        const c = r.result;
        if (!c) return;
        if (!String(c.key).startsWith(prefix)) c.delete();
        c.continue();
      };
      t.oncomplete = () => ok(); t.onerror = () => ok(); t.onabort = () => ok();
    } catch { ok(); }
  });
}

/**
 * Перенос наборов из localStorage в новое хранилище: копируем, и только после записи удаляем из localStorage.
 * Если в новом хранилище уже есть копия свежее — оставляем её. Возвращает, сколько ключей перенесено.
 */
export async function migrateLocal(ls: Storage, to: DataStore, prefix: string): Promise<number> {
  let keys: string[] = [];
  try {
    for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k && k.startsWith(prefix)) keys.push(k); }
  } catch { keys = []; }
  let moved = 0;
  for (const k of keys) {
    let v: Cached | null = null;
    try { const s = ls.getItem(k); v = s ? norm(JSON.parse(s)) : null; } catch { v = null; }
    if (v) {
      const have = await to.get(k);
      if (!have || have.t < v.t) await to.set(k, v);
      const check = await to.get(k);
      if (!check) continue; // не записалось — localStorage не трогаем
      moved++;
    }
    try { ls.removeItem(k); } catch { /* ignore */ }
  }
  return moved;
}

/** Общий срок на открытие базы, чистку и перенос: дольше — работаем через localStorage */
export const OPEN_STORE_TIMEOUT_MS = 5000;

/**
 * Хранилище для приложения: IndexedDB с переносом старых наборов, иначе localStorage. Никогда не бросает и не висит
 * дольше timeout: зависшая транзакция (WebView, Safari) не должна держать все load(). open — для тестов.
 */
export async function openDataStore(prefix: string, ls: Storage | null = safeLocalStorage(),
  { open = () => openIdb(), timeout = OPEN_STORE_TIMEOUT_MS }: { open?: () => Promise<IDBDatabase | null>; timeout?: number } = {}): Promise<DataStore> {
  const fallback = (): DataStore => (ls ? localStore(ls, prefix) : memoryStore());
  const viaIdb = (async (): Promise<DataStore | null> => {
    const db = await open();
    if (!db) return null;
    const store = idbStore(db);
    try {
      await pruneIdb(db, prefix);
      if (ls) await migrateLocal(ls, store, prefix);
    } catch { /* перенос не удался — localStorage остался как был, данные загрузятся из сети */ }
    return store;
  })().catch(() => null);
  // Не успели — localStorage. Если перенос потом доедет, наборы просто скачаются заново: это только кэш.
  const s = await within(viaIdb, timeout, null);
  return s ?? fallback();
}

function safeLocalStorage(): Storage | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}
