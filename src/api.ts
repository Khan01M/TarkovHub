// Данные берутся из статического JSON API tarkov.dev (https://json.tarkov.dev).
// GraphQL API (api.tarkov.dev) не работает с июля 2026 года, а сам tarkov.dev живёт на JSON API.
//
// Формат: GET /<режим>/<набор> → { data, translations }. Текстовые поля в data содержат
// ключи перевода (например "5447a9cd4bdc2dbd208b4567 Name"), а сами строки лежат в
// /<режим>/<набор>_ru → { data: { ключ: "текст" } }.
//
// Здесь наборы загружаются и сразу превращаются в компактные объекты, которые нужны страницам.
// Готовый результат кэшируется в памяти (на время работы) и в IndexedDB/localStorage (dataCache.ts):
// при следующем заходе он показывается сразу, а обновление идёт в фоне.

import { fixSeasonFlea } from './seasonFlea';
import { cachePlan, localStore, openDataStore, type DataStore } from './dataCache';

const BASE = 'https://json.tarkov.dev/';
const TTL_MS = 15 * 60 * 1000;

/** 'pvp-season' — сезонный персонаж: у него свои квесты, цены, торговцы и отметки. Имена — как у json.tarkov.dev */
export type GameMode = 'regular' | 'pvp-season' | 'pve';
export const GAME_MODES: readonly GameMode[] = ['regular', 'pvp-season', 'pve'];
export const MODE_NAME: Record<GameMode, string> = { regular: 'PvP', 'pvp-season': 'Сезон', pve: 'PvE' };
const asMode = (x: unknown): GameMode => (GAME_MODES.includes(x as GameMode) ? (x as GameMode) : 'regular');

// Режим у каждой вкладки свой: из localStorage берём его один раз, при открытии. Иначе вкладка с кнопкой PvE
// после переключения соседней молча читала бы и писала PvP.
let tabMode: GameMode | undefined;
export function getGameMode(): GameMode {
  if (tabMode) return tabMode;
  try { tabMode = asMode(localStorage.getItem('gameMode')); } catch { tabMode = 'regular'; }
  return tabMode;
}
export function setGameMode(m: GameMode) {
  tabMode = m;
  try { localStorage.setItem('gameMode', m); } catch { /* ignore */ }
  emitStatus(); // плашка «данные от …» — по режиму
}

type Dict = Record<string, string>;

// ---------- загрузка исходных наборов ----------
// tarkov.dev отдаёт Cache-Control: max-age=691200 (8 суток). Без cache: 'no-cache' браузер
// неделю отдаёт ответ с диска, поэтому спрашиваем сервер каждый раз (по ETag придёт 304).
// Нет сети или таймаут — берём копию из HTTP-кэша браузера (force-cache).
const FETCH_TIMEOUT_MS = 20 * 1000; // items весит ~1.8 МБ сжатым — на медленной сети нужен запас
const FALLBACK_TIMEOUT_MS = 10 * 1000;

