import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { comeBack, otherTab, renderHook, settle } from './hookHarness';

// Отметки не должны молча пропадать или уходить не туда: вход не проверен, вторая вкладка,
// устаревшие данные, переполненное хранилище. Клиент Supabase подменён, сети нет.
const fake = vi.hoisted(() => ({
  auth: { status: 'signedOut' } as { status: string; userId?: string; error?: string },
  rows: new Set<string>(),
  calls: [] as { op: 'upsert' | 'delete' | 'select'; ids: string[] }[],
  gate: null as Promise<void> | null,        // запись «в пути»
  readGate: null as Promise<void> | null,    // чтение «в пути»
  fail: false,
  failRead: false,
}));

vi.mock('./auth', () => ({
  useAuth: () => fake.auth,
  getAuth: () => fake.auth,
  onAuth: () => () => {},
  getClient: async () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: fake.auth.userId } } } }) },
    from: () => ({
      select() {
        const f: Record<string, string> = {};
        const q = {
          eq(c: string, v: string) { f[c] = v; return q; },
          order() { return q; },
          async range() {
            fake.calls.push({ op: 'select', ids: [] });
            const p = `${f.user_id}|${f.mode}|`;
            const data = [...fake.rows].filter((r) => r.startsWith(p)).map((r) => ({ quest_id: r.slice(p.length) }));
            const bad = fake.failRead;
            if (fake.readGate) await fake.readGate;
            return bad ? { data: null, error: { message: 'нет сети' } } : { data, error: null };
          },
        };
        return q;
      },
      async upsert(rows: { user_id: string; mode: string; quest_id: string }[]) {
        fake.calls.push({ op: 'upsert', ids: rows.map((r) => r.quest_id) });
        if (fake.gate) await fake.gate;
        if (fake.fail) return { error: { message: 'сеть' }, status: 0 };
        rows.forEach((r) => fake.rows.add(`${r.user_id}|${r.mode}|${r.quest_id}`));
        return { error: null, status: 201 };
      },
      delete() {
        const f: Record<string, string> = {};
        const q = {
          eq(c: string, v: string) { f[c] = v; return q; },
          async in(_c: string, ids: string[]) {
            fake.calls.push({ op: 'delete', ids });
            if (fake.gate) await fake.gate;
            if (fake.fail) return { error: { message: 'сеть' }, status: 0 };
            ids.forEach((id) => fake.rows.delete(`${f.user_id}|${f.mode}|${id}`));
            return { error: null, status: 204 };
          },
        };
        return q;
      },
    }),
  }),
}));

import { addLocal, commitMarks, queueSnapshot, readLocal, useProgress } from './progress';

let n = 0;
const login = () => { const u = 'lost' + ++n; fake.auth = { status: 'allowed', userId: u }; return u; };
const row = (u: string, id: string) => `${u}|pve|${id}`;
const writes = () => fake.calls.filter((c) => c.op !== 'select');
const deferred = () => { let open!: () => void; const p = new Promise<void>((r) => { open = r; }); return { p, open }; };
const cleanup: (() => Promise<void>)[] = [];
const mount = async () => {
  const h = await renderHook(() => useProgress('pve'));
  cleanup.push(h.unmount);
  await settle();
  return h;
};
/** localStorage не принимает запись (переполнен) */
const breakStorage = () => vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });

beforeEach(() => {
  fake.auth = { status: 'signedOut' }; fake.rows.clear(); fake.calls = [];
  fake.gate = null; fake.readGate = null; fake.fail = false; fake.failRead = false;
});
afterEach(async () => { while (cleanup.length) await cleanup.pop()!(); vi.restoreAllMocks(); vi.useRealTimers();
  addLocal('pve', []); addLocal('regular', []); }); // дописать несохранённое в памяти модуля, чтобы не попало в следующий тест

