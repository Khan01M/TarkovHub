import { useEffect, useMemo, useState } from 'react';
import { GUIDES } from '../guides';
import type { Guide } from '../guides';
import { Search, norm, safeUrl } from '../ui';
import RefEmpty from '../components/RefEmpty';
import PageHeader, { plural } from '../components/PageHeader';

// Наверху: для новичков, потом актуальное (патч, сезон, ивент)
const TOP = ['Новичкам', 'Патчи', 'Сезон', 'Ивент'];
const rank = (t: string) => (TOP.includes(t) ? TOP.indexOf(t) : TOP.length);

// Текст для поиска: только то, что видит читатель (без имён полей и адресов ссылок)
const searchText = (g: Guide) => norm([g.title, g.summary, ...g.blocks.flatMap((b) =>
  [b.h, b.p, b.tip, b.warn, ...(b.list || []), ...(b.links || []).map(([t]) => t)])].filter(Boolean).join(' '));
const SEARCH = new Map(GUIDES.map((g) => [g.id, searchText(g)]));

export default function Guides() {
  const fromHash = () => location.hash.split('/')[2] || '';
  const [id, setId] = useState(fromHash);
  const [tag, setTag] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const f = () => setId(fromHash()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => { if (id) window.scrollTo(0, 0); }, [id]);
  const g = GUIDES.find((x) => x.id === id);
  const tags = useMemo(() => Array.from(new Set(GUIDES.map((x) => x.tag))), []);
  const list = useMemo(() => {
    const nq = norm(q);
    return GUIDES.filter((x) => (!tag || x.tag === tag) &&
      (!nq || SEARCH.get(x.id)!.includes(nq)))
      .sort((a, b) => rank(a.tag) - rank(b.tag));
  }, [tag, q]);

  if (g) return (
    <article className="guide">
      <PageHeader route="guides" back={{ href: '#/guides', label: 'Все гайды' }} title={g.title}
        meta={[<b className="accent">{g.tag}</b>, g.updated ? `Обновлено: ${g.updated}` : null]} />
      {g.blocks.map((b, i) =>
        b.h ? <h3 key={i}>{b.h}</h3> :
        b.p ? <p key={i}>{b.p}</p> :
        b.list ? <ul key={i}>{b.list.map((l, j) => <li key={j}>{l}</li>)}</ul> :
        b.tip ? <div key={i} className="tip">💡 {b.tip}</div> :
        b.warn ? <div key={i} className="tip warn">⚠️ {b.warn}</div> :
        b.links ? (
          <ul key={i} className="guide-links">
            {b.links.map(([t, u], j) => safeUrl(u) ? <li key={j}><a className="link" href={safeUrl(u)} target="_blank" rel="noreferrer">{t} ↗</a></li> : null)}
          </ul>
        ) : null)}
    </article>
  );

  return (
    <section className="ref-page">
      <PageHeader route="guides" sub="Разборы механик, карт, ивентов и сезона. Только начинаете — откройте «Первые рейды»."
        meta={[<><b>{GUIDES.length}</b> {plural(GUIDES.length, ['гайд', 'гайда', 'гайдов'])}</>]} />
      <div className="toolbar"><Search value={q} onChange={setQ} placeholder="Ледокол, убежище, Каппа…" /></div>
      <div className="chips">
        <button className={!tag ? 'chip on' : 'chip'} onClick={() => setTag('')}>Все</button>
        {tags.map((t) => <button key={t} className={tag === t ? 'chip on' : 'chip'} onClick={() => setTag(t)}>{t}</button>)}
      </div>
      {list.length === 0 && (
        <RefEmpty text={q ? `По запросу «${q}» гайдов нет` : 'В этом разделе гайдов нет'}
          hint="Поиск идёт по тексту гайдов: попробуйте одно слово — «лечение», «броня», «убежище»." onReset={() => { setQ(''); setTag(''); }} />
      )}
      <div className="cards">
        {list.map((x) => (
          <a key={x.id} href={`#/guides/${x.id}`} className="card guide-card">
            <div><span className="badge">{x.tag}</span>{x.updated && <span className="muted small">{x.updated}</span>}</div>
            <div className="title">{x.title}</div>
            <div className="muted small">{x.summary}</div>
          </a>
        ))}
      </div>
    </section>
  );
}
