import { beforeEach, describe, expect, it, vi } from 'vitest';

// События из логов не должны пропадать, если вкладку закрыли раньше, чем их применили.
// Браузер — заглушки: localStorage, IndexedDB на один ключ и папка с логами.
type Lw = typeof import('./logwatch');
const A = 'a'.repeat(24), B = 'b'.repeat(24), C = 'c'.repeat(24);
const ev = (id: string, dt: number, type = 12) => `{ "message": { "type": ${type}, "dt": ${dt}, "templateId": "${id} successMessageText 0" } }\n`;

let logs: Record<string, { text: string; mtime: number }>;
let saved: unknown;
const dir = {
  kind: 'directory', name: 'Logs',
  queryPermission: async () => 'granted', requestPermission: async () => 'granted',
  async *values() {
    for (const [name, l] of Object.entries(logs)) yield {
      kind: 'directory', name,
      async *values() {
        yield { kind: 'file', name: 'application_000.log', getFile: async () => new File(['Session mode: Pve\n'], 'application_000.log', { lastModified: l.mtime }) };
        yield { kind: 'file', name: 'push-notifications_000.log', getFile: async () => new File([l.text], 'push-notifications_000.log', { lastModified: l.mtime }) };
      },
    };
  },
};
const log = (name: string, text: string, dt: number) => { logs[name] = { text, mtime: dt * 1000 }; };

const request = (f: () => unknown) => {
  const rq: any = {};
  queueMicrotask(() => { rq.result = f(); rq.onsuccess?.(); });
  return rq;
};

/** Открыть сайт заново: память вкладки пустая, хранилище прежнее */
async function openTab(): Promise<Lw> {
  vi.resetModules();
  const lw = await import('./logwatch');
  lw.setWatchOwner('device');
  return lw;
}
async function reopen() {
  const lw = await openTab();
  await lw.initLogWatch();
  await settle();
  return lw;
}
const settle = () => new Promise((ok) => setTimeout(ok, 30));

beforeEach(() => {
  const m = new Map<string, string>();
  const localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
  logs = {}; saved = undefined;
  vi.stubGlobal('window', { localStorage, showDirectoryPicker: async () => dir });
  vi.stubGlobal('document', { visibilityState: 'hidden', addEventListener: () => {} });
  const store = { get: () => request(() => saved), put: (v: unknown) => request(() => { saved = v; }), delete: () => request(() => { saved = undefined; }) };
  vi.stubGlobal('indexedDB', { open: () => request(() => ({ transaction: () => ({ objectStore: () => store }), close() {} })) });
});

/** Первое чтение: в логах A, в окне нажали «Применить» */
async function tracked() {
  log('log_1', ev(A, 1_000_000), 1_000_000);
  const lw = await openTab();
  await lw.pickFolder();
  lw.closeReview(lw.getWatchState().review![0]);
  expect(lw.getSince('pve')).toBe(1_000_000);
  return lw;
}

const localStorageOf = () => (globalThis as any).window.localStorage as Storage;

