// Квесты без сообщений: output-лог игры (`… output_000.log` в тех же папках log_…). В конце PvE-рейда игра иногда
// перечисляет весь список квестов профиля строками «Quest with id <24 hex> wasn't found! Side = Pmc».
// Статуса в этих строках НЕТ: там и сданные, и взятые, и просто доступные квесты. Поэтому отсюда берём только id
// и предлагаем список игроку; сами ничего не отмечаем, и слежение за папкой (logwatch.ts) сюда не заходит.
// Такие же строки с id из 25–26 знаков или Side = Scav — ежедневные задания, их пропускаем.
//
// Файлы большие (сотни МБ на папку), внутри есть личное: читаем потоком, оставляем только id квестов справочника и время.
import type { Task } from './api';
import { bySession, marksFromLogs, modeTimeline, needsComplete, recordTime, type LogResult } from './logimport';

export const isOutputLog = (name: string) => { const n = name.toLowerCase(); return n.endsWith('.log') && n.includes('output'); };

const NEEDLE = 'Quest with id ';
const LINE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d+[^|\n]*\|.*\|Quest with id ([0-9a-f]{24}) wasn't found! Side = Pmc\r?$/;
/** Нужные строки — около 120 знаков: длиннее не разбираем, такой хвост без перевода строки не копим */
const TAIL_MAX = 4096;

/** Разбор по кускам: строка может прийти разорванной между ними. hit — id и время записи (мс) */
export function lineScanner(hit: (id: string, t: number) => void) {
  let tail = '';
  let skip = false; // внутри слишком длинной строки: ждём её конца
  const test = (line: string) => {
    if (line.length > TAIL_MAX) return;
    const m = LINE.exec(line);
    const t = m && recordTime(line);
    if (m && t) hit(m[1], t);
  };
  return {
    feed(chunk: string) {
      let s = chunk;
      if (skip) {
        const n = s.indexOf('\n');
        if (n < 0) return;
        s = s.slice(n + 1);
        skip = false;
      }
      s = tail + s;
      const cut = s.lastIndexOf('\n') + 1;
      for (let i = s.indexOf(NEEDLE); i >= 0 && i < cut;) {
        const end = s.indexOf('\n', i);
        test(s.slice(s.lastIndexOf('\n', i) + 1, end));
        i = s.indexOf(NEEDLE, end);
      }
      tail = s.slice(cut);
      if (tail.length > TAIL_MAX) { tail = ''; skip = true; }
    },
    end() { if (!skip) test(tail); tail = ''; },
  };
}

/** Отдать управление странице: без задержки таймера, которую браузер растягивает в фоновой вкладке */
const breathe = () => new Promise<void>((ok) => {
  const c = new MessageChannel();
  c.port1.onmessage = () => { c.port1.close(); ok(); };
  c.port2.postMessage(0);
});

/** Список квестов профиля, записанный игрой за один раз: t — время (мс), ids — только квесты справочника */
export type Dump = { t: number; ids: Set<string> };
export type DumpScan = { dumps: Dump[]; files: number; bytes: number; unread: number };
type ScanOptions = { pathOf?: (f: File) => string; onProgress?: (read: number, total: number) => void; signal?: AbortSignal };

const SAME_DUMP = 60_000; // список пишется за доли секунды; другой рейд — минуты
const SLICE = 50; // мс работы подряд, потом даём странице отрисоваться

/**
 * Прочитать списки квестов PvE из output-логов. Режим — по времени строки и «Session mode» из application-лога той же
 * папки (как в parseLogs); папки, где PvE не было, не читаем вовсе. Файл, который не дался (игра его пишет), пропускаем
 * и считаем в unread. Отмена через signal — отклоняется с AbortError.
 */
