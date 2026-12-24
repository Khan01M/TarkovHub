import { describe, it, expect, vi, afterEach } from 'vitest';
import { load, datasetRaw, setDataStore, onDataChange, onStaleDataChange, staleDataSince, dataStoreKind, activateDataKeys, collectDataKeys, retryStale, loadSettled, clearStoredData, setGameMode } from './api';
import { cachePlan, memoryStore, migrateLocal, openDataStore, localStore, type DataStore } from './dataCache';

// Запасная копия (без сети) не должна сохраняться в localStorage как свежая:
// иначе после возврата сети старые цены жили бы ещё 15 минут.
// Набор crafts выбран потому, что у него нет перевода и проверки размера — один запрос на загрузку.

const g = globalThis as any;
const realFetch = g.fetch;
type Reply = { fail?: boolean; cacheHeader?: boolean; value: number };
let replies: Reply[] = [];
const modes: string[] = [];

function mockFetch() {
  g.fetch = vi.fn(async (_url: string, init: RequestInit) => {
    modes.push(String(init.cache));
    const r = replies.shift()!;
    if (r.fail) throw new TypeError('Failed to fetch');
    return {
      ok: true, status: 200,
      headers: new Headers(r.cacheHeader ? { 'X-TH-Cache': '1' } : {}),
      json: async () => ({ data: { v: r.value } }),
    };
  });
}

const saved = (name: string) => {
  const s = localStorage.getItem(`data:v10:${name}:regular`);
  return s ? JSON.parse(s).data : null;
};

afterEach(() => { g.fetch = realFetch; vi.useRealTimers(); modes.length = 0; });

describe('api.load: свежие данные и запасные копии', () => {
  it('ответ из кэша service worker (X-TH-Cache) отдаётся, но не сохраняется', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(1_000_000_000_000);
    mockFetch(); replies = [{ cacheHeader: true, value: 1 }];
    const d = await load('t1', () => datasetRaw('crafts'));
    expect(d.data).toEqual({ v: 1 });
    expect(saved('t1')).toBeNull();
  });

  it('копия из HTTP-кэша (второй заход, force-cache) — тоже не свежая', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(1_000_000_000_000 + 10 * 60_000);
    mockFetch(); replies = [{ fail: true, value: 0 }, { value: 2 }];
    const d = await load('t2', () => datasetRaw('crafts'));
    expect(modes).toEqual(['no-cache', 'force-cache']);
    expect(d.data).toEqual({ v: 2 });
    expect(saved('t2')).toBeNull();
  });

  it('после возврата сети (через минуту) свежий ответ сохраняется', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(1_000_000_000_000 + 20 * 60_000);
    mockFetch(); replies = [{ value: 3 }];
    const d = await load('t3', () => datasetRaw('crafts'));
    expect(d.data).toEqual({ v: 3 });
    expect(saved('t3')).toEqual({ data: { v: 3 }, ru: {} });
  });
});

// ---------- «сначала кэш»: решение и поведение load() ----------

const MIN = 60_000;
const TTL = 15 * MIN;

describe('cachePlan — отдать копию или ждать сеть', () => {
  const now = 1_000_000_000_000;
  it('копии нет — ждём сеть', () => {
    expect(cachePlan(null, now, TTL)).toEqual({ serve: false, refresh: true });
  });
  it('свежая копия — отдаём, в сеть не идём', () => {
    expect(cachePlan(now - 14 * MIN, now, TTL)).toEqual({ serve: true, refresh: false });
  });
  it('копия старше TTL (любой давности) — отдаём сразу и обновляем в фоне', () => {
    expect(cachePlan(now - TTL, now, TTL)).toEqual({ serve: true, refresh: true });
    expect(cachePlan(now - 30 * 24 * 60 * MIN, now, TTL)).toEqual({ serve: true, refresh: true });
    expect(cachePlan(0, now, TTL)).toEqual({ serve: true, refresh: true });
  });
  it('копия «из будущего» (часы перевели назад) — отдаём и обновляем', () => {
    expect(cachePlan(now + 5 * MIN, now, TTL)).toEqual({ serve: true, refresh: true });
  });
});

const K = (name: string) => `data:v10:${name}:regular`;
const nextChange = () => new Promise<void>((ok) => { const off = onDataChange(() => { off(); ok(); }); });
const nextStatus = () => new Promise<void>((ok) => { const off = onStaleDataChange(() => { off(); ok(); }); });

