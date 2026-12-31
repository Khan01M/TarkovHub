import { describe, expect, it } from 'vitest';
import type { Task } from './api';
import { isOutputLog, lineScanner, missedQuests, scanDumps, type Dump } from './logDumps';
import type { LogResult } from './logimport';

const hex = (n: number) => n.toString(16).padStart(24, 'a');
const [A, B, C, D] = [1, 2, 3, 4].map(hex);
const line = (time: string, id: string, side = 'Pmc') => `2026-12-02 ${time}.031|1.3.5.1.48982|Error|output|Quest with id ${id} wasn't found! Side = ${side}\r\n`;
const mode = (time: string, m: string) => `2026-12-02 ${time}.002|1.3.5.1.48982|Info|application|Session mode: ${m}\n`;
const DIR = 'log_2026.12.02_01-00-00_1.3.5.1.48982';
const file = (name: string, text: string, dir = DIR) => {
  const f = new File([text], name);
  Object.defineProperty(f, 'webkitRelativePath', { value: `Logs/${dir}/${name}` });
  return f;
};
const t = (id: string, needs: string[] = [], status = ['complete']) => ({ id, name: id, reqs: needs.map((x) => ({ id: x, status })) } as unknown as Task);
const known = [A, B, C, D].map((id) => ({ id }));

describe('lineScanner — строки со списком квестов', () => {
  const scan = (...chunks: string[]) => {
    const out: string[] = [];
    const s = lineScanner((id) => out.push(id));
    chunks.forEach((c) => s.feed(c));
    s.end();
    return out;
  };

  it('стык кусков в любом месте строки', () => {
    const txt = 'шум\r\n' + line('02:43:34', A) + 'ещё шум\r\n' + line('02:43:34', B);
    for (let i = 0; i <= txt.length; i++) expect(scan(txt.slice(0, i), txt.slice(i))).toEqual([A, B]);
    expect(scan(...txt)).toEqual([A, B]); // по одному символу
  });

  it('последняя строка без перевода; недописанная — мимо', () => {
    expect(scan(line('02:43:34', A).trimEnd())).toEqual([A]);
    expect(scan(line('02:43:34', A).slice(0, -6))).toEqual([]);
  });

  it('ежедневки (id длиннее), дикий и чужой текст — мимо', () => {
    expect(scan(line('02:43:34', A + 'f') + line('02:43:34', A + '0f') + line('02:43:34', A, 'Scav') + `Quest with id ${A} wasn't found! Side = Pmc\n`)).toEqual([]);
  });

  it('очень длинная строка не копится и не мешает следующей', () => {
    const long = 'x'.repeat(3000);
    expect(scan(long, long, long, `конец Quest with id ${A} wasn't found! Side = Pmc\n` + line('02:43:34', B))).toEqual([B]);
  });
});