// stale — ответ не с сервера, а запасная копия: из HTTP-кэша браузера (второй заход, force-cache)
// или из кэша service worker (он ставит заголовок X-TH-Cache: 1, см. public/sw.js)
type Fetched = { data: any; stale: boolean };
async function fetchJson(url: string, cache: RequestCache, timeout: number): Promise<Fetched> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, cache, signal: ctl.signal });
    if (!r.ok) throw new Error(`Сервер ответил ${r.status}`);
    const stale = cache === 'force-cache' || r.headers?.get('X-TH-Cache') === '1';
    return { data: await r.json(), stale }; // таймаут действует и на чтение тела
  } catch (e: any) {
    if (e?.name === 'AbortError') throw new Error('Сервер не ответил вовремя');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// Сырые ответы держим в памяти не дольше TTL_MS, иначе повторная загрузка взяла бы старый ответ.
// Запасную копию — не дольше STALE_MS: как только сеть вернётся, данные обновятся.
const STALE_MS = 60 * 1000;
const raw = new Map<string, { t: number; p: Promise<Fetched>; stale?: boolean }>();

// Счётчик выдач запасных копий: load() по нему понимает, что результат собран не из свежих данных
let staleHits = 0;

function getJson(path: string): Promise<any> {
  let hit = raw.get(path);
  if (!hit || Date.now() - hit.t >= (hit.stale ? STALE_MS : TTL_MS)) {
    const url = BASE + path;
    const p = fetchJson(url, 'no-cache', FETCH_TIMEOUT_MS)
      .catch(() => fetchJson(url, 'force-cache', FALLBACK_TIMEOUT_MS)); // одна попытка: офлайн-копия
    const entry: { t: number; p: Promise<Fetched>; stale?: boolean } = { t: Date.now(), p };
    p.then((f) => { entry.stale = f.stale; }, () => { if (raw.get(path) === entry) raw.delete(path); }); // при ошибке разрешаем повторить запрос
    raw.set(path, entry);
    hit = entry;
  }
  // Считаем каждую выдачу копии, а не только первую загрузку: повторный вызов из памяти тоже «несвежий»
  return hit.p.then((f) => { if (f.stale) staleHits++; return f.data; });
}

// Счётчик неудачных загрузок перевода: load() по нему понимает, что результат без русских названий
let ruFails = 0;
function getRu(path: string): Promise<Dict> {
  return getJson(path).then((d) => d?.data ?? {}).catch(() => { ruFails++; return {}; });
}

// Минимальный правдоподобный размер ключевого набора (с запасом от реальных цифр на 11.2026:
// предметов ~5500, квестов ~500, карт 19, торговцев 16, станций убежища 26).
// Меньше — значит сменился формат или пришёл обрезанный ответ: бросаем ошибку, load() отдаст stale-копию.
const size = (x: any) => (x ? (Array.isArray(x) ? x.length : Object.keys(x).length) : 0);
const MIN_SIZE: Record<string, [(d: any) => number, number]> = {
  items: [(d) => size(d.items), 1000],
  tasks: [(d) => size(d.tasks), 100],
  maps: [(d) => size(d.maps), 5],
  traders: [(d) => size(d), 3],
  hideout: [(d) => size(d), 5],
};

const NO_RU = new Set(['crafts', 'barters']);
async function dataset(name: string, mode: GameMode = getGameMode()): Promise<{ data: any; ru: Dict }> {
  // У некоторых наборов перевода нет (crafts_ru и barters_ru отвечают 404) — не запрашиваем, чтобы не сыпать ошибками в консоль
  const [main, ru] = await Promise.all([getJson(`${mode}/${name}`), NO_RU.has(name) ? Promise.resolve({} as Dict) : getRu(`${mode}/${name}_ru`)]);
  const data = main?.data ?? {};
  const check = MIN_SIZE[name];
  if (check && check[0](data) <= check[1]) throw new Error(`Набор ${name} пустой или неполный — формат данных мог измениться`);
  if (mode === 'pvp-season' && name === 'items') fixSeasonFlea(data.items);
  return { data, ru };
}

/** Сырой набор данных с переводом — для своих расчётов */
export const datasetRaw = (name: string) => dataset(name);

const tr = (ru: Dict, key?: string | null) => (key == null ? '' : ru[key] ?? key);

// В русском переводе tarkov.dev нет некоторых имён — подставляем свои
export const MOB_RU: Record<string, string> = {
  // Goons — по-английски, как в игре: не переводим
  bossKnight: 'Knight', followerBigPipe: 'Big Pipe', followerBirdEye: 'Birdeye',
  bossTagillaAgro: 'Тень Тагиллы', bossKillaAgro: 'Мстительный Килла', infectedScreamer: 'Заражённый крикун',
  bossWedge: 'Клин', bossWedgeLab: 'Клин (Лаборатория)',
  followerPovadyr: 'Ведомый', followerPovadyrPhantom: 'Ведомый (фантом)',
  untarPatrolman: 'UNTAR: патруль', untarQRF: 'UNTAR: быстрое реагирование', untarSecurity: 'UNTAR: охрана', untarSniper: 'UNTAR: снайпер',
};

// ---------- кэш готовых результатов ----------
// Ключи: `${CACHE_PREFIX}<набор>:<режим>`. При смене формата результата поднимаем версию в префиксе.
// Где лежат: IndexedDB (база th-data), без неё — localStorage (см. dataCache.ts). Порядок «сначала кэш»:
// сохранённая копия любой давности отдаётся сразу, а если ей больше TTL_MS — в фоне идёт обновление,
// и useData (ui.tsx) перерисовывает страницу по onDataChange. Без копии — ждём сеть, как раньше.
const CACHE_PREFIX = 'data:v10:';

// Старые версии кэша (data:v2 … data:v9) никто не удаляет, а localStorage почти забит —
// чистим один раз при загрузке модуля. Трогаем только ключи data:*, пользовательские не трогаем.
try {
  const old: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('data:') && !k.startsWith(CACHE_PREFIX)) old.push(k);
  }
  old.forEach((k) => localStorage.removeItem(k));
} catch { /* ignore */ }

// Хранилище открывается один раз и лениво (первый load); тесты подменяют его через setDataStore
let storeP: Promise<DataStore> | null = null;
const store = () => (storeP ||= openDataStore(CACHE_PREFIX));
/** Для тестов: подменить хранилище наборов (например, memoryStore()) и сбросить кэш в памяти */
export function setDataStore(s: DataStore | null) {
  storeP = s ? Promise.resolve(s) : null;
  done.clear(); refreshing.clear(); failedAt.clear(); loaders.clear(); active.clear(); stopRetry(); emitStatus();
}
/** Какое хранилище наборов работает: idb, local или memory (для отчёта и проверки в DevTools) */
export const dataStoreKind = () => store().then((s) => s.kind);

/**
 * «Сбросить кэш данных» (ErrorBoundary): чистит наборы и в IndexedDB, и в localStorage, и в памяти.
 * Не ждёт дольше timeout мс: если база зависла, удаляем её целиком в фоне. Прогресс не трогает.
 */
export async function clearStoredData(timeout = 1500) {
  done.clear(); refreshing.clear(); failedAt.clear(); emitStatus();
  try { localStore(localStorage, 'data:').clear(); } catch { /* localStorage недоступен */ }
  const s = await Promise.race([store(), new Promise<null>((ok) => setTimeout(() => ok(null), timeout))]);
  if (s) { await Promise.race([s.clear(), new Promise((ok) => setTimeout(ok, timeout))]); return; }
  try { indexedDB.deleteDatabase('th-data'); } catch { /* IndexedDB нет */ }
}

// Результаты в памяти: t — когда пора обновлять (TTL_MS от него), cachedAt — когда получены сами данные
// (для плашки «данные от …»; t при неудаче подменяется, чтобы повторить через STALE_MS, а cachedAt — нет)
type Entry = { t: number; cachedAt: number; p: Promise<any> };
const done = new Map<string, Entry>();
// Идущие обновления по ключу: второй вызов не запускает второе
const refreshing = new Map<string, Promise<any>>();
// Ключи, у которых обновление не удалось, → время показанной копии (для плашки «данные от …»)
const failedAt = new Map<string, number>();
// Загрузчик по ключу — для повтора по событию online и по таймеру
const loaders = new Map<string, Loader<any>>();
// Вложенный load() внутри загрузчика, который сейчас обновляется (terminal → loadItems): ему нужна свежая копия.
// Загрузчики вызывают вложенные load() синхронно (в аргументах Promise.all), поэтому хватает счётчика.
let refreshDepth = 0;