describe('load: сначала кэш, обновление в фоне', () => {
  let store: ReturnType<typeof memoryStore>;
  afterEach(() => setDataStore(null));
  const now = () => Date.now();

  it('старая копия отдаётся сразу, свежие данные приходят в фоне и сохраняются', async () => {
    store = memoryStore({ [K('s1')]: { t: now() - 3 * 60 * MIN, data: { v: 'old' } } });
    setDataStore(store);
    let release!: (v: any) => void;
    const loader = vi.fn(() => new Promise((ok) => { release = ok; }));
    const changed = nextChange();
    // Сеть ещё не ответила, а данные уже есть
    expect(await load('s1', loader)).toEqual({ v: 'old' });
    expect(loader).toHaveBeenCalledTimes(1);
    // Пока обновление идёт, второй вызов тоже получает копию и не запускает второй запрос
    expect(await load('s1', loader)).toEqual({ v: 'old' });
    expect(loader).toHaveBeenCalledTimes(1);
    release({ v: 'new' });
    await changed;
    expect(await load('s1', loader)).toEqual({ v: 'new' });
    expect(store.map.get(K('s1'))?.data).toEqual({ v: 'new' });
    expect(loader).toHaveBeenCalledTimes(1);
    expect(staleDataSince()).toBeNull();
  });

  it('свежая копия (моложе 15 мин) — без запроса', async () => {
    setDataStore(memoryStore({ [K('s2')]: { t: now() - 5 * MIN, data: { v: 1 } } }));
    const loader = vi.fn(async () => ({ v: 2 }));
    expect(await load('s2', loader)).toEqual({ v: 1 });
    expect(loader).not.toHaveBeenCalled();
  });

  it('сеть не ответила — остаются старые данные и время копии для плашки', async () => {
    const t = now() - 2 * 60 * MIN;
    store = memoryStore({ [K('s3')]: { t, data: { v: 'old' } } });
    setDataStore(store);
    activateDataKeys([K('s3')]); // набор «на экране» — плашка считается по нему
    const status = nextStatus();
    expect(await load('s3', async () => { throw new Error('Сервер не ответил вовремя'); })).toEqual({ v: 'old' });
    await status;
    expect(staleDataSince()).toBe(t);
    expect(store.map.get(K('s3'))?.data).toEqual({ v: 'old' });
    // Повтор не раньше чем через минуту: сразу второй запрос не идёт
    const again = vi.fn(async () => ({ v: 'new' }));
    expect(await load('s3', again)).toEqual({ v: 'old' });
    expect(again).not.toHaveBeenCalled();
  });

  it('после ошибки следующее удачное обновление убирает плашку', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(2_000_000_000_000);
    setDataStore(memoryStore({ [K('s4')]: { t: Date.now() - 60 * MIN, data: { v: 'old' } } }));
    activateDataKeys([K('s4')]);
    const st = nextStatus();
    await load('s4', async () => { throw new Error('нет сети'); });
    await st;
    expect(staleDataSince()).not.toBeNull();
    vi.setSystemTime(2_000_000_000_000 + 2 * MIN);
    const changed = nextChange();
    expect(await load('s4', async () => ({ v: 'new' }))).toEqual({ v: 'old' });
    await changed;
    expect(staleDataSince()).toBeNull();
    expect(await load('s4', async () => ({ v: 'other' }))).toEqual({ v: 'new' });
  });

  it('копии нет — ждём сеть и сохраняем; ошибка без копии — ошибка', async () => {
    store = memoryStore();
    setDataStore(store);
    expect(await load('s5', async () => ({ v: 5 }))).toEqual({ v: 5 });
    expect(store.map.get(K('s5'))?.data).toEqual({ v: 5 });
    await expect(load('s6', async () => { throw new Error('Сервер не ответил вовремя'); })).rejects.toThrow('вовремя');
    expect(store.map.has(K('s6'))).toBe(false);
  });

  it('вложенный набор внутри обновления берётся свежим, а не из старой копии', async () => {
    const old = now() - 60 * MIN;
    setDataStore(memoryStore({ [K('inner')]: { t: old, data: 'inner-old' }, [K('outer')]: { t: old, data: 'outer-old' } }));
    const inner = () => load('inner', async () => 'inner-new');
    // Как loadTerminal: вложенный load() вызывается синхронно, в аргументах Promise.all
    const outer = () => load('outer', async () => { const [i] = await Promise.all([inner()]); return `outer(${i})`; });
    // Страница уже показала inner из копии (в памяти лежит старая)
    expect(await inner()).toBe('inner-old');
    const changed = new Promise<void>((ok) => { let n = 0; const off = onDataChange(() => { if (++n === 2) { off(); ok(); } }); });
    expect(await outer()).toBe('outer-old');
    await changed;
    expect(await outer()).toBe('outer(inner-new)');
  });

  it('хранилище: без IndexedDB (здесь node) — localStorage', async () => {
    setDataStore(null);
    expect(await dataStoreKind()).toBe('local');
    expect((await openDataStore('data:v10:')).kind).toBe('local');
  });
});

