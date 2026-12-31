import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * Хранение состояния интерфейса.
 * - useStored  — localStorage: настройки, которые должны жить между визитами (вид, сортировка).
 * - useSession — sessionStorage: поиск и фильтры; живут при переходах между разделами,
 *   но не «залипают» навсегда (иначе через неделю — пустой список и непонятно почему).
 * Строки хранятся сырыми (без JSON): старые ключи (questsView, questsFaction…) читаются как есть.
 * Значение, равное начальному, из хранилища удаляется — localStorage почти забит кэшем данных.
 */

export type Codec<T> = { dec(raw: string): T | undefined; enc(v: T): string };

export const str: Codec<string> = { dec: (r) => r, enc: (v) => v };
export const flag: Codec<boolean> = { dec: (r) => (r === '1' ? true : r === '0' ? false : undefined), enc: (v) => (v ? '1' : '0') };
export const num: Codec<number> = { dec: (r) => { const n = Number(r); return r.trim() !== '' && Number.isFinite(n) ? n : undefined; }, enc: (v) => String(v) };
export function json<T>(guard: (x: unknown) => x is T): Codec<T> {
  return { dec: (r) => { try { const x = JSON.parse(r); return guard(x) ? x : undefined; } catch { return undefined; } }, enc: (v) => JSON.stringify(v) };
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Только null означает «нет значения» — пустую строку тоже сохраняем */
export function readKey<T>(store: Store | null, key: string, init: T, c: Codec<T>): T {
  if (!store) return init;
  try {
    const raw = store.getItem(key);
    if (raw === null) return init;
    const v = c.dec(raw);
    return v === undefined ? init : v;
  } catch { return init; }
}

export function writeKey<T>(store: Store | null, key: string, v: T, init: T, c: Codec<T>): void {
  if (!store) return;
  try {
    if (c.enc(v) === c.enc(init)) store.removeItem(key);
    else store.setItem(key, c.enc(v));
  } catch { /* хранилище недоступно или переполнено — живём в памяти */ }
}

/** Записать в localStorage то, что терять нельзя (отметки). Не хватило места — убираем кэш данных tarkov.dev
 *  (он скачается заново) и пробуем ещё раз. false — не записалось. */
export function saveKey(key: string, raw: string): boolean {
  try { localStorage.setItem(key, raw); return true; } catch { /* переполнено или недоступно */ }
  try {
    const cache: string[] = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith('data:')) cache.push(k); }
    if (!cache.length) return false;
    cache.forEach((k) => localStorage.removeItem(k));
    localStorage.setItem(key, raw);
    return true;
  } catch { return false; }
}