describe('события из логов не теряются', () => {
  it('первое чтение: since не двигается до решения, после перезагрузки окно вернулось', async () => {
    log('log_1', ev(A, 1_000_000), 1_000_000);
    let lw = await openTab();
    await lw.pickFolder();
    expect(lw.getWatchState().review?.[0].finished).toEqual([A]);
    expect(lw.getSince('pve')).toBe(0);
    lw = await reopen();
    expect(lw.getWatchState().review?.[0].finished).toEqual([A]);
    lw.closeReview(lw.getWatchState().review![0]);
    lw = await reopen();
    expect(lw.getWatchState().review).toBeNull();
    expect(lw.getWatchState().pending.pve).toBeUndefined();
  });

  it('папку выбрали повторно: новое применится само, даже если вкладку перезагрузили', async () => {
    let lw = await tracked();
    log('log_2', ev(B, 2_000_000), 2_000_000);
    await lw.pickFolder();
    expect(lw.getSince('pve')).toBe(1_000_000);
    expect(lw.getWatchState().pending.pve?.finished).toContain(B);
    lw = await reopen();
    const r = lw.getWatchState().pending.pve!;
    expect(r.finished).toContain(B);
    lw.markApplied('pve', r);
    lw = await reopen();
    expect(lw.getWatchState().pending.pve).toBeUndefined();
  });

  it('«Отмена» в окне отслеживаемого режима не глотает ещё не применённое', async () => {
    const lw = await tracked();
    log('log_2', ev(B, 2_000_000), 2_000_000);
    await lw.pickFolder();
    lw.closeReview(lw.getWatchState().review![0]);
    expect(lw.getSince('pve')).toBe(1_000_000);
    expect((await reopen()).getWatchState().pending.pve?.finished).toContain(B);
  });

  it('окно открыто, а в логах новое — оно попадает в окно; пришедшее во время «Применить» — отдельно', async () => {
    log('log_1', ev(A, 1_000_000), 1_000_000);
    const lw = await openTab();
    await lw.pickFolder();
    log('log_2', ev(B, 2_000_000), 2_000_000);
    await lw.checkNow();
    expect(lw.getWatchState().pending.pve).toBeUndefined();
    const shown = lw.getWatchState().review![0];
    expect(shown.finished.sort()).toEqual([A, B]);
    log('log_3', ev(C, 3_000_000), 3_000_000);
    await lw.checkNow();
    lw.closeReview(shown);
    expect(lw.getSince('pve')).toBe(2_000_000);
    expect(lw.getWatchState().pending.pve?.finished).toContain(C);
  });
});

describe('баг 11: два события в одну секунду', () => {
  it('второе, пришедшее позже, не теряется', async () => {
    const lw = await tracked();
    log('log_1', ev(A, 1_000_000) + ev(B, 1_000_000), 1_000_001);
    await lw.checkNow();
    const r = lw.getWatchState().pending.pve!;
    const known = [A, B].map((id) => ({ id, name: id, reqs: [] })) as any;
    const mark = lw.getMark?.('pve') ?? lw.getSince('pve');
    expect(lw.planAuto(r, known, { [A]: true }, mark).changes[B]).toBe(true);
    // уже применённое в эту секунду второй раз не предлагаем (игрок мог его снять)
    expect(lw.planAuto(r, known, {}, mark).changes[A]).toBeUndefined();
    lw.markApplied('pve', r);
    expect((await reopen()).getWatchState().pending.pve).toBeUndefined();
  });
});

describe('баг 13: две вкладки', () => {
  it('применили в одной — папку, которую успела прочитать другая, не забываем', async () => {
    const one = await tracked();
    log('log_2', ev(B, 2_000_000), 2_000_000);
    await one.checkNow();
    const r = one.getWatchState().pending.pve!;
    log('log_3', ev(C, 3_000_000), 3_000_000);
    await reopen(); // вторая вкладка прочитала log_3 и закрылась, не применив
    one.markApplied('pve', r);
    expect((await reopen()).getWatchState().pending.pve?.finished).toContain(C);
  });

  it('применённое своё — забываем: после перезагрузки не перечитываем', async () => {
    const lw = await tracked();
    log('log_2', ev(B, 2_000_000), 2_000_000);
    await lw.checkNow();
    lw.markApplied('pve', lw.getWatchState().pending.pve!);
    expect(JSON.parse(localStorageOf().getItem('lw:dirty') || '[]')).toEqual([]);
  });
});

describe('баг 7: в папке больше 5000 записей', () => {
  it('новейшие логи прочитаны, а о пропущенных сказано', async () => {
    for (let i = 0; i < 2600; i++) log(`log_2024.01.01_${String(i).padStart(4, '0')}`, '', 1000);
    log('log_2025.01.01_0000', ev(A, 1_000_000), 1_000_000); // в обходе папки — последняя
    const lw = await openTab();
    await lw.pickFolder();
    expect(lw.getWatchState().review?.[0].finished).toEqual([A]);
    expect(lw.getWatchState().error).toMatch(/слишком много файлов/);
  });
});

