// Импорт выполненных квестов из логов игры (папка Logs в папке Escape from Tarkov).
// Читаем только два вида файлов: application (режим PvP/PvE) и push-notifications
// (сообщения торговцев: тип 10 — квест взят, 11 — провален, 12 — выполнен). Output-лог — отдельно, по кнопке: logDumps.ts.
import type { GameMode, Task } from './api';
import { questEvents, saveQuests, type QuestEvent } from './logQuests';

/** Рейд из application-лога. t — заход в рейд (мс); start — «GameStarted», end — возврат в меню
 *  (первая перезагрузка профиля после рейда); local — PvE-рейд на своём ПК (без shortId сервера).
 *  start/end/local необязательны: в старой истории их нет, а у оборванного лога нет конца. */
export type Raid = { id: string; t: number; map: string; start?: number; end?: number; local?: boolean };
/** at — время (dt, сек) последнего события по каждому квесту из finished/started/failed; taken — когда квест последний раз взяли;
 *  dirs — из каких папок прочитано и отпечаток их файлов на момент чтения (только слежение, logwatch.ts) */
export type LogResult = { mode: GameMode; finished: string[]; started: string[]; failed: string[]; raids: Raid[]; sessions: number; from: number; to: number; at?: Record<string, number>; taken?: Record<string, number>; dirs?: Record<string, string> };

// Рейд в application-логе (строки вида «2026-12-09 21:15:18.435|версия|Info|application|текст»):
// - заход на сервер: «TRACE-NetworkGameCreate profileStatus: … Location: X … shortId: Y»;
// - PvE-рейд на своём ПК (сервера нет, shortId тоже): «[Transit] Flag:Common, RaidId:Z, Count:0, Locations:X -> »;
// - «GameStarted:…» — игрок в рейде; «PrepareSelectedProfileLocally» — первая после рейда, игра вернулась в меню.
// Исход рейда (выжил/погиб) и кто убил игра в логи не пишет — см. raidStats.ts.
const LINE_TIME = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\.\d+\|/;
const NET_RAID = /TRACE-NetworkGameCreate profileStatus:.*?Location: ([\w-]+).*?shortId: (\w+)/;
const LOCAL_RAID = /\[Transit\] Flag:Common, RaidId:\s*(\w+),.*?Locations:\s*([\w-]+)/;

/** Рейды одного application-лога, по порядку */
export function raidsFromApp(txt: string): Raid[] {
  const out: Raid[] = [];
  let open: Raid | null = null;
  for (const line of txt.split('\n')) {
    const tm = LINE_TIME.exec(line);
    if (!tm) continue;
    const net = NET_RAID.exec(line);
    const loc = net ? null : LOCAL_RAID.exec(line);
    if (net || loc) {
      const t = new Date(`${tm[1]}T${tm[2]}`).getTime();
      const r: Raid = net ? { id: net[2], t, map: net[1] } : { id: loc![1], t, map: loc![2], local: true };
      if (out.some((x) => x.id === r.id)) continue;
      out.push(r);
      open = r;
    } else if (open && line.includes('|GameStarted:')) {
      open.start ??= new Date(`${tm[1]}T${tm[2]}`).getTime();
    } else if (open && line.includes('PrepareSelectedProfileLocally')) {
      open.end = new Date(`${tm[1]}T${tm[2]}`).getTime();
      open = null;
    }
  }
  return out;
}

/** Названия локаций из логов игры */
const LOC: Record<string, string> = {
  bigmap: 'Таможня', woods: 'Лес', shoreline: 'Берег', interchange: 'Развязка', rezervbase: 'Резерв',
  laboratory: 'Лаборатория', lighthouse: 'Маяк', tarkovstreets: 'Улицы Таркова', sandbox: 'Эпицентр',
  sandbox_high: 'Эпицентр', factory4_day: 'Завод', factory4_night: 'Завод (ночь)', labyrinth: 'Лабиринт', icebreaker: 'Ледокол', end_of_line: 'Конец пути',
};
export const locName = (id: string) => {
  const low = id.toLowerCase();
  const ev = low.endsWith('_event');
  const base = ev ? low.slice(0, -6) : low;
  const n = LOC[base] || (base.startsWith('factory') ? 'Завод' : base);
  return ev ? `${n} (заражённая)` : n;
};