// ---------- ключи открытой страницы: плашка только по ним ----------
// useData собирает ключи, которые его загрузчик синхронно запросил через load(), и держит их «активными», пока смонтирован
let collecting: Set<string> | null = null;
const active = new Map<string, number>();
/** Вызывает fn и возвращает ключи наборов, которые она запросила через load() (синхронная часть) */
export function collectDataKeys<T>(fn: () => T): { result: T; keys: string[] } {
  const prev = collecting;
  const keys = new Set<string>();
  collecting = keys;
  try { return { result: fn(), keys: [...keys] }; } finally { collecting = prev; }
}
/** Наборы на экране: плашка «данные от …» считается только по ним. Возвращает отписку. */
export function activateDataKeys(keys: string[]): () => void {
  if (!keys.length) return () => {};
  keys.forEach((k) => active.set(k, (active.get(k) || 0) + 1));
  emitStatus();
  return () => {
    keys.forEach((k) => { const n = (active.get(k) || 0) - 1; if (n > 0) active.set(k, n); else active.delete(k); });
    emitStatus();
  };
}

// ---------- подписка: данные обновились / статус копии ----------
const dataListeners = new Set<() => void>();
/** Подписка на фоновое обновление наборов: колбэк зовётся после того, как свежие данные легли в память */
export function onDataChange(f: () => void) { dataListeners.add(f); return () => { dataListeners.delete(f); }; }
const statusListeners = new Set<() => void>();
let statusSnap: number | null = null;
// Ошибка в одном подписчике не должна ломать остальных и превращать удачное обновление в неудачное
const notify = (ls: Set<() => void>) => ls.forEach((f) => { try { f(); } catch (e) { console.warn('подписчик данных:', e); } });
function emitStatus() {
  const mode = `:${getGameMode()}`;
  let t: number | null = null;
  for (const [k, v] of failedAt) if (k.endsWith(mode) && active.has(k) && (t == null || v < t)) t = v;
  if (t === statusSnap) return;
  statusSnap = t;
  notify(statusListeners);
}
/** Время самой старой копии на экране, которую не удалось обновить (null — всё свежее). Для useSyncExternalStore. */
export const staleDataSince = () => statusSnap;
export function onStaleDataChange(f: () => void) { statusListeners.add(f); return () => { statusListeners.delete(f); }; }

// ---------- повтор после неудачи: по событию online и раз в RETRY_MS ----------
const RETRY_MS = 60 * 1000;
let retryTimer: ReturnType<typeof setInterval> | undefined;
function stopRetry() { if (retryTimer) { clearInterval(retryTimer); retryTimer = undefined; } }
function scheduleRetry() { if (!retryTimer && failedAt.size) retryTimer = setInterval(retryStale, RETRY_MS); }
/** Повторить обновление всех наборов текущего режима, которые не удалось обновить (online, таймер) */
export function retryStale() {
  const mode = `:${getGameMode()}`;
  // Запасные копии сырых ответов (HTTP-кэш, service worker) держатся в памяти STALE_MS — для повтора выбрасываем их,
  // иначе повтор по online в эту минуту снова получил бы ту же копию и плашка не ушла бы до таймера
  if (failedAt.size) for (const [p, e] of raw) if (e.stale) raw.delete(p);
  for (const k of [...failedAt.keys()]) {
    const l = loaders.get(k), e = done.get(k);
    if (k.endsWith(mode) && l && e) refresh(k, l, e.cachedAt);
  }
  if (!failedAt.size) stopRetry();
}
try { if (typeof addEventListener === 'function') addEventListener('online', () => retryStale()); } catch { /* не браузер */ }

/** Загрузчик набора; fixedMode — берёт данные именно этого режима, какой бы ни был выбран на сайте */
type Loader<T> = (() => Promise<T>) & { fixedMode?: GameMode };

/**
 * Один заход в сеть за набором. Результат сохраняется, только если он полный, свежий и для того же режима:
 * - перевод не загрузился (ruFails) или собран из запасной копии HTTP-кэша/service worker (staleHits) — не сохраняем;
 * - режим PvP/PvE сменился, пока ждали (загрузчик читает getGameMode() в момент вызова) — не сохраняем под чужим ключом.
 *   Загрузчику с заданным режимом (fixedMode) переключатель сайта не важен.
 */
async function fetchSet<T>(key: string, mode: GameMode, loader: Loader<T>): Promise<{ data: T; ok: boolean; sameMode: boolean }> {
  const fails = ruFails, stales = staleHits;
  const modeBefore = getGameMode();
  let p: Promise<T>;
  refreshDepth++;
  try { p = loader(); } finally { refreshDepth--; }
  const d = await p;
  const sameMode = loader.fixedMode === mode || (modeBefore === mode && getGameMode() === mode);
  if (!sameMode || ruFails !== fails || staleHits !== stales) return { data: d, ok: false, sameMode };
  (await store()).set(key, { t: Date.now(), data: d }).catch(() => { /* не сохранилось — работаем из памяти */ });
  return { data: d, ok: true, sameMode };
}

const keyMode = (key: string): GameMode => asMode(key.slice(key.lastIndexOf(':') + 1));

/** Фоновое обновление набора, у которого уже есть показанная копия. Ошибка не бросается: остаётся старая копия. */
function refresh<T>(key: string, loader: Loader<T>, shownAt: number): Promise<T | null> {
  const cur = refreshing.get(key);
  if (cur) return cur;
  const retryLater = () => { const e = done.get(key); if (e) e.t = Date.now() - TTL_MS + STALE_MS; };
  const p = fetchSet(key, keyMode(key), loader)
    .then(({ data, ok, sameMode }) => {
      // Снимаем «идёт обновление» до оповещений: перезапрос из подписчика должен увидеть итог, а не старый промис
      refreshing.delete(key);
      if (!sameMode) { retryLater(); return null; } // режим сменился — это не ошибка сети, плашку не трогаем
      if (!ok) throw new Error('неполные данные');
      const now = Date.now();
      done.set(key, { t: now, cachedAt: now, p: Promise.resolve(data) });
      if (failedAt.delete(key)) { emitStatus(); if (!failedAt.size) stopRetry(); }
      notify(dataListeners);
      return data;
    })
    .catch(() => {
      // Сеть недоступна или данные неполные: показываем старую копию, повторим через STALE_MS (при заходе), по online или таймеру
      refreshing.delete(key);
      retryLater();
      failedAt.set(key, shownAt);
      emitStatus();
      scheduleRetry();
      return null;
    });
  refreshing.set(key, p);
  return p;
}