describe('баг 3: чей прогресс, ещё не известно', () => {
  for (const auth of [{ status: 'loading' }, { status: 'error', userId: 'lostX', error: 'сеть' }]) {
    it(`${auth.status}${auth.userId ? ' при сохранённой сессии' : ''} — отметка не уходит на устройство, причина видна`, async () => {
      fake.auth = auth;
      const h = await mount();
      expect(h.out.current.canEdit).toBe(false);
      let err: any;
      await act(async () => { await h.out.current.setMarks({ Q: true }).catch((e) => { err = e; }); });
      expect(err?.message).toMatch(/вход|доступ/);
      expect(readLocal('pve')).toEqual({});
      expect(h.out.current.done).toEqual({});
    });
  }
  for (const status of ['signedOut', 'denied', 'off', 'app', 'error']) {
    it(`${status} без аккаунта — править можно, отметка на устройстве`, async () => {
      fake.auth = { status };
      const h = await mount();
      expect(h.out.current.canEdit).toBe(true);
      await act(async () => { expect(await h.out.current.setMarks({ Q: true })).toBe(0); });
      expect(readLocal('pve')).toEqual({ Q: true });
    });
  }
});

describe('баг 5: две вкладки без аккаунта', () => {
  it('отметка другой вкладки не затирается нашей, даже если событие storage не пришло', async () => {
    const h = await mount();
    localStorage.setItem('done:pve', JSON.stringify({ B: true }));
    await act(async () => { await h.out.current.setMarks({ A: true }); });
    expect(readLocal('pve')).toEqual({ A: true, B: true });
    expect(h.out.current.done).toEqual({ A: true, B: true });
  });

  it('commitMarks: снятое в другой вкладке не возвращается', () => {
    localStorage.setItem('done:pve', JSON.stringify({ B: true }));
    commitMarks('pve', null, { B: true, C: true }, { A: true });
    expect(readLocal('pve')).toEqual({ A: true, B: true });
  });

  it('отметка другой вкладки видна сразу', async () => {
    const h = await mount();
    await otherTab('done:pve', JSON.stringify({ B: true }));
    expect(h.out.current.done).toEqual({ B: true });
  });

  it('изменение-функция считается от свежих отметок', async () => {
    const h = await mount();
    localStorage.setItem('done:pve', JSON.stringify({ 'lvl:6': true }));
    await act(async () => { await h.out.current.setMarks((cur) => ({ ...Object.fromEntries(Object.keys(cur).map((k) => [k, false])), 'lvl:7': true })); });
    expect(readLocal('pve')).toEqual({ 'lvl:7': true });
  });

  it('щелчок по устаревшей галочке делает то, что видел игрок, а не обратное', async () => {
    const h = await mount();
    localStorage.setItem('done:pve', JSON.stringify({ A: true }));
    await act(async () => { h.out.current.toggle('A'); });
    expect(readLocal('pve')).toEqual({ A: true });
  });

  it('addLocal доходит до открытых страниц', async () => {
    const h = await mount();
    await act(async () => { addLocal('pve', ['L']); });
    expect(h.out.current.done).toEqual({ L: true });
    await act(async () => { await h.out.current.setMarks({ A: true }); });
    expect(readLocal('pve')).toEqual({ A: true, L: true });
  });
});