describe('scanDumps — чтение файлов', () => {
  it('только output-логи', () => {
    expect(isOutputLog('2026.12.02 output_000.log')).toBe(true);
    expect(isOutputLog('2026.12.02 application_000.log')).toBe(false);
    expect(isOutputLog('output.txt')).toBe(false);
  });

  it('списки делятся по времени; чужие справочнику id не попадают; ход доходит до конца', async () => {
    const seen: number[] = [];
    const r = await scanDumps([
      file('a application_000.log', mode('01:00:00', 'Pve')),
      file('a output_000.log', line('02:00:00', A) + line('02:00:01', B) + line('02:00:01', hex(99)) + line('03:00:00', C)),
    ], known, { onProgress: (n, all) => seen.push(n / (all || 1)) });
    expect(r.dumps.map((d) => [...d.ids])).toEqual([[A, B], [C]]);
    expect([r.files, r.unread]).toEqual([1, 0]);
    expect(seen[seen.length - 1]).toBe(1);
  });

  it('режим сменили в той же папке — берём только PvE', async () => {
    const r = await scanDumps([
      file('a application_000.log', mode('01:00:00', 'Regular') + mode('02:30:00', 'Pve') + mode('04:00:00', 'PvpSeason')),
      file('a output_000.log', line('02:00:00', A) + line('03:00:00', B) + line('05:00:00', C)),
    ], known);
    expect(r.dumps.map((d) => [...d.ids])).toEqual([[B]]);
  });

  it('папку без PvE и папку без application-лога не читаем', async () => {
    const r = await scanDumps([
      file('a application_000.log', mode('01:00:00', 'Regular')), file('a output_000.log', line('02:00:00', A)),
      file('b output_000.log', line('02:00:00', A), 'log_other'),
    ], known);
    expect(r).toEqual({ dumps: [], files: 0, bytes: 0, unread: 0 });
  });

  it('пустые файлы и пустая папка', async () => {
    const app = file('a application_000.log', mode('01:00:00', 'Pve'));
    expect((await scanDumps([app, file('a output_000.log', '')], known)).dumps).toEqual([]);
    expect((await scanDumps([app], known)).dumps).toEqual([]);
    expect((await scanDumps([], known)).dumps).toEqual([]);
  });

  it('файл не читается — остальные читаем, считаем пропущенный', async () => {
    const bad = file('a output_000.log', 'x');
    Object.defineProperty(bad, 'stream', { value: () => new ReadableStream({ start(c) { c.error(new DOMException('', 'NotReadableError')); } }) });
    const r = await scanDumps([file('a application_000.log', mode('01:00:00', 'Pve')), bad, file('a output_001.log', line('02:00:00', A))], known);
    expect(r.unread).toBe(1);
    expect(r.dumps).toHaveLength(1);
  });

  it('отмена', async () => {
    const c = new AbortController();
    c.abort();
    await expect(scanDumps([file('a application_000.log', mode('01:00:00', 'Pve')), file('a output_000.log', line('02:00:00', A))], known, { signal: c.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('missedQuests — что предложить', () => {
  const dump = (time: number, ...ids: string[]): Dump => ({ t: time, ids: new Set(ids) });
  const log = (p: Partial<LogResult>): LogResult => ({ mode: 'pve', finished: [], started: [], failed: [], raids: [], sessions: 1, from: 0, to: 0, ...p });
  const ids = (x: Task[] | undefined) => (x || []).map((q) => q.id);

  it('нет списков — нечего предлагать', () => expect(missedQuests([], null, [t(A)], {})).toBeNull());

  it('был в первом списке — «сданы раньше»; появился позже — «непонятно»', () => {
    const m = missedQuests([dump(1, A), dump(2, A, B)], null, [t(A), t(B, [A]), t(C)], {});
    expect([ids(m?.earlier), ids(m?.unclear)]).toEqual([[A], [B]]);
    expect([m?.first, m?.last]).toEqual([1, 2]);
  });

  it('отмеченные на сайте, с сообщениями и выведенные по цепочке не предлагаем', () => {
    const tasks = [t(A), t(B, [A]), t(C), t(D)];
    const m = missedQuests([dump(1, A, B, C, D)], log({ finished: [B] }), tasks, { C: true, [C]: true, ['a:' + D]: true });
    expect([m?.earlier, m?.unclear, m?.blocked]).toEqual([[], [], []]);
  });

  it('перед квестом по логам есть несданный — отдельно, и всё дальше по цепочке тоже', () => {
    const tasks = [t(A), t(B, [A]), t(C, [B])];
    const m = missedQuests([dump(1, A, B, C)], log({ started: [A] }), tasks, {});
    expect(ids(m?.blocked)).toEqual([B, C]);
    expect([m?.earlier, m?.unclear]).toEqual([[], []]);
    // на сайте отметили — значит, сдан
    expect(ids(missedQuests([dump(1, A, B, C)], log({ started: [A] }), tasks, { [A]: true })?.earlier)).toEqual([B, C]);
  });

  it('требования не сходятся (о предыдущем ничего не известно) — без галочки', () => {
    const m = missedQuests([dump(1, B, C)], null, [t(A), t(B, [A]), t(C, [B]), t(D)], {});
    expect([ids(m?.earlier), ids(m?.unclear)]).toEqual([[], [B, C]]);
  });
});