/**
 * Загружает данные через loader с кэшем. Есть сохранённая копия — отдаёт её сразу (и обновляет в фоне, если старше TTL_MS);
 * нет — ждёт сеть. Без сети отдаёт последний сохранённый результат.
 */
export function load<T>(name: string, loader: Loader<T>): Promise<T> {
  const mode = loader.fixedMode ?? getGameMode();
  const key = `${CACHE_PREFIX}${name}:${mode}`;
  collecting?.add(key);
  loaders.set(key, loader);
  const nested = refreshDepth > 0;
  const hit = done.get(key);
  if (hit) {
    const plan = cachePlan(hit.t, Date.now(), TTL_MS);
    if (!plan.refresh) return hit.p;
    const r = refresh(key, loader, hit.cachedAt);
    // Вложенный вызов из обновляющегося загрузчика ждёт свежее (при ошибке — старое), остальные получают копию сразу
    return nested ? r.then((d) => (d ?? hit.p)) : hit.p;
  }
  const entry: Entry = { t: Date.now(), cachedAt: Date.now(), p: null as any };
  const forget = () => { if (done.get(key) === entry) done.delete(key); };
  entry.p = (async () => {
    const c = await (await store()).get(key);
    const plan = cachePlan(c?.t ?? null, Date.now(), TTL_MS);
    if (plan.serve) {
      // Копия из хранилища: запоминаем, чтобы не читать мегабайты на каждом монтировании
      entry.t = c!.t; entry.cachedAt = c!.t;
      if (plan.refresh) {
        const r = refresh(key, loader, c!.t);
        if (nested) return (await r) ?? c!.data;
      }
      return c!.data;
    }
    // Копии нет — ждём сеть (таймауты прежние: FETCH_TIMEOUT_MS, затем FALLBACK_TIMEOUT_MS)
    try {
      const { data, ok, sameMode } = await fetchSet(key, mode, loader);
      // Режим сменился, пока ждали: данные другого режима в память под этим ключом не кладём
      if (!sameMode) { forget(); return data; }
      entry.cachedAt = Date.now();
      if (ok) { entry.t = Date.now(); return data; }
      // Неполное или из запасной копии: показываем, но держим в памяти не дольше STALE_MS, чтобы скоро повторить
      entry.t = Date.now() - TTL_MS + STALE_MS;
      return data;
    } catch (e) {
      forget();
      throw e;
    }
  })();
  done.set(key, entry);
  return entry.p;
}

/**
 * Набор, проверенный сетью: если копия устарела, ждём фонового обновления (не удалось — отдаём копию).
 * Для автоприменения логов: квест нового патча, которого нет в старой копии справочника, иначе пропал бы молча.
 */
export function loadSettled<T>(name: string, loadFn: () => Promise<T>, mode: GameMode = getGameMode()): Promise<T> {
  const key = `${CACHE_PREFIX}${name}:${mode}`;
  return loadFn().then(async (d) => {
    const r = refreshing.get(key);
    return r ? (((await r) as T | null) ?? d) : d;
  });
}

// ---------- торговцы ----------
export type TraderInfo = { name: string; order: number; levels: { level: number; playerLevel: number; reputation: number }[] };

async function traderInfo(mode?: GameMode): Promise<Record<string, TraderInfo>> {
  const { data, ru } = await dataset('traders', mode);
  const out: Record<string, TraderInfo> = {};
  Object.values<any>(data).forEach((t, i) => {
    out[t.id] = {
      name: tr(ru, t.name), order: i,
      levels: (t.levels || []).map((l: any) => ({ level: l.level, playerLevel: l.requiredPlayerLevel || 1, reputation: l.requiredReputation || 0 })),
    };
  });
  return out;
}

/** Торговец с требованиями уровней лояльности — для ассортимента. commerce — оборот в рублях (сейчас в данных везде 0) */
export type Trader = {
  id: string; slug: string; name: string; image?: string; currency: string; order: number;
  levels: { level: number; playerLevel: number; reputation: number; commerce: number }[];
};
export const loadTraders = () => load<{ traders: Trader[] }>('traders', async () => {
  const { data, ru } = await dataset('traders');
  const traders = Object.values<any>(data).map((t, i): Trader => ({
    id: t.id, slug: t.normalizedName || '', name: tr(ru, t.name), image: t.imageLink || undefined, currency: t.currency || 'RUB', order: i,
    levels: (t.levels || []).map((l: any) => ({
      level: l.level, playerLevel: l.requiredPlayerLevel || 1, reputation: l.requiredReputation || 0, commerce: l.requiredCommerce || 0,
    })),
  }));
  return { traders };
});

/** id торговца → имя (для сообщений из логов игры, где торговец — id) */
export async function traderNames(): Promise<Record<string, string>> {
  const info = await traderInfo();
  return Object.fromEntries(Object.entries(info).map(([id, t]) => [id, t.name]));
}

// ---------- предметы ----------
/** level и task — только у покупки у торговца: нужная лояльность и id квеста, без которого товара нет */
export type Offer = { priceRUB: number; vendor: { name: string }; level?: number; task?: string };
export type Currency = 'RUB' | 'USD' | 'EUR';
/** Продажа за деньги у торговца: trader — id, level — нужный ЛЛ, task — id квеста, без которого товара нет */
export type CashOffer = { trader: string; price: number; currency: Currency; priceRUB: number; level: number; task?: string; buyLimit?: number };
export type Item = {
  id: string; name: string; shortName: string; iconLink?: string; wikiLink?: string; types: string[];
  width: number; height: number; avg24hPrice?: number; low24hPrice?: number; lastLowPrice?: number;
  changeLast48hPercent?: number; sellFor: Offer[]; buyFor: Offer[];
  /** normalizedName на tarkov.dev */
  slug?: string;
  /** Базовая цена игры (её считает круг сектантов). В pve у части вещей 0 — брать через basePriceOf() из cultist.ts */
  basePrice?: number;
  /** Размер стопки, если больше 1 */
  stack?: number;
  /** Сколько предложений было на барахолке при последнем опросе */
  fleaCount?: number;
  /** Продажа за деньги у торговцев с условиями; нет таких — не задано */
  offers?: CashOffer[];
  gun?: { caliber: string; fireRate: number; ergonomics: number; recoilVertical: number; recoilHorizontal: number; defaultAmmo?: string; preset?: string };
  ammo?: { caliber: string; damage: number; penetrationPower: number; armorDamage: number; initialSpeed: number; projectileCount: number };
};

