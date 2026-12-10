import { useEffect, useMemo, useState } from 'react';
import bundled from '../../public/news.json';
import {
  cleanNews, countdown, eventProgress, fmtDate, relDay, sortEvents, sortPatches, sortUpcoming, type NewsEvent, type NewsFile, type EventState,
} from '../news';

// Список новостей живёт в public/news.json, как промокоды: сайт берёт свой файл, EXE и APK — с сайта.
// Без сети или при ошибке остаётся копия, встроенная при сборке.
const LIVE_URL = 'https://khan01m.github.io/TarkovHub/news.json';
const REFETCH = 10 * 60_000;

const initial = cleanNews(bundled);
let cache: { data: NewsFile | null; at: number; live: boolean } = { data: initial, at: 0, live: false };
let inflight: Promise<void> | null = null;
const subs = new Set<() => void>();

function refresh() {
  if (inflight || Date.now() - cache.at < REFETCH) return;
  const url = location.hostname.endsWith('github.io') ? './news.json' : LIVE_URL;
  inflight = fetch(url, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((d: unknown) => {
      const clean = cleanNews(d);
      // Пришёл мусор — остаёмся на том, что есть
      if (clean) cache = { data: clean, at: Date.now(), live: true };
      else cache = { ...cache, at: Date.now() };
    })
    .catch(() => { cache = { ...cache, at: Date.now() }; })
    .finally(() => { inflight = null; subs.forEach((f) => f()); });
}

/** Новости: сразу встроенная копия, следом — свежая с сайта (не чаще раза в 10 минут на все блоки) */
export function useNews(): { data: NewsFile | null; live: boolean } {
  const [, setTick] = useState(0);
  useEffect(() => {
    const f = () => setTick((t) => t + 1);
    subs.add(f);
    refresh();
    return () => { subs.delete(f); };
  }, []);
  return { data: cache.data, live: cache.live };
}

/** Текущее время, обновляется в начале каждой минуты — для обратного отсчёта */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let iv: ReturnType<typeof setInterval> | undefined;
    const t = setTimeout(() => {
      setNow(Date.now());
      iv = setInterval(() => setNow(Date.now()), 60_000);
    }, 60_000 - (Date.now() % 60_000) + 50);
    return () => { clearTimeout(t); if (iv) clearInterval(iv); };
  }, []);
  return now;
}

/** Сколько осталось: «ещё 3 д 4 ч»; ключ по тексту — при смене цифры коротко подсвечиваются */
export function Left({ e, now, ms }: { e: NewsEvent; now: number; ms: number }) {
  if (ms === Infinity) return <span className="news-left">конец не объявлен</span>;
  const t = countdown(ms);
  return <span className="news-left" title={`До ${fmtDate(e.end!, now, !e.allDay)}${e.allDay ? ' включительно' : ''}`}>ещё <b key={t} className="news-count r6-num">{t}</b></span>;
}

/** Полоса «сколько ивента уже прошло» */
export function Progress({ e, now }: { e: NewsEvent; now: number }) {
  const p = eventProgress(e, now);
  if (p === null) return null;
  return (
    <span className="news-bar" role="img" aria-label={`Прошло ${Math.round(p * 100)}% ивента`}>
      <i style={{ transform: `scaleX(${Math.max(0.02, p).toFixed(3)})` }} />
    </span>
  );
}

export const Draft = ({ on }: { on?: boolean }) => (on ? <span className="news-draft" title="Запись-заглушка: данные ещё не подставлены">черновик</span> : null);

/** Блок на Главной: что идёт сейчас, что скоро, последний патч. Нечего показать — блока нет. */
export default function NewsEvents() {
  const { data } = useNews();
  const now = useNow();
  const events = useMemo(() => (data ? sortEvents(data.events, now) : []), [data, now]);
  const patch = useMemo(() => (data ? sortPatches(data.patches)[0] : undefined), [data]);
  const next = useMemo(() => (data ? sortUpcoming(data.upcoming, now)[0] : undefined), [data, now]);
  const live = events.filter((e) => e.state === 'live');
  const soon = events.find((e) => e.state === 'soon');
  const main = live[0];
  if (!main && !soon && !patch && !next) return null;

  return (
    <section className="card news-home" aria-labelledby="news-home-h">
      <div className="news-home-head">
        <h2 id="news-home-h">Новости и ивенты</h2>
        <a className="news-all" href="#/news">Все новости <span aria-hidden="true">→</span></a>
      </div>
      <div className="news-home-body r6-reveal">
        {main && (
          <a className="news-live" href="#/news">
            <span className="news-live-cap"><span className="news-dot" aria-hidden="true" />Сейчас идёт<Draft on={main.draft} /></span>
            <span className="news-live-title">{main.title}</span>
            <Left e={main} now={now} ms={main.ms} />
            <Progress e={main} now={now} />
            {live.length > 1 && <span className="news-more">и ещё {live.length - 1} — в списке</span>}
          </a>
        )}
        {soon && (
          <a className="news-row" href="#/news">
            <span className="news-tag">Скоро</span>
            <span className="news-row-title">{soon.title}<Draft on={soon.draft} /></span>
            <span className="news-row-when r6-num">{relDay(soon.start, now)} · {fmtDate(soon.start, now)}</span>
          </a>
        )}
        {next && (
          <a className="news-row" href="#/news">
            <span className="news-tag">Анонс</span>
            <span className="news-row-title">{next.title}<Draft on={next.draft} /></span>
            <span className="news-row-when r6-num">{next.date !== null ? `${relDay(next.date, now)} · ${fmtDate(next.date, now)}` : 'дата не объявлена'}</span>
          </a>
        )}
        {patch && (
          <a className="news-row" href="#/news">
            <span className="news-tag">Патч</span>
            <span className="news-row-title">{patch.title || patch.version}{patch.title && <span className="news-ver"> {patch.version}</span>}<Draft on={patch.draft} /></span>
            <span className="news-row-when r6-num">{fmtDate(patch.date, now)}</span>
          </a>
        )}
      </div>
    </section>
  );
}

export const STATE_LABEL: Record<EventState, string> = { live: 'Идёт', soon: 'Скоро', past: 'Закончился' };
