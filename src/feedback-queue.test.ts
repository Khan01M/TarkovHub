import { beforeEach, describe, expect, it, vi } from 'vitest';

// Откат отметок поверх очереди pending: подменённый клиент Supabase без сети.
// Каждый тест — свой игрок: очереди живут в модуле progress.ts между тестами.
const fake = vi.hoisted(() => ({
  user: 'u0',
  rows: new Set<string>(),                 // `${user}|${mode}|${quest_id}` на «сервере»
  calls: [] as { op: 'upsert' | 'delete'; ids: string[] }[],
  gate: null as Promise<void> | null,      // пока не разрешён — запросы «в пути»
  fail: null as null | { message: string; code?: string; status: number },
  failOnly: null as null | 'upsert' | 'delete', // сбой только у одного вида запросов
  rejectIds: new Set<string>(),            // вставка с этими ключами отклоняется (400, как check у сервера)
}));

async function answer(op: 'upsert' | 'delete', apply: () => void, ids: string[] = []) {
  if (fake.gate) await fake.gate;
  if (op === 'upsert' && ids.some((id) => fake.rejectIds.has(id))) return { error: { message: 'плохой ключ', code: '23514' }, status: 400 };
  if (fake.fail && (!fake.failOnly || fake.failOnly === op)) return { error: { message: fake.fail.message, code: fake.fail.code }, status: fake.fail.status };
  apply();
  return { error: null, status: 201 };
}

vi.mock('./auth', () => ({
  useAuth: () => ({ status: 'signedOut' }),
  getClient: async () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: fake.user } } } }) },
    from: () => ({
      upsert(rows: { user_id: string; mode: string; quest_id: string }[]) {
        fake.calls.push({ op: 'upsert', ids: rows.map((r) => r.quest_id) });
        return answer('upsert', () => rows.forEach((r) => fake.rows.add(`${r.user_id}|${r.mode}|${r.quest_id}`)), rows.map((r) => r.quest_id));
      },
      delete() {
        const f: Record<string, string> = {};
        const q = {
          eq(c: string, v: string) { f[c] = v; return q; },
          in(_c: string, ids: string[]) {
            fake.calls.push({ op: 'delete', ids });
            return answer('delete', () => ids.forEach((id) => fake.rows.delete(`${f.user_id}|${f.mode}|${id}`)));
          },
        };
        return q;
      },
    }),
  }),
}));

import { commitMarks, queueSnapshot, readLocal } from './progress';

let n = 0;
const newUser = () => { fake.user = 'u' + ++n; return fake.user; };
const onServer = (u: string, id: string) => fake.rows.has(`${u}|pve|${id}`);
const sent = (id: string) => fake.calls.some((c) => c.ids.includes(id));
const deferred = () => { let open!: () => void; const p = new Promise<void>((r) => { open = r; }); return { p, open }; };
const quiet = (p: Promise<unknown>) => { p.catch(() => { /* ошибку проверяем по очереди */ }); return p; };

