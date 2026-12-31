// Квесты из push-notifications лога игры: разбор сообщений торговцев и квесты, которых нет в справочнике.
//
// Сообщение торговца — JSON после строки «Got notification | ChatMessageReceived»:
//   message.type 10 — квест взят, 11 — провален, 12 — сдан; message.uid — id торговца;
//   message.templateId — «<id квеста> description|failMessageText|successMessageText» (в старых логах с « 0» в конце);
//   message.items.data[] — награды (_tpl, upd.StackObjectsCount), верхний уровень лежит в items.stash.
// Квестом считаем только такой templateId. Остальное — не квесты: «<id> 0» (выдачи Рефа, БТР и т. п.),
// «<id> successMessageText <торговец> 0» (ежедневки и еженедельки).
//
// Квесты, которых нет в tarkov.dev (ивенты, новый патч), parseLogs сохраняет на это устройство по режиму —
// их показывает блок components/LogQuests.tsx. В прогресс они не попадают: отмечать нечего.
import { useMemo, useSyncExternalStore } from 'react';
import type { GameMode } from './api';
import { json, readKey, writeKey, K } from './storage';

export type QuestStatus = 'taken' | 'failed' | 'done';
export type Reward = { tpl: string; count: number };
/** Одно сообщение о квесте; dt — секунды, trader — id торговца */
export type QuestEvent = { id: string; type: 10 | 11 | 12; dt: number; trader?: string; rewards: Reward[] };
/** Последнее известное состояние квеста по логам */
export type LogQuest = { id: string; status: QuestStatus; dt: number; trader?: string; rewards: Reward[] };

export const STATUS: Record<10 | 11 | 12, QuestStatus> = { 10: 'taken', 11: 'failed', 12: 'done' };
export const STATUS_TEXT: Record<QuestStatus, string> = { taken: 'взят', failed: 'провален', done: 'сдан' };

export const ROUBLES = '5449016a4bdc2d6f028b456f';
export const DOLLARS = '5696686a4bdc2da3298b456a';
export const EUROS = '569668774bdc2da2298b4568';

const QUEST_TPL = /^([0-9a-f]{24}) (?:description|startedMessageText|successMessageText|failMessageText)(?: 0)?$/;

/** id квеста из templateId или null — сообщение не о квесте */
export function questIdOf(templateId: unknown): string | null {
  if (typeof templateId !== 'string') return null;
  return QUEST_TPL.exec(templateId.trim())?.[1] ?? null;
}

/** Конец JSON-объекта, начатого в s (учитываем строки и экранирование); -1 — объект не закрыт */
function closeOf(t: string, s: number) {
  let depth = 0;
  let str = false;
  for (let j = s; j < t.length; j++) {
    const c = t[j];
    if (str) {
      if (c === '\\') j++;
      else if (c === '"') str = false;
    } else if (c === '"') str = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return j;
  }
  return -1;
}

/** JSON-объекты лога: начинаются с «{» в начале строки. Битые и недописанные пропускаем. */
export function jsonBlocks(txt: string): unknown[] {
  const out: unknown[] = [];
  let i = 0;
  while (i < txt.length) {
    const s = txt.indexOf('{', i);
    if (s < 0) break;
    let k = s - 1;
    while (k >= 0 && (txt[k] === ' ' || txt[k] === '\t')) k--;
    if (k >= 0 && txt[k] !== '\n') { i = s + 1; continue; }
    const e = closeOf(txt, s);
    if (e < 0) { i = s + 1; continue; }
    try { out.push(JSON.parse(txt.slice(s, e + 1))); i = e + 1; } catch { i = s + 1; }
  }
  return out;
}

/** Награды сообщения: только верхний уровень (обвес оружия не считаем), одинаковые предметы — суммой */
export function rewardsOf(items: any): Reward[] {
  const data: any[] = Array.isArray(items?.data) ? items.data : [];
  const top = data.filter((x) => x && typeof x._tpl === 'string' && (!items.stash || x.parentId === items.stash));
  const sum = new Map<string, number>();
  for (const x of top) {
    const n = Number(x.upd?.StackObjectsCount);
    sum.set(x._tpl, (sum.get(x._tpl) || 0) + (Number.isFinite(n) && n > 0 ? n : 1));
  }
  return [...sum].map(([tpl, count]) => ({ tpl, count }));
}