describe('перенос наборов из localStorage', () => {
  const ls = () => (globalThis as any).localStorage as Storage;

  it('data:v10:* переезжают в новое хранилище и удаляются из localStorage, прогресс не трогаем', async () => {
    ls().setItem('data:v10:items:regular', JSON.stringify({ t: 5, data: { items: [1] } }));
    ls().setItem('data:v10:tasks:pve', JSON.stringify({ t: 6, data: { tasks: [] } }));
    ls().setItem('done:regular', '{"q1":true}');
    ls().setItem('pending:regular', '[]');
    const to = memoryStore();
    expect(await migrateLocal(ls(), to, 'data:v10:')).toBe(2);
    expect(to.map.get('data:v10:items:regular')).toEqual({ t: 5, data: { items: [1] } });
    expect(ls().getItem('data:v10:items:regular')).toBeNull();
    expect(ls().getItem('data:v10:tasks:pve')).toBeNull();
    expect(ls().getItem('done:regular')).toBe('{"q1":true}');
    expect(ls().getItem('pending:regular')).toBe('[]');
  });

  it('если запись не удалась — localStorage остаётся; свежая копия в хранилище не затирается старой', async () => {
    ls().setItem('data:v10:items:regular', JSON.stringify({ t: 5, data: { items: [1] } }));
    const broken: DataStore = { kind: 'memory', get: async () => null, set: async () => { /* квота */ }, clear: async () => {} };
    expect(await migrateLocal(ls(), broken, 'data:v10:')).toBe(0);
    expect(ls().getItem('data:v10:items:regular')).not.toBeNull();
    const to = memoryStore({ 'data:v10:items:regular': { t: 9, data: { items: [2] } } });
    await migrateLocal(ls(), to, 'data:v10:');
    expect(to.map.get('data:v10:items:regular')?.t).toBe(9);
    expect(ls().getItem('data:v10:items:regular')).toBeNull();
  });

  it('битая строка в localStorage просто удаляется', async () => {
    ls().setItem('data:v10:maps:regular', '{не json');
    expect(await migrateLocal(ls(), memoryStore(), 'data:v10:')).toBe(0);
    expect(ls().getItem('data:v10:maps:regular')).toBeNull();
  });

  it('localStore: старый формат читается, при нехватке места освобождает наборы другого режима', async () => {
    const st = localStore(ls(), 'data:v10:');
    await st.set('data:v10:a:regular', { t: 1, data: { x: 1 } });
    expect(await st.get('data:v10:a:regular')).toEqual({ t: 1, data: { x: 1 } });
    ls().setItem('data:v10:b:pve', 'x');
    const real = ls().setItem.bind(ls());
    let first = true;
    (ls() as any).setItem = (k: string, v: string) => { if (first && k === 'data:v10:c:regular') { first = false; throw new Error('QuotaExceededError'); } real(k, v); };
    await st.set('data:v10:c:regular', { t: 2, data: 1 });
    (ls() as any).setItem = real;
    expect(ls().getItem('data:v10:b:pve')).toBeNull();
    expect(await st.get('data:v10:c:regular')).toEqual({ t: 2, data: 1 });
  });
});

// ---------- правки по ревизии (reviewer-24) ----------