describe('баг 8: отметка «применено до…» — своя у каждого владельца', () => {
  it('другому владельцу — окно, а не молчаливое применение; прежний получит всё своё', async () => {
    const lw = await tracked();
    log('log_2', ev(B, 2_000_000), 2_000_000);
    lw.setWatchOwner('u:1');
    await settle();
    expect(lw.getWatchState().pending.pve).toBeUndefined();
    lw.closeReview(lw.getWatchState().review![0]);
    lw.setWatchOwner('device');
    await settle();
    expect(lw.getSince('pve')).toBe(1_000_000);
    expect(lw.getWatchState().pending.pve?.finished).toContain(B);
  });

  it('пока вход проверяется, папку не читаем и ничего не двигаем', async () => {
    const lw = await tracked();
    lw.setWatchOwner(null);
    log('log_2', ev(B, 2_000_000), 2_000_000);
    await lw.checkNow();
    expect(lw.getWatchState().pending.pve).toBeUndefined();
    lw.setWatchOwner('device');
    await settle();
    expect(lw.getWatchState().pending.pve?.finished).toContain(B);
  });

  it('старые ключи: lw:since достаётся первому владельцу, новое применится, старое не вернётся', async () => {
    await tracked();
    const ls = localStorageOf();
    ls.removeItem('lw:marks'); ls.removeItem('lw:owner');
    ls.setItem('lw:since', JSON.stringify({ pve: 1_000_000 }));
    log('log_2', ev(B, 2_000_000), 2_000_000);
    const lw = await reopen();
    expect(lw.getWatchState().review).toBeNull();
    expect(lw.getSince('pve')).toBe(1_000_000);
    expect(lw.getWatchState().pending.pve?.finished).toContain(B);
    expect(ls.getItem('lw:since')).toBeNull();
    lw.setWatchOwner('u:2');
    await settle();
    expect(lw.getSince('pve')).toBe(0);
  });
});

describe('баг 9: отложенные события неизвестных квестов', () => {
  it('хранятся последние 200, старые и ставшие известными уходят', async () => {
    const lw = await openTab();
    const now = Math.floor(Date.now() / 1000);
    const ids = Array.from({ length: 250 }, (_, i) => i.toString(16).padStart(24, '0'));
    const r = { ...lw.NO_EVENTS('pve'), finished: [...ids, A], at: { ...Object.fromEntries(ids.map((id, i) => [id, now - 1000 + i])), [A]: now - 400 * 86_400 } };
    lw.keepUnknown('pve', r, () => false);
    expect(lw.getLater('pve')!.finished).toHaveLength(200);
    expect(lw.getLater('pve')!.finished).toContain(ids[249]);
    expect(lw.getLater('pve')!.finished).not.toContain(A);
    lw.keepUnknown('pve', lw.NO_EVENTS('pve'), (id) => id !== ids[249]);
    expect(lw.getLater('pve')!.finished).toEqual([ids[249]]);
  });
});

describe('canAutoApply — ждём, пока ясно, чей прогресс', () => {
  it('вход проверяется или проверка не удалась — не применяем', async () => {
    const { canAutoApply } = await openTab();
    const ok = (auth: any, canEdit = true) => canAutoApply({ canEdit, auth });
    expect(ok({ status: 'loading' })).toBe(false);
    expect(ok({ status: 'error', userId: 'u' })).toBe(false);
    expect(ok({ status: 'allowed', userId: 'u' }, false)).toBe(false);
    expect(ok({ status: 'allowed', userId: 'u' })).toBe(true);
    expect(ok({ status: 'signedOut' })).toBe(true);
    expect(ok({ status: 'error' })).toBe(true);
  });
});