// ---------- история рейдов: хранится на устройстве ----------
const raidsKey = (mode: GameMode) => `raids:${mode}`;
export function readRaids(mode: GameMode): Raid[] {
  try { return JSON.parse(localStorage.getItem(raidsKey(mode)) || '[]') || []; } catch { return []; }
}
export function saveRaids(mode: GameMode, add: Raid[]) {
  const m: Record<string, Raid> = {};
  for (const r of [...readRaids(mode), ...add]) m[r.id] = r;
  const list = Object.values(m).sort((a, b) => b.t - a.t).slice(0, 500);
  try { localStorage.setItem(raidsKey(mode), JSON.stringify(list)); } catch { /* ignore */ }
  return list.length;
}

// Поиск templateId не выходит за своё сообщение: у сообщения без него иначе взялся бы квест следующего
const EVENT = /"type":\s*(1[0-2]),\s*"dt":\s*(\d+),(?:(?!"type":\s*\d+,\s*"dt":)[\s\S])*?"templateId":\s*"([0-9a-f]{24}) /g;
/** Начало записи лога: «2025-01-08 20:30:00.000|…» (или с часовым поясом «… 20:30:00.000 +03:00|…») */
const RECORD = /^(?=\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d+[^|\n]*\|)/m;
const RECORD_TIME = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\.\d+[^|\n]*\|/;
/** Время записи по часам этого ПК, мс (null — строка без времени) */
export const recordTime = (s: string) => { const m = RECORD_TIME.exec(s); return m && new Date(`${m[1]}T${m[2]}`).getTime(); };

/** «Session mode» из лога: Pve, Regular, у сезонного персонажа — PvpSeason (встречается и Seasonal) */
export const sessionMode = (s: string): GameMode => (/^pve$/i.test(s) ? 'pve' : /season/i.test(s) ? 'pvp-season' : 'regular');

/** Режим игры в момент t (мс). PvP и PvE переключают, не выходя из игры, — тогда «Session mode» в папке несколько.
 *  До первой такой строки — её режим; без времени в строке (null) — действует с начала. */
export function modeTimeline(appText: string[]): (t: number) => GameMode {
  const marks: { t: number; mode: GameMode }[] = [];
  for (const txt of appText) {
    for (const line of txt.split('\n')) {
      const m = /Session mode: ([\w-]+)/.exec(line);
      if (m) marks.push({ t: recordTime(line) ?? 0, mode: sessionMode(m[1]) });
    }
  }
  marks.sort((a, b) => a.t - b.t);
  return (t) => {
    let cur = marks[0]?.mode ?? 'regular';
    for (const m of marks) if (m.t <= t) cur = m.mode;
    return cur;
  };
}

/** Файлы по игровым сессиям: одна сессия — одна папка log_<дата>_<версия>. kinds — какие логи нужны.
 *  pathOf — путь файла относительно выбранной папки (у File из File System Access API нет webkitRelativePath) */
export function bySession(files: File[], kinds: string[], pathOf?: (f: File) => string): Record<string, File[]> {
  const byDir: Record<string, File[]> = {};
  for (const f of files) {
    const name = f.name.toLowerCase();
    if (!kinds.some((k) => name.includes(k))) continue;
    const path = pathOf?.(f) || (f as any).webkitRelativePath || f.name;
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : name.replace(new RegExp(` (${kinds.join('|')}).*$`), '');
    (byDir[dir] ||= []).push(f);
  }
  return byDir;
}