export const loadItems = () => load<{ items: Item[] }>('items', async () => {
  const [{ data, ru }, traders] = await Promise.all([dataset('items'), traderNames()]);
  const flea = tr(ru, data.fleaMarket?.name) || 'Барахолка';
  const fleaOn = data.fleaMarket?.enabled !== false;
  const all: Record<string, any> = data.items || {};
  const items: Item[] = [];
  for (const it of Object.values<any>(all)) {
    const types: string[] = it.types || [];
    const canFlea = fleaOn && !types.includes('noFlea');
    const sellFor: Offer[] = [];
    const buyFor: Offer[] = [];
    if (canFlea && it.lastLowPrice) sellFor.push({ priceRUB: it.lastLowPrice, vendor: { name: flea } });
    for (const o of it.sellToTrader || []) sellFor.push({ priceRUB: o.priceRUB, vendor: { name: traders[o.trader] || '?' } });
    const fleaBuy = it.avg24hPrice ?? it.lastLowPrice;
    if (canFlea && fleaBuy) buyFor.push({ priceRUB: fleaBuy, vendor: { name: flea } });
    for (const o of it.buyFromTrader || []) {
      buyFor.push({ priceRUB: o.priceRUB, vendor: { name: traders[o.trader] || '?' }, level: o.minTraderLevel || undefined, task: o.taskUnlock || undefined });
    }
    const p = it.properties || {};
    const item: Item = {
      id: it.id, name: tr(ru, it.name), shortName: tr(ru, it.shortName), iconLink: it.iconLink, wikiLink: it.wikiLink,
      types, width: it.width, height: it.height,
      avg24hPrice: canFlea ? it.avg24hPrice : undefined, low24hPrice: canFlea ? it.low24hPrice : undefined,
      lastLowPrice: canFlea ? it.lastLowPrice : undefined, changeLast48hPercent: canFlea ? it.changeLast48hPercent : undefined,
      sellFor, buyFor,
      slug: it.normalizedName || undefined, basePrice: it.basePrice || undefined,
      stack: it.stackMaxSize > 1 ? it.stackMaxSize : undefined,
      fleaCount: canFlea ? it.lastOfferCount ?? undefined : undefined,
      offers: (it.buyFromTrader || []).length ? it.buyFromTrader.map((o: any): CashOffer => ({
        trader: o.trader, price: o.price, currency: o.currency || 'RUB', priceRUB: o.priceRUB, level: o.minTraderLevel || 1,
        task: o.taskUnlock || undefined, buyLimit: o.buyLimit || undefined,
      })) : undefined,
    };
    if (p.propertiesType === 'ItemPropertiesWeapon' && types.includes('gun') && !types.includes('preset')) {
      item.gun = {
        caliber: p.caliber, fireRate: p.fireRate, ergonomics: p.ergonomics,
        recoilVertical: p.recoilVertical, recoilHorizontal: p.recoilHorizontal,
        defaultAmmo: p.defaultAmmo && all[p.defaultAmmo] ? tr(ru, all[p.defaultAmmo].name) : undefined,
        preset: p.defaultPreset && all[p.defaultPreset] ? p.defaultPreset : undefined,
      };
    }
    if (p.propertiesType === 'ItemPropertiesAmmo' && types.includes('ammo')) {
      item.ammo = {
        caliber: p.caliber, damage: p.damage, penetrationPower: p.penetrationPower, armorDamage: p.armorDamage,
        initialSpeed: p.initialSpeed, projectileCount: p.projectileCount || 1,
      };
    }
    items.push(item);
  }
  return { items };
});

// ---------- карты и боссы ----------
export type MapInfo = {
  id: string; name: string; normalizedName: string; nameId: string; description: string;
  raidDuration?: number; players?: string; wiki?: string;
  bosses: { mob: string; name: string; normalizedName: string; spawnChance: number; spawnLocations: { name: string; chance: number }[]; escorts: { name: string; count: number; normalizedName?: string }[] }[];
  extracts: { name: string; faction: string; position?: { x: number; y: number; z: number } }[];
  spawns: { position: { x: number; y: number; z: number }; sides: string[] }[];
};
export type GearSlot = 'FirstPrimaryWeapon' | 'SecondPrimaryWeapon' | 'Holster' | 'Scabbard' | 'Headwear' | 'FaceCover' | 'Earpiece' | 'Eyewear' | 'ArmorVest' | 'TacticalVest' | 'Backpack';
export const GEAR_SLOTS: GearSlot[] = ['FirstPrimaryWeapon', 'SecondPrimaryWeapon', 'Holster', 'Scabbard', 'Headwear', 'FaceCover', 'Earpiece', 'Eyewear', 'ArmorVest', 'TacticalVest', 'Backpack'];
/** Снаряжение: для каждого слота — предметы и доля наборов, в которых они встречаются (0..1) */
export type Gear = { slot: GearSlot; items: { id: string; share: number }[] }[];
export type Boss = {
  normalizedName: string; name: string; imagePortraitLink?: string; imagePosterLink?: string;
  health: { id: string; max: number }[];
  gear: Gear;
  /** Лут в карманах и рюкзаке: id предмета и шанс в процентах */
  loot: { id: string; chance: number }[];
};