export async function scanDumps(files: File[], tasks: Pick<Task, 'id'>[], { pathOf, onProgress, signal }: ScanOptions = {}): Promise<DumpScan> {
  // Свои строки id: вырезанная из куска строка держала бы в памяти весь кусок
  const known = new Map(tasks.map((t) => [t.id, t.id]));
  const jobs: { file: File; dir: string; modeAt: ReturnType<typeof modeTimeline> }[] = [];
  for (const [dir, list] of Object.entries(bySession(files, ['application', 'output'], pathOf))) {
    const out = list.filter((f) => isOutputLog(f.name));
    if (!out.length) continue;
    const appText: string[] = [];
    for (const f of list) if (f.name.toLowerCase().includes('application')) appText.push(await f.text());
    signal?.throwIfAborted();
    if (!appText.some((x) => /Session mode: pve\b/i.test(x))) continue;
    const modeAt = modeTimeline(appText);
    for (const file of out) jobs.push({ file, dir, modeAt });
  }
  const total = jobs.reduce((n, j) => n + j.file.size, 0);
  const rows: { t: number; dir: string; id: string }[] = [];
  let read = 0;
  let unread = 0;
  let since = performance.now();
  onProgress?.(0, total);
  for (const { file, dir, modeAt } of jobs) {
    const scan = lineScanner((x, t) => { const id = known.get(x); if (id && modeAt(t) === 'pve') rows.push({ t, dir, id }); });
    const before = read;
    const reader = file.stream().getReader();
    try {
      const text = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        scan.feed(text.decode(value, { stream: true }));
        read += value.byteLength;
        if (performance.now() - since > SLICE) {
          onProgress?.(read, total);
          await breathe();
          signal?.throwIfAborted();
          since = performance.now();
        }
      }
      scan.feed(text.decode());
      scan.end();
    } catch (e) {
      if (signal?.aborted) throw e;
      unread++;
    } finally {
      reader.cancel().catch(() => { /* файл уже закрыт */ });
    }
    read = before + file.size;
  }
  signal?.throwIfAborted();
  onProgress?.(total, total);
  const dumps: (Dump & { dir: string; end: number })[] = [];
  for (const r of rows.sort((a, b) => a.t - b.t)) {
    const last = dumps[dumps.length - 1];
    if (last && last.dir === r.dir && r.t - last.end <= SAME_DUMP) { last.ids.add(r.id); last.end = r.t; }
    else dumps.push({ t: r.t, end: r.t, dir: r.dir, ids: new Set([r.id]) });
  }
  return { dumps: dumps.map(({ t, ids }) => ({ t, ids })), files: jobs.length, bytes: total, unread };
}

/** earlier — похоже, сданы до начала логов; unclear — взяты, доступны или сданы, неизвестно;
 *  blocked — точно не сданы: перед ними по логам есть несданный квест */
export type Missed = { earlier: Task[]; unclear: Task[]; blocked: Task[]; first: number; last: number };

/**
 * Квесты из последнего списка профиля, о которых логи молчат: нет ни одного сообщения, нет отметки на сайте,
 * и по цепочке не выводятся. log — разбор сообщений PvE по тем же логам (null — сообщений нет), done — отметки PvE.
 * «Сданы раньше» — догадка: квест был уже в самом раннем списке, сообщений с тех пор нет, и всё, что нужно сдать
 * до него, сдано (по отметкам, логам или он сам из этой же группы).
 */
export function missedQuests(dumps: Dump[], log: LogResult | null, tasks: Task[], done: Record<string, true>): Missed | null {
  if (!dumps.length) return null;
  const first = dumps[0];
  const last = dumps[dumps.length - 1];
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const marks = log && marksFromLogs(log, tasks);
  const sold = new Set([...Object.keys(done), ...(marks ? [...marks.fromLog, ...marks.inferred] : [])]);
  const told = new Set(log ? [...log.finished, ...log.started, ...log.failed] : []);
  const open = (id: string) => !sold.has(id) && (told.has(id) || !!done['a:' + id] || !!done['f:' + id]);
  const needs = (t: Task) => (t.reqs || []).filter((r) => needsComplete(r.status) && byId.has(r.id)).map((r) => r.id);
  const list = tasks.filter((t) => last.ids.has(t.id) && !sold.has(t.id) && !open(t.id));

  const memo = new Map<string, boolean>();
  /** Где-то выше по цепочке есть квест, который по логам взят или провален и не сдан */
  const stuck = (t: Task): boolean => {
    const was = memo.get(t.id);
    if (was != null) return was;
    memo.set(t.id, false); // на случай кольца в данных
    const r = needs(t).some((id) => !sold.has(id) && (open(id) || stuck(byId.get(id)!)));
    memo.set(t.id, r);
    return r;
  };
  const blocked = list.filter(stuck);
  const rest = list.filter((t) => !stuck(t));

  const early = new Set(rest.filter((t) => first.ids.has(t.id)).map((t) => t.id));
  for (let changed = true; changed;) {
    changed = false;
    for (const id of early) {
      if (needs(byId.get(id)!).every((x) => sold.has(x) || early.has(x))) continue;
      early.delete(id);
      changed = true;
    }
  }
  return { earlier: rest.filter((t) => early.has(t.id)), unclear: rest.filter((t) => !early.has(t.id)), blocked, first: first.t, last: last.t };
}