/** pathOf — см. bySession */
export async function parseLogs(files: File[], pathOf?: (f: File) => string): Promise<LogResult[]> {
  const byDir = bySession(files, ['application', 'push-notifications'], pathOf);
  const ev: Record<GameMode, { dt: number; type: number; id: string }[]> = { regular: [], 'pvp-season': [], pve: [] };
  const raids: Record<GameMode, Raid[]> = { regular: [], 'pvp-season': [], pve: [] };
  const sessions: Record<GameMode, number> = { regular: 0, 'pvp-season': 0, pve: 0 };
  const told: Partial<Record<GameMode, QuestEvent[]>> = {};
  for (const list of Object.values(byDir)) {
    const appText: string[] = [];
    for (const f of list) if (f.name.toLowerCase().includes('application')) appText.push(await f.text());
    const modeAt = modeTimeline(appText);
    const used = new Set<GameMode>();
    for (const txt of appText) for (const r of raidsFromApp(txt)) { const m = modeAt(r.t); raids[m].push(r); used.add(m); }
    for (const f of list) if (f.name.toLowerCase().includes('push-notifications')) {
      // Режим сообщения — по времени записи в лог: оно с тех же часов, что «Session mode», а dt — серверное
      for (const rec of (await f.text()).split(RECORD)) {
        const t = recordTime(rec);
        for (const m of rec.matchAll(EVENT)) {
          const mode = modeAt(t ?? Number(m[2]) * 1000);
          ev[mode].push({ type: Number(m[1]), dt: Number(m[2]), id: m[3] });
          used.add(mode);
        }
        // Торговец и награды — для списка квестов вне справочника (logQuests.ts), на отметки не влияет
        for (const e of questEvents(rec)) (told[modeAt(t ?? e.dt * 1000)] ||= []).push(e);
      }
    }
    for (const m of used) sessions[m]++;
  }
  for (const [m, list] of Object.entries(told)) saveQuests(m as GameMode, list);
  const out: LogResult[] = [];
  for (const mode of ['pve', 'pvp-season', 'regular'] as GameMode[]) {
    const list = ev[mode].sort((a, b) => a.dt - b.dt);
    const rs = raids[mode];
    if (!list.length && !rs.length) continue;
    const times = [...list.map((e) => e.dt), ...rs.map((r) => Math.floor(r.t / 1000))];
    const last: Record<string, number> = {};
    const at: Record<string, number> = {};
    const taken: Record<string, number> = {};
    for (const e of list) { last[e.id] = e.type; at[e.id] = e.dt; if (e.type === 10) taken[e.id] = e.dt; }
    const pick = (t: number) => Object.keys(last).filter((id) => last[id] === t);
    out.push({ mode, finished: pick(12), started: pick(10), failed: pick(11), raids: rs, sessions: sessions[mode], from: Math.min(...times), to: Math.max(...times), at, taken });
  }
  return out;
}

/** Требование выполнено только при «выполнен»: «выполнен или провален», «взят или выполнен» этого не доказывают */
export const needsComplete = (status: string[]) => status.length > 0 && status.every((s) => s === 'complete');

/**
 * Что отметить выполненным: квесты, выполненные по логам, и все предыдущие квесты,
 * без которых нельзя было взять выполненные или взятые сейчас.
 *
 * Вывод верен на момент, когда следующий квест ВЗЯЛИ (taken; его нет — время последнего события). Если предыдущий взяли
 * или провалили позже, он сейчас не сдан — не выводим: своё событие в логах надёжнее цепочки. Взяли раньше (в том числе
 * заново после провала) — выводим.
 * openNow — квест сейчас не сдан, но когда его взяли, неизвестно (автоприменение читает только свежие папки): не выводим
 * из следующего квеста, про который тоже неизвестно, когда его взяли.
 */
export function marksFromLogs(r: LogResult, tasks: Task[], openNow?: (id: string) => boolean, own: Pick<LogResult, 'started' | 'failed' | 'at'> = r) {
  const byId: Record<string, Task> = Object.fromEntries(tasks.map((t) => [t.id, t]));
  const done = new Set<string>();
  const inferred = new Set<string>();
  const unsold = new Set([...own.started, ...own.failed]);
  const seen = new Set<string>();
  const walk = (id: string, src: { t: number; sure: boolean }) => {
    for (const q of byId[id]?.reqs || []) {
      if (!needsComplete(q.status) || !byId[q.id] || done.has(q.id) || seen.has(q.id)) continue;
      seen.add(q.id);
      const later = unsold.has(q.id) && (own.at?.[q.id] ?? 0) > src.t;
      if (!later && (src.sure || !openNow?.(q.id))) inferred.add(q.id);
      walk(q.id, src); // то, что было до него, сдано в любом случае: иначе не взяли бы и его
    }
  };
  for (const id of r.finished) if (byId[id]) { done.add(id); }
  // Сначала самые поздние доказательства: первый же проход по предыдущему квесту решает окончательно
  const from = [...r.finished, ...r.started].filter((id) => byId[id]).map((id) => {
    const taken = r.taken?.[id];
    return { id, t: taken ?? r.at?.[id] ?? Infinity, sure: taken != null || !done.has(id) };
  });
  for (const s of from.sort((a, b) => Number(b.sure) - Number(a.sure) || b.t - a.t)) walk(s.id, s);
  return { fromLog: [...done], inferred: [...inferred], unknown: r.finished.filter((id) => !byId[id]).length };
}
