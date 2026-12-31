import { describe, expect, it } from 'vitest';
import type { Task } from './api';
import { parseLogs, type LogResult } from './logimport';
import { autoToastText, dirOf, isLogFile, logChanges, maxAt, mergeResults, pickChanged, planAuto, type FileInfo } from './logwatch';

const D1 = 'log_2026.12.01_20-00-00_1.0.0.1';
const D2 = 'log_2026.12.02_21-00-00_1.0.0.1';
const f = (path: string, size: number, mtime: number): FileInfo => ({ path, size, mtime });

describe('logwatch — какие файлы перечитать', () => {
  it('берёт только application и push-notifications', () => {
    expect(isLogFile('2026.12.01 application_000.log')).toBe(true);
    expect(isLogFile('2026.12.01 push-notifications_000.log')).toBe(true);
    expect(isLogFile('2026.12.01 backend_000.log')).toBe(false);
    expect(isLogFile('application.txt')).toBe(false);
  });

  it('папка файла', () => {
    expect(dirOf(`${D1}/a application_000.log`)).toBe(D1);
    expect(dirOf(`Logs/${D1}/a.log`)).toBe(`Logs/${D1}`);
    expect(dirOf('a.log')).toBe('');
  });

  it('первый раз — все папки, без изменений — ничего', () => {
    const files = [f(`${D1}/a application_000.log`, 10, 1), f(`${D1}/a push-notifications_000.log`, 5, 1), f(`${D2}/b application_000.log`, 7, 2)];
    const first = pickChanged(files, {});
    expect(first.dirs).toEqual([D1, D2]);
    expect(first.parse).toHaveLength(3);
    const again = pickChanged(files, first.next);
    expect(again.dirs).toEqual([]);
    expect(again.parse).toEqual([]);
  });

  it('изменился один файл по size или mtime — перечитываем ВСЕ логи его папки', () => {
    const seen = pickChanged([f(`${D1}/a application_000.log`, 10, 1), f(`${D1}/a push-notifications_000.log`, 5, 1), f(`${D2}/b application_000.log`, 7, 2)], {}).next;
    const bySize = pickChanged([f(`${D1}/a application_000.log`, 10, 1), f(`${D1}/a push-notifications_000.log`, 9, 1), f(`${D2}/b application_000.log`, 7, 2)], seen);
    expect(bySize.dirs).toEqual([D1]);
    expect(bySize.parse.map((x) => x.path).sort()).toEqual([`${D1}/a application_000.log`, `${D1}/a push-notifications_000.log`]);
    const byTime = pickChanged([f(`${D1}/a application_000.log`, 10, 1), f(`${D1}/a push-notifications_000.log`, 5, 1), f(`${D2}/b application_000.log`, 7, 3)], seen);
    expect(byTime.dirs).toEqual([D2]);
  });

  it('новый файл в папке и новая папка', () => {
    const seen = pickChanged([f(`${D1}/a application_000.log`, 10, 1)], {}).next;
    const r = pickChanged([f(`${D1}/a application_000.log`, 10, 1), f(`${D1}/a push-notifications_000.log`, 1, 5), f(`${D2}/b application_000.log`, 1, 5)], seen);
    expect(r.dirs).toEqual([D1, D2]);
  });

  it('исчезнувшие файлы забываем; неприменённые папки (extra) перечитываем, если они ещё есть', () => {
    const seen = pickChanged([f(`${D1}/a application_000.log`, 10, 1), f(`${D2}/b application_000.log`, 7, 2)], {}).next;
    const r = pickChanged([f(`${D2}/b application_000.log`, 7, 2)], seen, [D2, 'log_нет']);
    expect(r.dirs).toEqual([D2]);
    expect(Object.keys(r.next)).toEqual([`${D2}/b application_000.log`]);
  });
});

const push = (type: number, dt: number, questId: string) => `
{ "message": { "type": ${type}, "dt": ${dt}, "hasRewards": true, "templateId": "${questId} successMessageText 0" } }
`;
const Q1 = '5936d90786f7742b1420ba5b';
const Q2 = '5936da9e86f7742d65037edf';

describe('parseLogs с путём от logwatch', () => {
  it('группирует по пути из pathOf: режим PvE из application-лога той же папки', async () => {
    const app = new File(['2026-12-01 20:00:09.002|1.0|Info|application|Session mode: Pve\n'], 'x application_000.log');
    const pn = new File([push(12, 1764619200, Q1)], 'x push-notifications_000.log');
    const other = new File([push(12, 1764619300, Q2)], 'y push-notifications_000.log');
    const paths = new Map([[app, `${D1}/x application_000.log`], [pn, `${D1}/x push-notifications_000.log`], [other, `${D2}/y push-notifications_000.log`]]);
    const res = await parseLogs([app, pn, other], (x) => paths.get(x)!);
    expect(res.map((r) => [r.mode, r.finished])).toEqual([['pve', [Q1]], ['regular', [Q2]]]);
    expect(res[0].at).toEqual({ [Q1]: 1764619200 });
  });
});

const res = (p: Partial<LogResult>): LogResult => ({ mode: 'pve', finished: [], started: [], failed: [], raids: [], sessions: 1, from: 0, to: 0, at: {}, ...p });
const t = (id: string, reqs: Task['reqs'] = []) => ({ id, reqs } as Task);
// A ← B ← C (для C нужен выполненный B, для B — A); D, E — без цепочек
const tasks = [t('A'), t('B', [{ id: 'A', status: ['complete'] }]), t('C', [{ id: 'B', status: ['complete'] }]), t('D'), t('E')];