describe('баг 14: вернулись на вкладку — отметки с другого устройства', () => {
  const later = (ms: number) => { const t = Date.now() + ms; vi.spyOn(Date, 'now').mockReturnValue(t); };

  it('перечитываем без мигания загрузкой', async () => {
    const u = login();
    const h = await mount();
    fake.rows.add(row(u, 'h:1'));
    later(120_000);
    h.out.seen.length = 0;
    await comeBack();
    expect(h.out.current.done).toEqual({ 'h:1': true });
    expect(h.out.seen.some((p) => p.loading || !p.canEdit)).toBe(false);
  });

  it('не чаще раза в минуту', async () => {
    login();
    await mount();
    const reads = () => fake.calls.filter((c) => c.op === 'select').length;
    const start = reads();
    await comeBack();
    expect(reads()).toBe(start);
    later(120_000);
    await comeBack(); await comeBack();
    expect(reads()).toBe(start + 1);
  });

  it('ошибка чтения ничего не стирает и не блокирует', async () => {
    const u = login(); fake.rows.add(row(u, 'A'));
    const h = await mount();
    fake.failRead = true; later(120_000);
    const before = fake.calls.length;
    await comeBack();
    expect(fake.calls.length).toBeGreaterThan(before);
    expect(h.out.current.done).toEqual({ A: true });
    expect(h.out.current.canEdit).toBe(true);
    expect(h.out.current.loadError).toBeNull();
  });

  it('правка во время чтения и неотправленное остаются', async () => {
    const u = login(); fake.rows.add(row(u, 'A'));
    const h = await mount();
    fake.rows.add(row(u, 'C'));
    const g = deferred(); fake.readGate = g.p; later(120_000);
    await comeBack();
    await act(async () => { await h.out.current.setMarks({ A: false }); });   // успело сохраниться
    fake.fail = true;
    await act(async () => { await h.out.current.setMarks({ B: true }).catch(() => {}); }); // не ушло
    g.open(); await settle();
    expect(h.out.current.done).toEqual({ B: true, C: true });
    expect(queueSnapshot('pve', u).pending).toEqual({ B: true });
  });
});

/** Несохранённое игрока, как оно лежит в localStorage: по записи на отметку (или старый общий список) */
const stored = (u: string) => {
  const pre = `pending:pve:${u}`;
  const out: Record<string, boolean> = JSON.parse(localStorage.getItem(pre) || '{}');
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (k.startsWith(pre + ':')) out[k.slice(pre.length + 1)] = localStorage.getItem(k) === '1';
  }
  return out;
};

describe('баг 15: неотправленное в двух вкладках', () => {
  const key = (u: string) => `pending:pve:${u}`;

  it('другая вкладка поменяла значение и сохранила — своё старое не досылаем', async () => {
    const u = login();
    const h = await mount();
    fake.fail = true;
    await act(async () => { await h.out.current.setMarks({ X: true }).catch(() => {}); });
    await otherTab(key(u) + ':X', '0');
    await otherTab(key(u) + ':X', null); // та вкладка записала X=false на сервер
    fake.fail = false; fake.calls = [];
    await act(async () => { h.out.current.retry(); }); await settle();
    expect(writes()).toEqual([]);
    expect(fake.rows.has(row(u, 'X'))).toBe(false);
    expect(h.out.current.done).toEqual({});
  });

  it('событие storage не пришло — перед отправкой берём последнее значение', async () => {
    const u = login();
    fake.fail = true;
    await expect(commitMarks('pve', u, {}, { X: true, Y: true }).saved).rejects.toThrow();
    localStorage.setItem(key(u) + ':X', '0');
    fake.fail = false; fake.calls = [];
    await commitMarks('pve', u, { X: true, Y: true }, { Z: true }).saved;
    expect(fake.rows.has(row(u, 'X'))).toBe(false);
    expect([...fake.rows].sort()).toEqual([row(u, 'Y'), row(u, 'Z')]);
    expect(stored(u)).toEqual({});
  });

  it('очередь старого формата читается и отправляется', async () => {
    const u = login(); fake.rows.add(row(u, 'B'));
    localStorage.setItem(key(u), JSON.stringify({ A: true, B: false }));
    const h = await mount();
    expect([...fake.rows]).toEqual([row(u, 'A')]);
    expect(h.out.current.done).toEqual({ A: true });
    expect(stored(u)).toEqual({});
  });

  it('сотни отметок другой вкладки — экран обновляется пачкой, а не на каждую', async () => {
    const u = login();
    const h = await mount();
    h.out.seen.length = 0;
    await act(async () => {
      for (let i = 0; i < 300; i++) {
        localStorage.setItem(`${key(u)}:q${i}`, '1');
        dispatchEvent(Object.assign(new Event('storage'), { key: `${key(u)}:q${i}` }));
      }
      await new Promise((r) => setTimeout(r, 120));
    });
    expect(Object.keys(h.out.current.done).length).toBe(300);
    expect(h.out.seen.length).toBeLessThan(10);
  });

  it('очередь не записалась на устройство — отметка в памяти не теряется', async () => {
    const u = login();
    const s = breakStorage(); fake.fail = true;
    await expect(commitMarks('pve', u, {}, { X: true }).saved).rejects.toThrow();
    s.mockRestore(); fake.fail = false;
    await commitMarks('pve', u, { X: true }, { Y: true }).saved;
    expect([...fake.rows].sort()).toEqual([row(u, 'X'), row(u, 'Y')]);
  });
});