/** Сообщения о квестах в тексте push-notifications лога, по порядку */
export function questEvents(txt: string): QuestEvent[] {
  const out: QuestEvent[] = [];
  for (const b of jsonBlocks(txt)) {
    const m = (b as any)?.message ?? b;
    const type = Number(m?.type);
    const dt = Number(m?.dt);
    if ((type !== 10 && type !== 11 && type !== 12) || !Number.isFinite(dt)) continue;
    const id = questIdOf(m.templateId);
    if (!id) continue;
    const trader = typeof m.uid === 'string' && /^[0-9a-f]{24}$/.test(m.uid) ? m.uid : undefined;
    out.push({ id, type, dt, trader, rewards: rewardsOf(m.items) });
  }
  return out;
}

const MAX = 400;

/** Добавить события к сохранённому: состояние — по самому позднему событию, награды — последние непустые */
export function mergeQuests(prev: Record<string, LogQuest>, events: QuestEvent[]): Record<string, LogQuest> {
  const out: Record<string, LogQuest> = { ...prev };
  for (const e of [...events].sort((a, b) => a.dt - b.dt)) {
    const was = out[e.id];
    if (was && was.dt > e.dt) {
      if (!was.rewards.length && e.rewards.length) out[e.id] = { ...was, rewards: e.rewards };
      if (!was.trader && e.trader) out[e.id] = { ...out[e.id], trader: e.trader };
      continue;
    }
    out[e.id] = {
      id: e.id, status: STATUS[e.type], dt: e.dt,
      trader: e.trader || was?.trader,
      rewards: e.rewards.length ? e.rewards : was?.rewards || [],
    };
  }
  const list = Object.values(out);
  if (list.length <= MAX) return out;
  return Object.fromEntries(list.sort((a, b) => b.dt - a.dt).slice(0, MAX).map((q) => [q.id, q]));
}

/** Квесты, которых нет в справочнике (known), — новые сверху */
export function unknownQuests(all: Record<string, LogQuest>, known: (id: string) => boolean): LogQuest[] {
  return Object.values(all).filter((q) => !known(q.id)).sort((a, b) => b.dt - a.dt);
}

/** Опознанные вручную квесты, которых нет в tarkov.dev */
export const GUESS: Record<string, { name: string; note?: string }> = {
  '6a8b8266f47489e5720a63b7': { name: '«Pay the Fare!»', note: 'вероятно; патч 1.1.5.0, награда «Судак-тудак»' },
  '6a880acc9216d0f5aa078305': { name: 'цепочка «К свету» (To the Light)', note: 'вероятно' },
};

export const questTitle = (id: string) => GUESS[id]?.name || 'Неизвестный квест';

// ---------- хранение на устройстве (по режиму) ----------

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const ls = (): Store | null => { try { return window.localStorage; } catch { return null; } };
const isQuest = (q: any) => !!q && typeof q.id === 'string' && q.status in STATUS_TEXT && Number.isFinite(q.dt)
  && Array.isArray(q.rewards) && q.rewards.every((r: any) => typeof r?.tpl === 'string' && Number.isFinite(r.count));
const isQuests = (x: unknown): x is Record<string, LogQuest> => !!x && typeof x === 'object' && !Array.isArray(x) && Object.values(x).every(isQuest);
const key = (mode: GameMode) => K.logQuests + mode;

export const readQuests = (mode: GameMode, store: Store | null = ls()) => readKey<Record<string, LogQuest>>(store, key(mode), {}, json(isQuests));

let version = 0;
const subs = new Set<() => void>();

/** Сохранить события режима (вызывает parseLogs) */
export function saveQuests(mode: GameMode, events: QuestEvent[], store: Store | null = ls()) {
  if (!events.length) return;
  writeKey<Record<string, LogQuest>>(store, key(mode), mergeQuests(readQuests(mode, store), events), {}, json(isQuests));
  version++;
  subs.forEach((f) => f());
}

/** Забыть квесты из логов на этом устройстве («Отключить» слежение) */
export function clearQuests(store: Store | null = ls()) {
  for (const m of ['pve', 'pvp-season', 'regular'] as GameMode[]) writeKey<Record<string, LogQuest>>(store, key(m), {}, {}, json(isQuests));
  version++;
  subs.forEach((f) => f());
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const snap = () => version;

/** Все квесты режима из логов; перечитывается после каждого разбора логов */
export function useLogQuests(mode: GameMode): Record<string, LogQuest> {
  const v = useSyncExternalStore(subscribe, snap, snap);
  return useMemo(() => readQuests(mode), [v, mode]);
}
