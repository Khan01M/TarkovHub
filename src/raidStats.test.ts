import { describe, expect, it } from 'vitest';
import { parseLogs, raidsFromApp, type Raid } from './logimport';
import { fmtDuration, MAX_RAID_MS, plural, raidStats, raidTime } from './raidStats';

// Обезличенные строки application-лога (формат патча 1.3.5): id профиля, аккаунта и адреса заменены
const V = '1.3.5.1.48982';
const line = (time: string, text: string, level = 'Info') => `2026-12-04 ${time}.100|${V}|${level}|application|${text}`;
const net = (time: string, loc: string, shortId: string) =>
  line(time, `TRACE-NetworkGameCreate profileStatus: 'Profileid: aaaa, Status: Busy, RaidMode: Online, Ip: 0.0.0.0, Port: 17000, Location: ${loc}, Sid: s1, GameMode: deathmatch, shortId: ${shortId}'`, 'Debug');
const local = (time: string, loc: string, raidId: string) => line(time, `[Transit] Flag:Common, RaidId:${raidId}, Count:0, Locations:${loc} -> `);
const started = (time: string) => line(time, 'GameStarted:46.93(0) real:60.04(0) diff:13.11');
const menu = (time: string) => line(time, 'PrepareSelectedProfileLocally ProfileId:aaaa AccountId:0');

const at = (time: string) => new Date(`2026-12-04T${time}`).getTime();

describe('raidsFromApp — рейды из application-лога', () => {
  it('PvE на своём ПК и на сервере: карта, начало, время в рейде', () => {
    const txt = [
      line('00:08:38', 'Session mode: Pve'),
      menu('00:56:44'), // вход в игру, рейда ещё нет — не конец
      local('01:07:21', 'bigmap', '69ab01'),
      started('01:07:56'),
      menu('01:10:41'), menu('01:10:42'), // после рейда профиль грузится 2–3 раза — берём первый
      net('01:13:34', 'Woods', 'MZKCFV'),
      started('01:14:58'),
      menu('01:40:40'),
      '',
    ].join('\n');
    const r = raidsFromApp(txt);
    expect(r).toEqual([
      { id: '69ab01', t: at('01:07:21'), map: 'bigmap', local: true, start: at('01:07:56'), end: at('01:10:41') },
      { id: 'MZKCFV', t: at('01:13:34'), map: 'Woods', start: at('01:14:58'), end: at('01:40:40') },
    ]);
  });

  it('оборванный лог: рейд без конца; повтор строки сервера — один рейд', () => {
    const r = raidsFromApp([net('02:00:00', 'Lighthouse', 'AB12'), net('02:00:05', 'Lighthouse', 'AB12'), started('02:01:00')].join('\n'));
    expect(r).toHaveLength(1);
    expect(r[0].end).toBeUndefined();
    expect(raidTime(r[0])).toBeNull();
  });

  it('новый рейд без конца предыдущего — конец достаётся новому', () => {
    const r = raidsFromApp([local('03:00:00', 'factory4_day', 'r1'), local('03:30:00', 'Shoreline', 'r2'), started('03:30:20'), menu('03:50:20')].join('\n'));
    expect(r.map((x) => [x.id, x.end != null])).toEqual([['r1', false], ['r2', true]]);
  });

  it('parseLogs кладёт PvE-рейды с ПК в историю режима', async () => {
    const f = new File([[line('00:08:38', 'Session mode: Pve'), local('01:07:21', 'bigmap', 'r1'), started('01:07:56'), menu('01:30:00'), ''].join('\n')],
      `2026.12.04_0-08-22_${V} application_000.log`);
    Object.defineProperty(f, 'webkitRelativePath', { value: `Logs/log_2026.12.04_0-08-22_${V}/${f.name}` });
    const [res] = await parseLogs([f]);
    expect(res.mode).toBe('pve');
    expect(res.raids.map((x) => [x.id, x.local, raidTime(x)])).toEqual([['r1', true, at('01:30:00') - at('01:07:56')]]);
    expect(res.sessions).toBe(1);
  });
});