function summarizeGear(equipment: any[]): Gear {
  const bySlot: Record<string, Record<string, number>> = {};
  for (const e of equipment || []) {
    const slot = e?.attributes?.slot;
    if (!GEAR_SLOTS.includes(slot)) continue;
    (bySlot[slot] ||= {})[e.item] = (bySlot[slot][e.item] || 0) + 1;
  }
  // Число вариантов снаряжения — по самому заполненному «одиночному» слоту
  const samples = Math.max(1, ...['FirstPrimaryWeapon', 'Holster', 'TacticalVest', 'ArmorVest', 'Headwear']
    .map((sl) => Object.values(bySlot[sl] || {}).reduce((a, b) => a + b, 0)));
  return GEAR_SLOTS.filter((sl) => bySlot[sl]).map((slot) => ({
    slot,
    items: Object.entries(bySlot[slot]).map(([id, n]) => ({ id, share: Math.min(1, n / samples) }))
      .sort((a, b) => b.share - a.share).slice(0, 8),
  }));
}

// Охрана, которая сама по себе босс: своя страница в «Боссах», карты и шанс — как у главаря
const BOSS_ESCORTS = new Set(['followerBigPipe', 'followerBirdEye']);

// Служебные и обучающие карты не показываем
const HIDDEN_MAPS = new Set(['ground-zero-tutorial']);

export const loadMaps = () => load<{ maps: MapInfo[]; bosses: Boss[] }>('maps', async () => {
  const { data, ru } = await dataset('maps');
  const mobs: Record<string, any> = data.mobs || {};
  const mobName = (id: string) => MOB_RU[id] || tr(ru, mobs[id]?.name ?? id);
  const maps: MapInfo[] = Object.values<any>(data.maps || {})
    .filter((m) => !HIDDEN_MAPS.has(m.normalizedName))
    .map((m) => ({
      id: m.id, name: tr(ru, m.name), normalizedName: m.normalizedName, nameId: m.nameId,
      description: tr(ru, m.description), raidDuration: m.raidDuration, players: m.players, wiki: m.wiki,
      bosses: (m.bosses || []).map((b: any) => ({
        mob: b.mob, name: mobName(b.mob), normalizedName: mobs[b.mob]?.normalizedName || b.mob,
        spawnChance: b.spawnChance || 0,
        spawnLocations: (b.spawnLocations || []).map((l: any) => ({ name: tr(ru, l.name), chance: l.chance || 0 })),
        escorts: (b.escorts || []).map((e: any) => ({ name: mobName(e.mob), count: Math.max(0, ...(e.amount || []).map((a: any) => a.count || 0)), normalizedName: mobs[e.mob]?.normalizedName })),
      })),
      extracts: (m.extracts || []).map((e: any) => ({ name: tr(ru, e.name), faction: e.faction, position: e.position })),
      spawns: (m.spawns || []).filter((s: any) => s.position && (s.categories || []).includes('player'))
        .map((s: any) => ({ position: s.position, sides: s.sides || [] })),
    }));
  // Боссы — мобы, которые где-то появляются как основной босс (не охрана),
  // плюс участники группы, которые в данных записаны охраной (Goons: Birdeye и Big Pipe при Knight)
  const used = new Set(maps.flatMap((m) => m.bosses.map((b) => b.mob)));
  for (const m of Object.values<any>(data.maps || {})) for (const b of m.bosses || []) for (const e of b.escorts || []) if (BOSS_ESCORTS.has(e.mob)) used.add(e.mob);
  const byName = new Map<string, Boss>();
  for (const id of used) {
    const mob = mobs[id];
    if (!mob) continue;
    const prev = byName.get(mob.normalizedName);
    const health = (mob.health || []).map((h: any) => ({ id: h.id, max: h.max }));
    if (!prev || (!prev.health.length && health.length)) {
      byName.set(mob.normalizedName, {
        normalizedName: mob.normalizedName, name: mobName(id), imagePortraitLink: mob.imagePortraitLink, imagePosterLink: mob.imagePosterLink,
        health, gear: summarizeGear(mob.equipment),
        loot: (mob.items || []).map((x: any) => ({ id: x.id, chance: x.attributes?.prevalence || 0 }))
          .filter((x: any) => x.chance > 0).sort((a: any, b: any) => b.chance - a.chance).slice(0, 24),
      });
    }
  }
  return { maps, bosses: [...byName.values()] };
});

// ---------- квесты ----------
/** give — что сдать: любой из items, count штук; fir — только найденное в рейде */
export type TaskObjective = { id: string; description: string; optional: boolean; give?: { items: string[]; count: number; fir: boolean } };
export type Task = {
  id: string; name: string; minPlayerLevel: number; kappaRequired: boolean; experience?: number; wikiLink?: string;
  trader: string; map: string | null;
  /** Все локации квеста по-русски: основная карта и карты из целей, без дублей ([] — любая карта) */
  maps: string[];
  objectives: TaskObjective[]; requires: string[];
  /** Предыдущие квесты: id и нужный статус (complete — выполнен, active — взят, failed — провален) */
  reqs: { id: string; status: string[] }[];
  /** С 1.1.0 квесты открываются пачками: счётчик ветки торговца (id) и нужное значение */
  gate?: { v: string; n: number };
  /** Только для BEAR или USEC; для всех — не задано */
  faction?: 'BEAR' | 'USEC';
  /** Квест только при отрицательной репутации (ветка «Возмещение ущерба» у Скупщика) */
  badRep?: boolean;
  /** Квест, который открывает этого торговца (Егерь — «Поручение»), если торговец закрыт с начала */
  traderUnlock?: string;
  /** Уровень лояльности у своего торговца, с которого квест становится доступен */
  loyalty: number;
  /** Прочие требования к торговцам: «Лыжник ЛЛ2», «репутация у Лыжника ≥ 0,2» */
  traderReqs: string[];
  /** Крафты и товары, которые открывает квест: id предмета; start — уже при взятии, а не при сдаче */
  unlocks?: { id: string; start?: true }[];
};