beforeEach(() => {
  fake.rows.clear(); fake.calls = []; fake.gate = null; fake.fail = null; fake.failOnly = null; fake.rejectIds.clear();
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

describe('откат поверх очереди pending', () => {
  it('запрос в пути — откат пишется обратным значением, а не снимается с очереди', async () => {
    const u = newUser();
    const g = deferred(); fake.gate = g.p;
    const fwd = commitMarks('pve', u, {}, { A: true });
    await vi.waitFor(() => expect(sent('A')).toBe(true));
    const back = commitMarks('pve', u, fwd.next, { A: false }, fwd.queued);
    expect(queueSnapshot('pve', u).pending).toEqual({ A: false });
    g.open(); fake.gate = null;
    await fwd.saved; await back.saved;
    expect(onServer(u, 'A')).toBe(false);
    expect(queueSnapshot('pve', u).pending).toEqual({});
  });

  it('после сбоя отправки ключ «мог дойти» — откат кладёт в очередь обратное значение', async () => {
    const u = newUser();
    fake.rows.add(`${u}|pve|A`); // на сервере квест отмечен
    fake.fail = { message: 'сеть', status: 0 };
    const fwd = commitMarks('pve', u, { A: true }, { A: false });
    await expect(fwd.saved).rejects.toThrow('сеть');
    expect(queueSnapshot('pve', u).tried.has('A')).toBe(true);
    const back = commitMarks('pve', u, fwd.next, { A: true }, fwd.queued);
    quiet(back.saved);
    expect(queueSnapshot('pve', u).pending).toEqual({ A: true });
    await expect(back.saved).rejects.toThrow('сеть');
    expect(queueSnapshot('pve', u).error).toBe('сеть'); // ошибка не стёрта — значок «не сохранено» останется
  });

  it('удаление прошло, вставка в той же пачке упала — откат удалённого всё равно уходит на сервер', async () => {
    const u = newUser();
    fake.rows.add(`${u}|pve|lvl:5`);
    fake.fail = { message: 'сбой', status: 503 }; fake.failOnly = 'upsert';
    // смена уровня 5 → 6: writeRemote сначала удаляет lvl:5 (проходит), потом вставляет lvl:6 (падает)
    const fwd = commitMarks('pve', u, { 'lvl:5': true }, { 'lvl:5': false, 'lvl:6': true });
    await expect(fwd.saved).rejects.toThrow('сбой');
    expect(onServer(u, 'lvl:5')).toBe(false);
    const back = commitMarks('pve', u, fwd.next, { 'lvl:5': true, 'lvl:6': false }, fwd.queued);
    quiet(back.saved);
    // откат обязан записать lvl:5 обратно, а не просто снять его с очереди
    expect(queueSnapshot('pve', u).pending).toEqual({ 'lvl:5': true, 'lvl:6': false });
    fake.fail = null;
    await back.saved;
    expect(onServer(u, 'lvl:5')).toBe(true);
    expect(onServer(u, 'lvl:6')).toBe(false);
    expect(queueSnapshot('pve', u).pending).toEqual({});
  });

  it('ни разу не отправленный ключ при откате просто снимается с очереди', async () => {
    const u = newUser();
    const g = deferred(); fake.gate = g.p;
    const first = commitMarks('pve', u, {}, { A: true });           // A в пути
    await vi.waitFor(() => expect(sent('A')).toBe(true));
    const fwd = commitMarks('pve', u, first.next, { B: true });      // B ждёт своей очереди
    const back = commitMarks('pve', u, fwd.next, { B: false }, fwd.queued);
    expect(queueSnapshot('pve', u).pending).toEqual({ A: true });
    g.open(); fake.gate = null;
    await first.saved; await back.saved;
    expect(sent('B')).toBe(false);
    expect(stored(u)).toEqual({});
  });

  it('ключ лежал в очереди до правки — откат возвращает его значение в очередь', async () => {
    const u = newUser();
    localStorage.setItem(`pending:pve:${u}`, JSON.stringify({ A: true })); // несохранённое с прошлого захода
    fake.fail = { message: 'сеть', status: 0 };
    const fwd = commitMarks('pve', u, { A: true }, { A: false });
    expect(fwd.queued.has('A')).toBe(true);
    await expect(fwd.saved).rejects.toThrow();
    const back = commitMarks('pve', u, fwd.next, { A: true }, fwd.queued);
    quiet(back.saved);
    expect(queueSnapshot('pve', u).pending).toEqual({ A: true });
    expect(stored(u)).toEqual({ A: true });
  });

  it('без аккаунта — правка и откат на устройстве', () => {
    const fwd = commitMarks('pve', null, { q1: true, 'a:q1': true }, { q1: false, 'a:q1': false });
    expect(readLocal('pve')).toEqual({});
    commitMarks('pve', null, fwd.next, { q1: true, 'a:q1': true }, fwd.queued);
    expect(readLocal('pve')).toEqual({ q1: true, 'a:q1': true });
  });
});

describe('деление пачки после 400', () => {
  it('предохранитель: одна и та же ошибка у разных отметок — первая возвращается в очередь, ошибка временная', async () => {
    const u = newUser();
    fake.fail = { message: 'нет прав', code: '23514', status: 400 }; // «отклоняет» всё подряд — дело не в ключах
    const fwd = commitMarks('pve', u, {}, { A: true, B: true });
    await expect(fwd.saved).rejects.toThrow('нет прав');
    const s = queueSnapshot('pve', u);
    expect(s.pending).toEqual({ A: true, B: true });          // ничего не потеряно
    expect(s.tried.has('A')).toBe(true);                       // A уже уходил — откат пойдёт записью
    expect(s.rejected.size).toBe(0);                           // A не числится отклонённым
    expect(s.rejectError).toBeNull();
    expect(s.error).toBe('нет прав');                          // значок «не сохранено», можно повторить
    expect(stored(u)).toEqual({ A: true, B: true });
    // откат A после предохранителя не снимается с очереди, а пишется
    const back = commitMarks('pve', u, fwd.next, { A: false }, fwd.queued);
    quiet(back.saved);
    expect(queueSnapshot('pve', u).pending).toEqual({ A: false, B: true });
    fake.fail = null;
    await back.saved;
    expect(onServer(u, 'A')).toBe(false);
    expect(onServer(u, 'B')).toBe(true);
    expect(queueSnapshot('pve', u).pending).toEqual({});
  });

  it('разные ошибки не путаются с предохранителем: плохой ключ отклоняется, хороший сохраняется', async () => {
    const u = newUser();
    fake.rejectIds.add('bad');
    const fwd = commitMarks('pve', u, {}, { bad: true, good: true });
    expect(await fwd.saved).toBe(1);
    expect(onServer(u, 'good')).toBe(true);
    const s = queueSnapshot('pve', u);
    expect(s.pending).toEqual({});
    expect([...s.rejected]).toEqual(['bad']);
    expect(s.error).toBeNull();
  });

  it('откат во время деления: ключи пачки пишутся обратным значением, итог на сервере — как до правки', async () => {
    const u = newUser();
    fake.rejectIds.add('A');
    const g1 = deferred(); fake.gate = g1.p;
    const fwd = commitMarks('pve', u, {}, { A: true, B: true });
    await vi.waitFor(() => expect(fake.calls.length).toBe(1));     // пачка [A, B] в пути
    const g2 = deferred(); fake.gate = g2.p;
    g1.open();
    await vi.waitFor(() => expect(fake.calls.length).toBe(2));     // 400 → делим: [A] в пути
    expect(fake.calls[1].ids).toEqual(['A']);
    const back = commitMarks('pve', u, fwd.next, { A: false, B: false }, fwd.queued);
    // B ещё не переотправлен, но уже уходил в первой пачке — снимать с очереди нельзя
    expect(queueSnapshot('pve', u).pending).toEqual({ A: false, B: false });
    g2.open(); fake.gate = null;
    // A:true отклонён, но A уже откатили — отклонено устаревшее значение, «отклонённых» нет
    expect(await fwd.saved).toBe(0);
    expect(await back.saved).toBe(0);
    expect(onServer(u, 'A')).toBe(false);
    expect(onServer(u, 'B')).toBe(false);
    const s = queueSnapshot('pve', u);
    expect(s.rejected.size).toBe(0);
    expect(s.rejectError).toBeNull();
    expect(s.pending).toEqual({});
    expect(s.error).toBeNull();
    expect(stored(u)).toEqual({});
  });
});
