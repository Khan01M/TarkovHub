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
  return import('./logwatch');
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
    expect(lw.takePending('pve')).toBeNull();
  });

  it('папку выбрали повторно: новое применится само, даже если вкладку перезагрузили', async () => {
    let lw = await tracked();
    log('log_2', ev(B, 2_000_000), 2_000_000);
    await lw.pickFolder();
    expect(lw.getSince('pve')).toBe(1_000_000);
    expect(lw.getWatchState().pending.pve?.finished).toContain(B);
    lw = await reopen();
    const r = lw.takePending('pve')!;
    expect(r.finished).toContain(B);
    lw.markApplied('pve', r);
    lw = await reopen();
    expect(lw.takePending('pve')).toBeNull();
  });

  it('«Отмена» в окне отслеживаемого режима не глотает ещё не применённое', async () => {
    const lw = await tracked();
    log('log_2', ev(B, 2_000_000), 2_000_000);
    await lw.pickFolder();
    lw.closeReview(lw.getWatchState().review![0]);
    expect(lw.getSince('pve')).toBe(1_000_000);
    expect((await reopen()).takePending('pve')?.finished).toContain(B);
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
    expect(lw.takePending('pve')?.finished).toContain(C);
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