// Варианты одной локации в целях квестов — в фильтре по картам это одна карта:
// ночной Завод -> Завод, Эпицентр 21+ -> Эпицентр, Лаборатория (Dark) -> Лаборатория
// (квест «на Заводе» обычно перечисляет оба id; Dark-лаба на 12.2026 встречается только вместе с обычной).
// «Ground Zero Обучение» (Sandbox_start, ground-zero-tutorial) — стартовый Эпицентр для новичков: та же локация,
// в 8 квестах из 11 он без обычного Эпицентра, поэтому не прячем, а сводим к Эпицентру.
const SAME_MAP: Record<string, string> = {
  '59fc81d786f774390775787e': '55f2d3fd4bdc2d5f408b4567',
  '65b8d6f5cdde2479cb2a3125': '653e6760052c01c1c805532f',
  '68236e8153654e8c1200798a': '653e6760052c01c1c805532f',
  '6a294a5b5eb5f9a1700417b7': '5b0fc42d86f7744a585f9105',
};

/** Русские названия всех локаций квеста: t.map и objectives[].maps (в данных — массивы id строками,
 *  на всякий случай принимаем и объекты { id }). Без перевода — пропускаем, одинаковые названия сливаем. */
export function taskMapNames(t: any, mapsRu: Record<string, string>): string[] {
  const out: string[] = [];
  const add = (m: any) => {
    const raw = typeof m === 'string' ? m : m?.id;
    if (!raw) return;
    const id = SAME_MAP[raw] || raw;
    const name = mapsRu[`${id} Name`];
    if (name && !out.includes(name)) out.push(name);
  };
  add(t?.map);
  for (const o of t?.objectives || []) for (const m of o?.maps || []) add(m);
  return out;
}

type TasksData = { tasks: Task[]; traders: TraderInfo[] };
async function fetchTasks(mode: GameMode): Promise<TasksData> {
  const [{ data, ru }, info, mapsRu] = await Promise.all([
    dataset('tasks', mode), traderInfo(mode), getRu(`${mode}/maps_ru`),
  ]);
  const traders: Record<string, string> = Object.fromEntries(Object.entries(info).map(([id, t]) => [id, t.name]));
  const fmt = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n);
  const all: Record<string, any> = data.tasks || {};
  // Каких торговцев открывает какой квест (например, Егеря — «Поручение» у Механика)
  const unlockBy: Record<string, string> = {};
  for (const t of Object.values<any>(all)) {
    for (const u of [...(t.finishRewards?.traderUnlock || []), ...(t.startRewards?.traderUnlock || [])]) {
      const id = typeof u === 'string' ? u : u?.id || u?.trader;
      if (id && !unlockBy[id]) unlockBy[id] = t.id;
    }
  }
  const unlocksOf = (t: any): Task['unlocks'] => {
    const ids = (r: any): string[] => [...(r?.craftUnlock || []), ...(r?.offerUnlock || [])]
      .map((u: any) => (typeof u.item === 'string' ? u.item : u.item?.id)).filter(Boolean);
    const start = new Set(ids(t.startRewards));
    const out = [...[...start].map((id) => ({ id, start: true as const })), ...[...new Set(ids(t.finishRewards))].filter((id) => !start.has(id)).map((id) => ({ id }))];
    return out.length ? out : undefined;
  };
  const tasks: Task[] = Object.values<any>(all).map((t) => ({
    id: t.id, name: tr(ru, t.name), minPlayerLevel: t.minPlayerLevel || 1, kappaRequired: !!t.kappaRequired,
    experience: t.experience, wikiLink: t.wikiLink, trader: traders[t.trader] || '',
    map: t.map ? (mapsRu[`${t.map} Name`] ?? null) : null,
    maps: taskMapNames(t, mapsRu),
    objectives: (t.objectives || []).map((o: any): TaskObjective => ({
      id: o.id, description: tr(ru, o.description), optional: !!o.optional,
      give: o.type === 'giveItem' && (o.items || []).length && o.count > 0
        ? { items: o.items.slice(0, 60), count: o.count, fir: !!o.foundInRaid } : undefined,
    })),
    requires: (t.taskRequirements || []).map((r: any) => (all[r.task] ? tr(ru, all[r.task].name) : '')).filter(Boolean),
    reqs: (t.taskRequirements || []).filter((r: any) => all[r.task]).map((r: any) => ({ id: r.task, status: r.status || ['complete'] })),
    gate: ((g) => (g ? { v: g.variableId, n: Number(g.value) || 0 } : undefined))((t.otherRequirements || []).find((o: any) => o.type === 'globalVariable' && o.compareMethod === '>=')),
    traderUnlock: unlockBy[t.trader] && unlockBy[t.trader] !== t.id ? unlockBy[t.trader] : undefined,
    badRep: (t.traderRequirements || []).some((r: any) => r.requirementType === 'reputation' && (r.compareMethod === '<' || r.compareMethod === '<=') && Number(r.value) < 0),
    faction: t.factionName === 'BEAR' || t.factionName === 'USEC' ? t.factionName : undefined,
    loyalty: Math.max(1, ...(t.traderRequirements || [])
      .filter((r: any) => r.requirementType === 'level' && r.trader === t.trader).map((r: any) => Number(r.value) || 1)),
    traderReqs: (t.traderRequirements || [])
      .filter((r: any) => !(r.requirementType === 'level' && r.trader === t.trader))
      .map((r: any) => {
        const name = traders[r.trader] || '?';
        if (r.requirementType === 'level') return `${name}: ЛЛ${r.value}`;
        if (r.requirementType === 'reputation') return `репутация у торговца ${name} ${r.compareMethod} ${fmt(Number(r.value))}`;
        return '';
      }).filter(Boolean),
    unlocks: unlocksOf(t),
  }));
  const traderList = Object.values(info).sort((a, b) => a.order - b.order);
  return { tasks, traders: traderList };
}
const tasksOf = (mode: GameMode): Loader<TasksData> => Object.assign(() => fetchTasks(mode), { fixedMode: mode });
export const loadTasks = () => load<TasksData>('tasks', tasksOf(getGameMode()));
/** Квесты режима mode (не обязательно выбранного на сайте), проверенные сетью (устаревшая копия — ждём обновления):
 *  для автоприменения логов — события PvE сверяем со справочником PvE, даже если на сайте открыт PvP */