describe('ревизия кэша: P1', () => {
  afterEach(() => { setGameMode('regular'); setDataStore(null); vi.useRealTimers(); });
  const KP = (name: string) => `data:v10:${name}:pve`;

  it('п.1: режим сменился, пока открывалось хранилище, — данные другого режима не ложатся под старый ключ', async () => {
    const inner = memoryStore();
    let open!: () => void;
    const gate = new Promise<void>((ok) => { open = ok; });
    // Хранилище «открывается» медленно (как первый load: база + перенос)
    const slow: DataStore = { kind: 'memory', get: async (k) => { await gate; return inner.get(k); }, set: inner.set, clear: inner.clear };
    setDataStore(slow);
    // Загрузчик, как настоящие, читает режим в момент вызова
    const loader = async () => ({ mode: localStorage.getItem('gameMode') === 'pve' ? 'pve' : 'regular' });
    const p = load('r1', loader); // ключ regular
    setGameMode('pve');           // игрок переключил режим, пока ждали
    open();
    await p;
    expect(inner.map.has(K('r1'))).toBe(false);
    expect(inner.map.has(KP('r1'))).toBe(false);
    // В PvE набор грузится и сохраняется уже под своим ключом
    expect(await load('r1', loader)).toEqual({ mode: 'pve' });
    expect(inner.map.get(KP('r1'))?.data).toEqual({ mode: 'pve' });
  });

  it('п.1: фоновое обновление после смены режима не сохраняется и плашку не включает', async () => {
    const store = memoryStore({ [K('r2')]: { t: Date.now() - 60 * MIN, data: { v: 'old' } } });
    setDataStore(store);
    activateDataKeys([K('r2')]);
    let release!: (v: any) => void;
    expect(await load('r2', () => new Promise((ok) => { release = ok; }))).toEqual({ v: 'old' });
    setGameMode('pve');
    release({ v: 'pve-data' });
    await new Promise((ok) => setTimeout(ok, 0));
    expect(store.map.get(K('r2'))?.data).toEqual({ v: 'old' });
    setGameMode('regular');
    expect(staleDataSince()).toBeNull();
  });

  it('п.2: «Сбросить кэш данных» чистит хранилище наборов и data:* в localStorage, прогресс не трогает', async () => {
    const store = memoryStore({ [K('c1')]: { t: 1, data: 1 } });
    setDataStore(store);
    localStorage.setItem('data:v10:x:regular', '{}');
    localStorage.setItem('done:regular', '{"q":true}');
    await clearStoredData();
    expect(store.map.size).toBe(0);
    expect(localStorage.getItem('data:v10:x:regular')).toBeNull();
    expect(localStorage.getItem('done:regular')).toBe('{"q":true}');
  });

  it('п.3: при повторных неудачах время в плашке остаётся временем копии', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(3_000_000_000_000);
    const t = Date.now() - 2 * 60 * MIN;
    setDataStore(memoryStore({ [K('r3')]: { t, data: { v: 'old' } } }));
    activateDataKeys([K('r3')]);
    const fail = async () => { throw new Error('нет сети'); };
    const st = nextStatus();
    await load('r3', fail);
    await st;
    expect(staleDataSince()).toBe(t);
    // Через 2 минуты — вторая попытка, снова неудача
    vi.setSystemTime(3_000_000_000_000 + 2 * MIN);
    await load('r3', fail);
    await new Promise((ok) => setTimeout(ok, 0));
    vi.setSystemTime(3_000_000_000_000 + 4 * MIN);
    await load('r3', fail);
    await new Promise((ok) => setTimeout(ok, 0));
    expect(staleDataSince()).toBe(t);
  });

  it('п.4: плашка — только по наборам на экране; повтор (online/таймер) снимает её', async () => {
    const t = Date.now() - 60 * MIN;
    setDataStore(memoryStore({ [K('r4')]: { t, data: { v: 'old' } }, [K('r5')]: { t, data: { v: 'old' } } }));
    let ok = false;
    const flaky = async () => { if (!ok) throw new Error('нет сети'); return { v: 'new' }; };
    // r5 на этой странице нет: его неудача плашку не включает
    await load('r5', flaky);
    await new Promise((r) => setTimeout(r, 0));
    expect(staleDataSince()).toBeNull();
    // Страница берёт r4 через useData: ключ собирается и становится активным
    const { result, keys } = collectDataKeys(() => load('r4', flaky));
    expect(keys).toEqual([K('r4')]);
    const off = activateDataKeys(keys);
    const st = nextStatus();
    await result;
    await st;
    expect(staleDataSince()).toBe(t);
    // Связь вернулась: повтор (его же зовут обработчик online и таймер) обновляет набор и убирает плашку
    ok = true;
    const changed = nextChange();
    retryStale();
    await changed;
    expect(staleDataSince()).toBeNull();
    expect(await load('r4', flaky)).toEqual({ v: 'new' });
    off();
  });

  it('п.4: ушли со страницы — плашка гаснет', async () => {
    const t = Date.now() - 60 * MIN;
    setDataStore(memoryStore({ [K('r6')]: { t, data: 1 } }));
    const off = activateDataKeys([K('r6')]);
    const st = nextStatus();
    await load('r6', async () => { throw new Error('нет сети'); });
    await st;
    expect(staleDataSince()).toBe(t);
    off();
    expect(staleDataSince()).toBeNull();
  });

  it('п.5: справочник для автоприменения логов ждёт свежих данных, а не отдаёт старую копию', async () => {
    setDataStore(memoryStore({ [K('tasks')]: { t: Date.now() - 60 * MIN, data: { tasks: ['old'] } } }));
    const loadTasksLike = () => load('tasks', async () => ({ tasks: ['old', 'new-patch'] }));
    expect(await loadSettled('tasks', loadTasksLike)).toEqual({ tasks: ['old', 'new-patch'] });
  });

  it('п.5: без сети — отдаёт копию (как раньше), не зависает', async () => {
    setDataStore(memoryStore({ [K('tasks')]: { t: Date.now() - 60 * MIN, data: { tasks: ['old'] } } }));
    expect(await loadSettled('tasks', () => load('tasks', async () => { throw new Error('нет сети'); }))).toEqual({ tasks: ['old'] });
  });
});