describe('raidStats', () => {
  const now = new Date('2026-12-10T15:00:00').getTime();
  const r = (id: string, when: string, map: string, mins?: number, extra: Partial<Raid> = {}): Raid => {
    const t = new Date(when).getTime();
    return { id, t, map, ...(mins != null ? { start: t + 60000, end: t + 60000 + mins * 60000 } : {}), ...extra };
  };
  const raids = [
    r('a', '2026-12-10T12:00:00', 'bigmap', 30),
    r('b', '2026-12-09T20:00:00', 'bigmap', 10, { local: true }),
    r('c', '2026-12-08T21:00:00', 'Woods', 20),
    r('d', '2026-12-01T21:00:00', 'Woods'), // старая запись без времени, за пределами недели
  ];

  it('итоги: всего, неделя, сегодня, время', () => {
    const s = raidStats(raids, now);
    expect(s.total).toBe(4);
    expect(s.week).toBe(3);
    expect(s.today).toBe(1);
    expect(s.timed).toBe(3);
    expect(s.totalMs).toBe(60 * 60000);
    expect(s.avgMs).toBe(20 * 60000);
    expect(s.longest?.raid.id).toBe('a');
    expect(s.local).toBe(1);
    expect(s.last?.id).toBe('a');
  });

  it('по картам: больше рейдов — выше (поровну — по алфавиту), время только у известных', () => {
    const s = raidStats(raids, now);
    expect(s.byMap.map((m) => [m.map, m.n, m.timed, m.timeMs / 60000])).toEqual([['bigmap', 2, 2, 40], ['Woods', 2, 1, 20]]);
    expect(raidStats([...raids, r('e', '2026-12-10T13:00:00', 'Woods')], now).byMap[0].map).toBe('Woods');
  });

  it('дни: 7 столбиков по сегодня, серия дней подряд и дней всего', () => {
    const s = raidStats(raids, now);
    expect(s.days).toHaveLength(7);
    expect(s.days.map((d) => d.n)).toEqual([0, 0, 0, 0, 1, 1, 1]);
    expect(s.dayStreak).toBe(3);
    expect(s.playDays).toBe(4);
  });

  it('серия считается и от вчера, если сегодня ещё не играл; пусто — нули', () => {
    expect(raidStats(raids.slice(1), now).dayStreak).toBe(2);
    expect(raidStats([r('x', '2026-12-07T10:00:00', 'bigmap')], now).dayStreak).toBe(0);
    const e = raidStats([], now);
    expect([e.total, e.week, e.timed, e.avgMs, e.longest, e.last]).toEqual([0, 0, 0, 0, null, null]);
  });

  it('время в рейде: нужен и старт, и конец; невозможное отбрасываем', () => {
    expect(raidTime({ id: '1', t: 0, map: 'm', end: 5000 })).toBeNull();
    expect(raidTime({ id: '1', t: 0, map: 'm', start: 5000, end: 1000 })).toBeNull();
    expect(raidTime({ id: '1', t: 0, map: 'm', start: 0, end: MAX_RAID_MS + 1 })).toBeNull();
    expect(raidTime({ id: '1', t: 0, map: 'm', start: 0, end: 90000 })).toBe(90000);
  });

  it('подписи: длительность и склонение', () => {
    expect(fmtDuration(20000)).toBe('<1 мин');
    expect(fmtDuration(7 * 60000)).toBe('7 мин');
    expect(fmtDuration(65 * 60000)).toBe('1 ч 05 мин');
    expect([1, 2, 5, 11, 21, 22, 112].map((n) => plural(n, 'рейд', 'рейда', 'рейдов'))).toEqual(['рейд', 'рейда', 'рейдов', 'рейдов', 'рейд', 'рейда', 'рейдов']);
  });
});