export const loadTasksFresh = (mode: GameMode) => loadSettled('tasks', () => load<TasksData>('tasks', tasksOf(mode)), mode);

// ---------- убежище ----------
export type HideoutLevel = {
  id: string; level: number; time: number;
  items: { id: string; count: number; fir: boolean }[];
  stations: { id: string; level: number }[];
  traders: { name: string; level: number }[];
  skills: { name: string; level: number }[];
};
export type Station = { id: string; name: string; image?: string; levels: HideoutLevel[]; /** normalizedName: 'workbench', 'cultist-circle' … */ slug?: string };

export const loadHideout = () => load<{ stations: Station[] }>('hideout', async () => {
  const [{ data, ru }, info] = await Promise.all([dataset('hideout'), traderInfo()]);
  const list: any[] = Array.isArray(data) ? data : Object.values(data || {});
  const stations: Station[] = list.map((s) => ({
    id: s.id, name: tr(ru, s.name), image: s.imageLink, slug: s.normalizedName || undefined,
    levels: (s.levels || []).map((l: any) => ({
      id: l.id, level: l.level, time: l.constructionTime || 0,
      items: (l.itemRequirements || []).map((r: any) => ({ id: r.item, count: r.count, fir: !!r.attributes?.foundInRaid })),
      stations: (l.stationLevelRequirements || []).map((r: any) => ({ id: r.station, level: r.level })),
      traders: (l.traderRequirements || []).filter((r: any) => r.requirementType === 'level')
        .map((r: any) => ({ name: info[r.trader]?.name || '?', level: Number(r.value) || 1 })),
      skills: (l.skillRequirements || []).map((r: any) => ({ name: tr(ru, r.skill), level: r.level })),
    })).sort((a: HideoutLevel, b: HideoutLevel) => a.level - b.level),
  })).filter((s) => s.levels.length).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return { stations };
});

// ---------- крафты и бартеры ----------
// Пустой набор — сменился формат: бросаем, чтобы осталась прежняя копия (в MIN_SIZE не вносим: крафты берёт и terminal.ts)
const notEmpty = <T>(name: string, list: T[]): T[] => {
  if (!list.length) throw new Error(`Набор ${name} пустой — формат данных мог измениться`);
  return list;
};

/** items расходуются (count бывает дробным: фильтр воды 0,66), tools возвращаются. duration — секунды */
export type Craft = {
  id: string; station: string; level: number; duration: number; product: { id: string; count: number };
  items: { id: string; count: number }[]; tools: { id: string; count: number }[];
  /** Сюжетные предметы: их нет среди обычных, поэтому сразу с названием; consumed не задано — в данных не сказано */
  questItems: { id: string; name: string; icon?: string; count: number; consumed?: boolean }[];
  /** id квеста, без которого крафта нет */
  task?: string;
  /** Крафт только для этих изданий игры ([] — для всех) */
  editions: string[];
};
export const loadCrafts = () => load<{ crafts: Craft[] }>('crafts', async () => {
  const [{ data }, tasks] = await Promise.all([
    dataset('crafts'),
    dataset('tasks').catch(() => { ruFails++; return null; }), // только ради названий сюжетных предметов
  ]);
  const quest: Record<string, any> = tasks?.data.questItems || {};
  const questName = (id: string) => (tasks && quest[id] ? tr(tasks.ru, quest[id].name).trim() : '') || 'Сюжетный предмет';
  const crafts = Object.values<any>(data).map((c): Craft => {
    const parts = (tool: boolean) => (c.requiredItems || []).filter((r: any) => !!r.attributes?.tool === tool).map((r: any) => ({ id: r.item, count: r.count }));
    return {
      id: c.id, station: c.station, level: c.level || 1, duration: c.duration || 0,
      product: { id: c.productItem?.item, count: c.productItem?.count || 1 },
      items: parts(false), tools: parts(true),
      questItems: (c.requiredQuestItems || []).map((r: any) => ({
        id: r.item, name: questName(r.item), icon: quest[r.item]?.iconLink || undefined, count: r.count || 1, consumed: typeof r.consumed === 'boolean' ? r.consumed : undefined,
      })),
      task: c.taskUnlock || undefined, editions: c.gameEditions || [],
    };
  }).filter((c) => c.product.id);
  return { crafts: notEmpty('crafts', crafts) };
});

/** give — что отдать (minLevel — жетон не ниже уровня), get — что получить; trader — id, level — нужный ЛЛ */
export type Barter = {
  id: string; trader: string; level: number; task?: string; buyLimit?: number;
  give: { id: string; count: number; minLevel?: number }[]; get: { id: string; count: number };
};
export const loadBarters = () => load<{ barters: Barter[] }>('barters', async () => {
  const { data } = await dataset('barters');
  const barters = Object.values<any>(data).map((b): Barter => ({
    id: b.id, trader: b.trader, level: b.minTraderLevel || 1, task: b.taskUnlock || undefined, buyLimit: b.buyLimit || undefined,
    give: (b.requiredItems || []).map((r: any) => ({ id: r.item, count: r.count, minLevel: Number(r.attributes?.minLevel) || undefined })),
    get: { id: b.offeredItem?.item, count: b.offeredItem?.count || 1 },
  })).filter((b) => b.get.id);
  return { barters: notEmpty('barters', barters) };
});

// ---------- форматирование ----------
export const rub = (n?: number | null) =>
  n == null || n === 0 ? '—' : new Intl.NumberFormat('ru-RU').format(Math.round(n)) + ' ₽';

export const num = (n?: number | null, d = 0) =>
  n == null ? '—' : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(n);