/** Запасное хранилище в памяти: Safari private / песочница без sessionStorage */
export function memoryStore(): Store {
  const m = new Map<string, string>();
  return { getItem: (k) => (m.has(k) ? m.get(k)! : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}

function probe(get: () => Storage): Store | null {
  try { const s = get(); const k = '__th_probe'; s.setItem(k, '1'); s.removeItem(k); return s; } catch { return null; }
}
let localS: Store | null | undefined;
let sessionS: Store | undefined;
const local = () => (localS === undefined ? (localS = probe(() => window.localStorage)) : localS);
const session = () => sessionS ?? (sessionS = probe(() => window.sessionStorage) ?? memoryStore());

type Setter<T> = (v: T | ((p: T) => T)) => void;

function useKey<T>(store: () => Store | null, key: string, init: T, c: Codec<T>): readonly [T, Setter<T>] {
  const [v, setV] = useState<T>(() => readKey(store(), key, init, c));
  const ref = useRef({ key, init, c }); ref.current = { key, init, c };
  const set = useCallback<Setter<T>>((x) => {
    setV((prev) => {
      const next = typeof x === 'function' ? (x as (p: T) => T)(prev) : x;
      if (Object.is(next, prev)) return prev;
      const r = ref.current; writeKey(store(), r.key, next, r.init, r.c);
      return next;
    });
  }, [store]);
  return [v, set] as const;
}

/** localStorage. key — постоянный для компонента */
export function useStored<T = string>(key: string, init: T, c: Codec<T> = str as unknown as Codec<T>) {
  return useKey(local, key, init, c);
}

/** sessionStorage (или память, если недоступен). key — постоянный для компонента */
export function useSession<T = string>(key: string, init: T, c: Codec<T> = str as unknown as Codec<T>) {
  return useKey(session, key, init, c);
}

// Общие значения (useShared), которые хранилище не приняло: ключ → изменённые поля объекта (undefined — поле убрали).
// Живут, пока открыта вкладка, в том числе при переходе на другую страницу; пишутся со следующей правкой или по «Повторить».
const unsavedShared = new Map<string, Record<string, unknown>>();
const sharedListeners = new Set<(key: string) => void>();

/** Значение на сейчас: то, что лежит в хранилище (могла записать и другая вкладка), и не записанное нами */
function readShared<T extends object>(key: string, init: T): T {
  let v = init;
  try { const x = JSON.parse(localStorage.getItem(key) || 'null'); if (x && typeof x === 'object') v = x; } catch { /* испорчено */ }
  const mine = unsavedShared.get(key);
  if (!mine) return v;
  const out = { ...v } as Record<string, unknown>;
  for (const [f, x] of Object.entries(mine)) if (x === undefined) delete out[f]; else out[f] = x;
  return out as T;
}
function writeShared<T extends object>(key: string, init: T, change: (cur: T) => T) {
  const was = readShared(key, init), now = change(was);
  const cur = was as Record<string, unknown>, next = now as Record<string, unknown>;
  const mine = { ...unsavedShared.get(key) };
  for (const f of new Set([...Object.keys(cur), ...Object.keys(next)])) if (cur[f] !== next[f]) mine[f] = next[f];
  if (saveKey(key, JSON.stringify(next))) unsavedShared.delete(key);
  else if (Object.keys(mine).length) unsavedShared.set(key, mine);
  sharedListeners.forEach((l) => l(key));
}

/** Состояние записи общего значения: unsaved — хранилище не приняло последние изменения, retry — записать снова */
export type SharedState = { unsaved: boolean; retry: () => void };

/** Общее для вкладок значение в localStorage (JSON-объект целиком в одном ключе): изменение считаем от того, что
 *  там лежит сейчас, а не от своей старой копии, и видим правки других вкладок. Третьим отдаёт состояние записи —
 *  страница обязана показать его игроку (components/SharedAlert.tsx). init — постоянный объект. */
export function useShared<T extends object>(key: string, init: T) {
  const [v, setV] = useState<T>(() => readShared(key, init));
  useEffect(() => {
    const put = () => setV(readShared(key, init));
    const f = (e: StorageEvent) => { if (e.key === key || e.key === null) put(); };
    const l = (k: string) => { if (k === key) put(); };
    window.addEventListener('storage', f);
    sharedListeners.add(l);
    return () => { window.removeEventListener('storage', f); sharedListeners.delete(l); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const update = useCallback((change: (cur: T) => T) => writeShared(key, init, change), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const retry = useCallback(() => update((cur) => cur), [update]);
  const state: SharedState = { unsaved: unsavedShared.has(key), retry };
  return [v, update, state] as const;
}

/** Реестр ключей: против опечаток и коллизий с done:, data:v9:, map* и т.п. */
export const K = {
  quests: { q: 's:quests:q', map: 's:quests:map', kappa: 's:quests:kappa', hideDone: 's:quests:hideDone', friendsDone: 's:quests:friendsDone', howtoSeen: 'ui:quests:howtoSeen' },
  market: { q: 's:market:q', cat: 's:market:cat', limit: 's:market:limit', sort: 'ui:market:sort' },
  weapons: { q: 's:weapons:q', tab: 's:weapons:tab', cal: 's:weapons:cal', sort: 'ui:weapons:sort' },
  hideout: { q: 's:hideout:q', firOnly: 's:hideout:firOnly', hideGot: 's:hideout:hideGot' },
  bosses: { q: 's:bosses:q' },
  guides: { q: 's:guides:q', tag: 's:guides:tag' },
  map: { current: 'currentMap' }, // выбранная карта, общая для «Рейда», «Карт» и Главной (currentMap.ts)
  promo: { scope: 'ui:promo:scope', hideUsed: 's:promo:hideUsed' },
  // Слежение за папкой Logs (logwatch.ts): размеры/время файлов, неприменённые папки, пауза, режимы без решения в окне первого чтения,
  // чей прогресс вели последним, до какого события применили (по владельцам), события квестов не из справочника (по владельцам).
  // since — старый формат без владельца: достаётся первому владельцу, дальше не пишем
  logwatch: { files: 'lw:files', dirty: 'lw:dirty', since: 'lw:since', paused: 'lw:paused', review: 'lw:review', owner: 'lw:owner', marks: 'lw:marks', unknown: 'lw:unknown' },
  // Квесты из сообщений торговцев по режиму (logQuests.ts), ключ — префикс + режим
  logQuests: 'lq:',
} as const;

/** Прокрутка списка: сохранить перед уходом на деталь, восстановить при возврате */
export function saveScroll(id: string, y = typeof window !== 'undefined' ? window.scrollY : 0): void {
  writeKey(session(), `s:scroll:${id}`, Math.round(y), 0, num);
}
export function takeScroll(id: string): number {
  const s = session(); const k = `s:scroll:${id}`;
  const y = readKey(s, k, 0, num);
  try { s.removeItem(k); } catch { /* ignore */ }
  return y;
}
/** Восстановить прокрутку, когда список отрисован (ready=true). Один раз за монтирование. */
export function useRestoreScroll(id: string, ready: boolean): void {
  const done = useRef(false);
  useLayoutEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    const y = takeScroll(id);
    if (y > 0) window.scrollTo(0, y);
  }, [id, ready]);
}
