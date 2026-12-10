import { useEffect, useMemo, useState } from 'react';
import { GUIDES } from '../guides';
import type { Guide, Block } from '../guides';
import { Search, norm, safeUrl } from '../ui';
import RefEmpty from '../components/RefEmpty';
import ResetFilters from '../components/ResetFilters';
import PageHeader, { plural } from '../components/PageHeader';
import { useSession, saveScroll, takeScroll, useRestoreScroll, K } from '../storage';
import { byDateDesc, guideDate, sameTag } from '../viewState';

// Наверху: для новичков, потом актуальное (патч, сезон, ивент)
const TOP = ['Новичкам', 'Патчи', 'Сезон', 'Ивент'];
const rank = (t: string) => (TOP.includes(t) ? TOP.indexOf(t) : TOP.length);
const TAGS = Array.from(new Set(GUIDES.map((x) => x.tag)));
// Гайды одного тега идут подряд, внутри тега — новые выше
const byTagThenDate = (a: Guide, b: Guide) =>
  rank(a.tag) - rank(b.tag) || TAGS.indexOf(a.tag) - TAGS.indexOf(b.tag) || byDateDesc(a.date, b.date);
const SCROLL_ID = 'guides';

// Текст для поиска: только то, что видит читатель (без имён полей и адресов ссылок)
const searchText = (g: Guide) => norm([g.title, g.summary, ...g.blocks.flatMap((b) =>
  [b.h, b.p, b.tip, b.warn, ...(b.list || []), ...(b.links || []).map(([t]) => t),
    b.choice?.q, ...(b.choice?.options || []).flatMap((o) => [o.a, o.to, o.note]), b.spoiler?.title, ...(b.spoiler?.list || [])])].filter(Boolean).join(' '));
const SEARCH = new Map(GUIDES.map((g) => [g.id, searchText(g)]));

