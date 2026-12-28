import { useMemo } from 'react';
import PageHeader from '../components/PageHeader';
import RefEmpty from '../components/RefEmpty';
import { useNews, useNow, Left, Progress, Draft, STATE_LABEL } from '../components/NewsEvents';
import { KIND_LABEL, countdown, fmtDate, relDay, sortEvents, sortPatches, sortUpcoming, type NewsEvent, type EventState } from '../news';

const MODE_LABEL = { pvp: 'PvP', season: 'Сезон', pve: 'PvE' } as const;
const Source = ({ href }: { href?: string }) =>
  (href ? <a className="news-src" href={href} target="_blank" rel="noreferrer">Источник <span aria-hidden="true">↗</span></a> : null);

function When({ e, now }: { e: NewsEvent & { state: EventState; ms: number }; now: number }) {
  if (e.state === 'live') return <><span className="news-dot" aria-hidden="true" />Идёт · <Left e={e} now={now} ms={e.ms} /></>;
  if (e.state === 'soon') return <>Начало {relDay(e.start, now)} · через <b className="r6-num">{countdown(e.ms)}</b></>;
  return <>Закончился {relDay(e.end ?? e.start, now)}</>;
}

export default function News() {
  const { data } = useNews();
  const now = useNow();
  const events = useMemo(() => (data ? sortEvents(data.events, now) : []), [data, now]);
  const patches = useMemo(() => (data ? sortPatches(data.patches) : []), [data]);
  const upcoming = useMemo(() => (data ? sortUpcoming(data.upcoming, now) : []), [data, now]);
  const live = events.filter((e) => e.state === 'live').length;
  const soon = events.filter((e) => e.state === 'soon').length;
  const empty = !events.length && !patches.length && !upcoming.length;
  const updated = data?.updated ? Date.parse(data.updated) : NaN;

  return (
    <section className="news-page">
      <PageHeader route="news" sub="Ивенты, обновления и анонсы. Время — по часам вашего устройства."
        meta={[live > 0 && `Идёт: ${live}`, soon > 0 && `Скоро: ${soon}`, patches.length > 0 && `Последний патч: ${fmtDate(patches[0].date, now)}`]} />
      {empty && (
        <RefEmpty text="Пока новостей нет"
          hint="Список ведём вручную и обновляем, когда выходит патч или стартует ивент. Загляните позже." />
      )}

      {events.length > 0 && (
        <>
          <h2 className="news-h">Ивенты <span className="muted small">идущие сверху, закончившиеся — 14 дней</span></h2>
          <div className="news-list r6-reveal">
            {events.map((e) => (
              <article key={e.id} className={`card news-card is-${e.state}`}>
                <div className="news-card-top">
                  <span className={`r6-stamp news-state is-${e.state}`}>{STATE_LABEL[e.state]}</span>
                  <span className="news-kind">{KIND_LABEL[e.kind]}</span>
                  {e.modes.map((m) => <span key={m} className="news-mode">{MODE_LABEL[m]}</span>)}
                  <Draft on={e.draft} />
                </div>
                <h3 className="news-title">{e.title}</h3>
                <div className="news-when"><When e={e} now={now} /></div>
                {e.state === 'live' && <Progress e={e} now={now} />}
                <div className="news-dates r6-num">
                  {fmtDate(e.start, now, !e.allDay)} — {e.end !== null ? fmtDate(e.end, now, !e.allDay) : 'конец не объявлен'}
                </div>
                {e.summary && <p className="news-sum">{e.summary}</p>}
                <Source href={e.source} />
              </article>
            ))}
          </div>
        </>
      )}

      {patches.length > 0 && (
        <>
          <h2 className="news-h">Обновления</h2>
          <div className="news-list r6-reveal">
            {patches.map((p) => (
              <article key={`${p.version}:${p.date}`} className="card news-card is-patch">
                <div className="news-card-top">
                  <span className="news-kind">Патч</span>
                  <span className="news-ver r6-num">{p.version}</span>
                  <span className="news-dates r6-num">{fmtDate(p.date, now)} · {relDay(p.date, now)}</span>
                  <Draft on={p.draft} />
                </div>
                {p.title && <h3 className="news-title">{p.title}</h3>}
                {p.summary && <p className="news-sum">{p.summary}</p>}
                <Source href={p.source} />
              </article>
            ))}
          </div>
        </>
      )}

      {upcoming.length > 0 && (
        <>
          <h2 className="news-h">Анонсы и слухи</h2>
          <div className="news-list r6-reveal">
            {upcoming.map((u) => (
              <article key={`${u.title}:${u.date}`} className="card news-card is-upcoming">
                <div className="news-card-top">
                  {u.unverified && <span className="r6-stamp news-state is-rumor" title="Дата не подтверждена первоисточником">Анонс</span>}
                  <span className="news-kind">{u.date !== null ? fmtDate(u.date, now) : 'Дата не объявлена'}</span>
                  {u.date !== null && <span className="news-dates">{relDay(u.date, now)}</span>}
                  <Draft on={u.draft} />
                </div>
                <h3 className="news-title">{u.title}</h3>
                {u.note && <p className="news-sum">{u.note}</p>}
                <Source href={u.source} />
              </article>
            ))}
          </div>
        </>
      )}

      {!empty && (
        <p className="muted small news-foot">
          {!Number.isNaN(updated) && <>Список обновлён {fmtDate(updated, now)}. </>}
          Пересказ своими словами; подробности и точное время — по ссылкам на источники.
        </p>
      )}
    </section>
  );
}