describe('mergeResults — накопленные события', () => {
  it('по квесту побеждает более позднее событие, рейды без повторов', () => {
    const a = res({ started: ['A', 'D'], at: { A: 10, D: 10 }, raids: [{ id: 'r1', t: 1, map: 'bigmap' }], from: 5, to: 10 });
    const b = res({ finished: ['A'], failed: ['E'], at: { A: 20, E: 15 }, raids: [{ id: 'r1', t: 1, map: 'bigmap' }, { id: 'r2', t: 2, map: 'woods' }], from: 12, to: 20 });
    const m = mergeResults(a, b);
    expect(m.finished).toEqual(['A']);
    expect(m.started).toEqual(['D']);
    expect(m.failed).toEqual(['E']);
    expect(m.at).toEqual({ A: 20, D: 10, E: 15 });
    expect(m.raids.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect([m.from, m.to]).toEqual([5, 20]);
    expect(maxAt(m)).toBe(20);
  });

  it('более раннее событие из второго результата не перебивает позднее', () => {
    const m = mergeResults(res({ finished: ['A'], at: { A: 30 } }), res({ started: ['A'], at: { A: 10 } }));
    expect(m.finished).toEqual(['A']);
    expect(m.started).toEqual([]);
  });
});

describe('logChanges — как «Применить» в импорте', () => {
  it('выполненные: снять «взят»/«провален»; взятые: «a:»; проваленные: «f:»; неизвестные квесты — мимо', () => {
    const ch = logChanges({ finished: ['A'], started: ['D', 'X'], failed: ['E'] }, ['A'], (id) => id !== 'X');
    expect(ch).toEqual({ A: true, 'a:A': false, 'f:A': false, 'a:D': true, 'f:D': false, 'f:E': true, 'a:E': false });
  });
});

describe('planAuto — что применить автоматически', () => {
  it('только новое: то, чего ещё нет в прогрессе, с предыдущими по цепочке', () => {
    const p = planAuto(res({ finished: ['C'], at: { C: 100 } }), tasks, { A: true }, 0);
    expect(p.changes).toEqual({ C: true, B: true });
    expect([p.done, p.taken, p.failed]).toEqual([2, 0, 0]);
  });

  it('всё уже отмечено — применять нечего', () => {
    const p = planAuto(res({ finished: ['A'], started: ['D'], at: { A: 100, D: 100 } }), tasks, { A: true, 'a:D': true }, 0);
    expect(p.changes).toEqual({});
    expect([p.done, p.taken, p.failed]).toEqual([0, 0, 0]);
  });

  it('события не позже since (уже применённые или отменённые) не возвращаем', () => {
    const r = res({ finished: ['A', 'D'], started: ['E'], at: { A: 50, D: 150, E: 100 } });
    const p = planAuto(r, tasks, {}, 100);
    expect(p.changes).toEqual({ D: true });
  });

  it('взят и провален — счётчики; ручной «выполнен» не трогаем', () => {
    const p = planAuto(res({ started: ['D', 'A'], failed: ['E'], at: { D: 10, A: 10, E: 10 } }), tasks, { A: true }, 0);
    expect(p.changes).toEqual({ 'a:D': true, 'f:E': true });
    expect([p.done, p.taken, p.failed]).toEqual([0, 1, 1]);
  });

  it('ничего не снимает из ручных отметок, кроме «взят»/«провален» у выполненных по логам', () => {
    const cur = { D: true, 'o:x': true, 'a:A': true, 'lvl:10': true } as Record<string, true>;
    const p = planAuto(res({ finished: ['A'], at: { A: 10 } }), tasks, cur, 0);
    expect(p.changes).toEqual({ A: true, 'a:A': false });
    expect(Object.values(p.changes).filter((v) => !v)).toHaveLength(1);
  });

  it('взятый позже следующего квеста не отмечаем сданным — и когда его событие уже применено', () => {
    // C взяли 9, B — 17 (применено), C сдали 20: новое только «C сдан»
    const r = res({ finished: ['C'], started: ['B'], at: { C: 20, B: 17 }, taken: { C: 9, B: 17 } });
    expect(planAuto(r, tasks, { A: true, 'a:B': true, 'a:C': true }, 18).changes).toEqual({ C: true, 'a:C': false });
    // события B в прочитанных папках нет, но на сайте он взят, а когда взяли C — неизвестно
    expect(planAuto(res({ finished: ['C'], at: { C: 20 } }), tasks, { A: true, 'a:B': true }, 18).changes).toEqual({ C: true });
  });

  it('следующий квест взяли после — предыдущий сдан, даже если на сайте «взят» или «провален»', () => {
    const p = planAuto(res({ started: ['C'], at: { C: 20 }, taken: { C: 20 } }), tasks, { A: true, 'f:B': true }, 18);
    expect(p.changes).toMatchObject({ B: true, 'a:C': true });
    const q = planAuto(res({ started: ['C'], failed: ['B'], at: { C: 20, B: 19 }, taken: { C: 20 } }), tasks, { A: true }, 18);
    expect(q.changes).toEqual({ B: true, 'a:C': true });
  });

  it('mergeResults: taken — самое позднее взятие', () => {
    expect(mergeResults(res({ started: ['A'], at: { A: 5 }, taken: { A: 5 } }), res({ finished: ['A'], at: { A: 9 }, taken: { A: 7 } })).taken).toEqual({ A: 7 });
  });
});

describe('autoToastText', () => {
  it('пустые части не пишем, режим — если не совпадает с выбранным', () => {
    expect(autoToastText({ done: 2, taken: 1, failed: 0 }, 'pve', 'pve')).toBe('По логам: +2 выполнено, 1 взято');
    expect(autoToastText({ done: 0, taken: 0, failed: 3 }, 'pve', 'regular')).toBe('По логам (PvE): 3 провалено');
  });
});