export default function Guides() {
  const fromHash = () => location.hash.split('/')[2] || '';
  const [id, setId] = useState(fromHash);
  useEffect(() => { const f = () => setId(fromHash()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  // Открыли гайд — с начала статьи; при возврате к списку прокрутку восстанавливает GuideList
  useEffect(() => { if (id) window.scrollTo(0, 0); }, [id]);
  // Ушли из раздела прямо из гайда — сохранённая прокрутка списка больше не нужна
  useEffect(() => () => { takeScroll(SCROLL_ID); }, []);
  // Гайды о сюжете переехали в раздел «Сюжет»
  useEffect(() => { if (id === 'story' || id === 'story-branches') location.replace('#/story'); }, [id]);
  const g = GUIDES.find((x) => x.id === id);
  return g ? <GuideView g={g} /> : <GuideList />;
}

/** Блоки гайда — общий вид для гайдов и раздела «Сюжет» */
export function GuideBlocks({ blocks }: { blocks: Block[] }) {
  return <>{blocks.map((b, i) =>
        b.h ? <h3 key={i}>{b.h}</h3> :
        b.p ? <p key={i}>{b.p}</p> :
        b.list ? <ul key={i}>{b.list.map((l, j) => <li key={j}>{l}</li>)}</ul> :
        b.tip ? <div key={i} className="tip">💡 {b.tip}</div> :
        b.warn ? <div key={i} className="tip warn">⚠️ {b.warn}</div> :
        b.choice ? (
          <div key={i} className="g-choice">
            <div className="g-choice-q">{b.choice.q}</div>
            <div className="g-choice-opts">
              {b.choice.options.map((o, j) => (
                <div key={j} className="g-choice-opt">
                  <div><b>{o.a}</b> <span className="g-choice-to">→ {o.to}</span></div>
                  {o.note && <div className="muted small">{o.note}</div>}
                </div>
              ))}
            </div>
          </div>
        ) :
        b.spoiler ? (
          <details key={i} className="g-spoiler">
            <summary>{b.spoiler.title}</summary>
            <ul>{b.spoiler.list.map((l, j) => <li key={j}>{l}</li>)}</ul>
          </details>
        ) :
        b.links ? (
          <ul key={i} className="guide-links">
            {b.links.map(([t, u], j) => safeUrl(u) ? <li key={j}><a className="link" href={safeUrl(u)} target="_blank" rel="noreferrer">{t} ↗</a></li> : null)}
          </ul>
        ) : null)}</>;
}

function GuideView({ g }: { g: Guide }) {
  const more = sameTag(GUIDES, g, 3);
  return (
    <article className="guide r6s-guide">
      <PageHeader route="guides" back={{ href: '#/guides', label: 'Все гайды' }} title={g.title}
        meta={[<b className="accent">{g.tag}</b>, g.date ? `Обновлено: ${guideDate(g.date)}` : null]} />
      <GuideBlocks blocks={g.blocks} />
      <nav className="r3-guide-foot" aria-label="Другие гайды">
        {more.length > 0 && (
          <>
            <h3>Ещё в теге «{g.tag}»</h3>
            <ul className="r3-guide-more">
              {more.map((x) => (
                <li key={x.id}><a className="link" href={`#/guides/${x.id}`}>{x.title}</a>{x.date && <span className="muted small"> · {guideDate(x.date)}</span>}</li>
              ))}
            </ul>
          </>
        )}
        <a className="link r3-guide-back" href="#/guides">← Все гайды</a>
      </nav>
    </article>
  );
}

function GuideList() {
  const [tagRaw, setTag] = useSession(K.guides.tag, '');
  const [q, setQ] = useSession(K.guides.q, '');
  const tag = TAGS.includes(tagRaw) ? tagRaw : ''; // тег мог пропасть из данных — не прячем весь список
  const list = useMemo(() => {
    const nq = norm(q);
    return GUIDES.filter((x) => (!tag || x.tag === tag) && (!nq || SEARCH.get(x.id)!.includes(nq))).sort(byTagThenDate);
  }, [tag, q]);
  useRestoreScroll(SCROLL_ID, true);
  const reset = () => { setQ(''); setTag(''); };
  const starter = GUIDES.find((x) => x.id === 'start');

  return (
    <section className="ref-page r6s-guides">
      <PageHeader route="guides" sub="Разборы механик, карт, ивентов и сезона. Только начинаете — откройте «Первые рейды»."
        actions={starter ? <a className="btn r6s-starter" href={`#/guides/${starter.id}`} onClick={() => saveScroll(SCROLL_ID)}>Первые рейды</a> : undefined}
        meta={[<><b>{GUIDES.length}</b> {plural(GUIDES.length, ['гайд', 'гайда', 'гайдов'])}</>]} />
      <div className="toolbar"><Search value={q} onChange={setQ} placeholder="Ледокол, убежище, Каппа…" /></div>
      <div className="chips r6s-filter">
        <button className={!tag ? 'chip on' : 'chip'} onClick={() => setTag('')}>Все</button>
        {TAGS.map((t) => <button key={t} className={tag === t ? 'chip on' : 'chip'} onClick={() => setTag(t)}>{t}</button>)}
      </div>
      {(q || tag) && list.length > 0 && <ResetFilters onClick={reset} />}
      {list.length === 0 && (
        <RefEmpty text={q ? `По запросу «${q}» гайдов нет` : 'В этом разделе гайдов нет'}
          hint="Поиск идёт по тексту гайдов: попробуйте одно слово — «лечение», «броня», «убежище»." onReset={reset} />
      )}
      <div className="cards r6s-files" key={`${tag}|${q}`}>
        {list.map((x, i) => (
          <a key={x.id} href={`#/guides/${x.id}`} className="card guide-card" style={{ ['--i' as string]: Math.min(i, 11) }} onClick={() => saveScroll(SCROLL_ID)}>
            <div className="r6s-file-head"><span className="badge">{x.tag}</span>{x.date && <span className="muted small r6-num">{guideDate(x.date)}</span>}</div>
            <div className="title">{x.title}</div>
            <div className="muted small">{x.summary}</div>
          </a>
        ))}
      </div>
    </section>
  );
}
