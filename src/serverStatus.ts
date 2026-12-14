// Статус серверов игры: публичный JSON https://json.tarkov.dev/status (CORS открыт, режима в пути нет).
// Реально встречались значения: status 0 / statusCode "OK" и statusCode "Updating" (в messages).
// Issues и Unstable — из описания статусов BSG/tarkov.dev, вживую не видел; всё прочее — нейтрально.
export type Tone = 'ok' | 'warn' | 'bad' | 'maint' | 'unknown';
export type Service = { name: string; tone: Tone; label: string };
export type ServerStatusData = { general: { tone: Tone; label: string; message: string; since?: string }; services: Service[] };

const URL = 'https://json.tarkov.dev/status';
export const POLL_MS = 2.5 * 60 * 1000;

const LABEL: Record<Tone, string> = {
  ok: 'Всё работает', warn: 'Частичные проблемы', bad: 'Сбой', maint: 'Техработы', unknown: 'Статус неизвестен',
};

const SERVICE_RU: Record<string, string> = {
  Website: 'Сайт', Forum: 'Форум', Authentication: 'Авторизация', Launcher: 'Лаунчер',
  'Group lobby': 'Групповое лобби', Trading: 'Торговля', Matchmaking: 'Подбор рейда',
  'Friends and msg': 'Друзья и сообщения', 'Inventory operations': 'Операции с инвентарём',
};

/** Состояние по statusCode (приоритет) или числу status */
export function toneOf(statusCode?: unknown, status?: unknown): Tone {
  const c = typeof statusCode === 'string' ? statusCode.toLowerCase() : '';
  if (c === 'ok') return 'ok';
  if (c === 'updating') return 'maint';
  if (c === 'unstable') return 'warn';
  if (c === 'issues') return 'bad';
  if (c) return 'unknown';
  return status === 0 ? 'ok' : status === 1 ? 'maint' : status === 2 ? 'bad' : status === 3 ? 'warn' : 'unknown';
}

export const serviceName = (n: string) => SERVICE_RU[n] ?? n;

export function parseStatus(json: any): ServerStatusData | null {
  const d = json?.data;
  const g = d?.generalStatus;
  if (!g || typeof g !== 'object') return null;
  const tone = toneOf(g.statusCode, g.status);
  const services: Service[] = (Array.isArray(d.currentStatuses) ? d.currentStatuses : [])
    .filter((s: any) => s && typeof s.name === 'string' && s.name !== 'Global') // «Global» дублирует общий статус
    .map((s: any) => { const t = toneOf(s.statusCode, s.status); return { name: serviceName(s.name), tone: t, label: LABEL[t] }; });
  // Начало текущего сбоя — самое свежее нерешённое сообщение BSG (без solveTime)
  let since: string | undefined;
  if (tone !== 'ok') for (const m of Array.isArray(d.messages) ? d.messages : []) {
    if (!m || m.solveTime || typeof m.time !== 'string' || isNaN(Date.parse(m.time))) continue;
    if (!since || Date.parse(m.time) > Date.parse(since)) since = m.time;
  }
  const msg = typeof g.message === 'string' ? g.message : '';
  return { general: { tone, label: LABEL[tone], message: msg, ...(since ? { since } : {}) }, services };
}

export async function fetchServerStatus(): Promise<ServerStatusData | null> {
  const r = await fetch(URL, { headers: { Accept: 'application/json' }, cache: 'no-cache' });
  if (!r.ok) throw new Error(`Сервер ответил ${r.status}`);
  // Без сети service worker отдаёт сохранённую копию с X-TH-Cache: 1 (public/sw.js) — старый статус как текущий
  // не показываем: ошибка → компонент пишет «нет данных»
  if (r.headers.get('X-TH-Cache') === '1') throw new Error('Нет сети: статус серверов неизвестен');
  return parseStatus(await r.json());
}

/** «с 13 дек., 22:08 (19 ч)» — по местному времени */
export function sinceText(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  const d = new Date(t);
  const when = d.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const h = Math.floor((now - t) / 3600000);
  const dur = h >= 48 ? `${Math.floor(h / 24)} дн.` : h >= 1 ? `${h} ч` : `${Math.max(1, Math.floor((now - t) / 60000))} мин`;
  return `с ${when} (${dur})`;
}