describe('ревизия кэша: P2', () => {
  afterEach(() => setDataStore(null));

  it('п.6: зависшее открытие IndexedDB — через timeout работаем через localStorage', async () => {
    const s = await openDataStore('data:v10:', (globalThis as any).localStorage, { open: () => new Promise(() => {}), timeout: 30 });
    expect(s.kind).toBe('local');
  });

  it('п.6: открытие IndexedDB с ошибкой — тоже localStorage', async () => {
    const s = await openDataStore('data:v10:', (globalThis as any).localStorage, { open: () => Promise.reject(new Error('SecurityError')), timeout: 30 });
    expect(s.kind).toBe('local');
  });

  it('п.8: исключение в подписчике не превращает удачное обновление в неудачное', async () => {
    const store = memoryStore({ [K('p8')]: { t: Date.now() - 60 * MIN, data: { v: 'old' } } });
    setDataStore(store);
    activateDataKeys([K('p8')]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const offBad = onDataChange(() => { throw new Error('сломанный подписчик'); });
    const changed = nextChange();
    await load('p8', async () => ({ v: 'new' }));
    await changed;
    expect(store.map.get(K('p8'))?.data).toEqual({ v: 'new' });
    expect(staleDataSince()).toBeNull();
    offBad(); warn.mockRestore();
  });
});

describe('ручная проверка: повтор по online сразу после неудачи', () => {
  afterEach(() => { g.fetch = realFetch; modes.length = 0; setDataStore(null); });

  it('копия из HTTP-кэша не держит плашку до таймера: повтор идёт в сеть заново', async () => {
    const t = Date.now() - 60 * MIN;
    setDataStore(memoryStore({ [K('on1')]: { t, data: { data: { v: 0 }, ru: {} } } }));
    activateDataKeys([K('on1')]);
    // Офлайн: свежий запрос падает, отвечает HTTP-кэш браузера (force-cache) — это «несвежие» данные
    mockFetch(); replies = [{ fail: true, value: 0 }, { value: 1 }];
    const st = nextStatus();
    await load('on1', () => datasetRaw('crafts'));
    await st;
    expect(staleDataSince()).toBe(t);
    // Сеть вернулась (событие online) — сразу, без ожидания минуты
    replies = [{ value: 2 }];
    const changed = nextChange();
    retryStale();
    await changed;
    expect(staleDataSince()).toBeNull();
    expect((await load('on1', () => datasetRaw('crafts'))).data).toEqual({ v: 2 });
  });
});