describe('баг 16: сбой записи виден вызывающему', () => {
  it('без аккаунта хранилище не приняло — setMarks отклонён, отметка на экране, повтор сохраняет', async () => {
    const h = await mount();
    const s = breakStorage();
    let err: any;
    await act(async () => { await h.out.current.setMarks({ A: true }).catch((e) => { err = e; }); });
    expect(err).toBeInstanceOf(Error);
    expect(h.out.current.done).toEqual({ A: true });
    expect(h.out.current.saveError).toBeTruthy();
    expect(h.out.current.unsaved).toEqual({ A: true });
    s.mockRestore();
    await act(async () => { h.out.current.retry(); });
    expect(readLocal('pve')).toEqual({ A: true });
    expect(h.out.current.saveError).toBeNull();
  });

  it('commitMarks и setMarksUndoable без аккаунта отклоняются', async () => {
    const h = await mount();
    breakStorage();
    await expect(commitMarks('pve', null, {}, { A: true }).saved).rejects.toThrow();
    let edit!: ReturnType<typeof h.out.current.setMarksUndoable>;
    await act(async () => { edit = h.out.current.setMarksUndoable({ B: true }); edit.saved.catch(() => {}); });
    await expect(edit.saved).rejects.toThrow();
    expect(edit.undo).not.toBeNull();
  });

  it('повтор тех же отметок после сбоя не говорит «сохранено», пока они не сохранены', async () => {
    const h = await mount();
    const again = async () => { let r: any; await act(async () => { r = await h.out.current.setMarks({ A: true }).catch(() => 'сбой'); }); return r; };
    const s = breakStorage();
    expect(await again()).toBe('сбой');
    expect(await again()).toBe('сбой');
    s.mockRestore();
    expect(await again()).toBe(0);
    expect(readLocal('pve')).toEqual({ A: true });
  });

  it('то же в аккаунте: сервер не ответил — повтор досылает, а не отвечает «сохранено»', async () => {
    const u = login(); fake.fail = true;
    const h = await mount();
    const again = async () => { let r: any; await act(async () => { r = await h.out.current.setMarks({ A: true }).catch(() => 'сбой'); }); return r; };
    expect(await again()).toBe('сбой');
    expect(await again()).toBe('сбой');
    expect(fake.rows.size).toBe(0);
    fake.fail = false;
    expect(await again()).toBe(0);
    expect([...fake.rows]).toEqual([row(u, 'A')]);
  });

  it('addLocal бросает, если отметки не записались', () => {
    breakStorage();
    expect(() => addLocal('pve', ['A'])).toThrow();
  });

  it('место занял кэш данных — чистим кэш и сохраняем отметку', async () => {
    localStorage.setItem('data:v9:items', 'x'.repeat(100));
    const real = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((k: string, v: string) => {
      if (localStorage.getItem('data:v9:items')) throw new DOMException('full', 'QuotaExceededError');
      real(k, v);
    });
    expect(await commitMarks('pve', null, {}, { A: true }).saved).toBe(0);
    expect(readLocal('pve')).toEqual({ A: true });
  });
});
