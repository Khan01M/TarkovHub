// «Сюжет» — все главы 1.0 с прохождением, отметки пройденного и развилки к концовкам.
// Отметки глав — ключи «t:ch:<slug>» общего прогресса: те же, что в «Терминале», синхронизируются с аккаунтом.
import { useState } from 'react';
import { getGameMode } from '../api';
import { useProgress } from '../progress';
import { signIn } from '../auth';
import { ownerLock } from '../account';
import { safeUrl } from '../ui';
import { STORY_CHAPTERS } from '../guides';
import { CHAPTER_INFO, STORY_ENDINGS, STORY_SOURCES, stepKey } from '../story';
import { chapterKey, chaptersDone, currentChapterIndex } from '../terminal';
import PageHeader from '../components/PageHeader';
import { Tabs } from '../components/kit';
import { GuideBlocks } from './Guides';

const noop = () => { /* ошибку сохранения показывает плашка над разделами */ };

/** Вкладки «Главы · Финал»: общие для «Сюжета» (#/story) и «Терминала» (#/terminal) */
export const STORY_TABS = [{ id: 'story', href: '#/story', label: 'Главы' }, { id: 'terminal', href: '#/terminal', label: 'Финал' }];

/** «Тур (Tour)»: русское название, оригинал в скобках; нет русского в данных — только оригинал */
export function chapterTitle(c: { slug: string; name: string }) {
  const ru = CHAPTER_INFO[c.slug]?.ru;
  return ru && ru !== c.name ? `${ru} (${c.name})` : c.name;
}

export default function Story() {
  const mode = getGameMode();
  const progress = useProgress(mode);
  const { done, setMarks } = progress;
  const save = (ch: Record<string, boolean>) => { setMarks(ch).catch(noop); };
  const locked = progress.loading || !progress.canEdit;
  const [only, setOnly] = useState<'all' | 'main' | 'side' | 'left'>('all');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const n = chaptersDone(done);
  const total = STORY_CHAPTERS.length;
  const cur = currentChapterIndex(done);

  const list = STORY_CHAPTERS.map((c, i) => ({ c, i, info: CHAPTER_INFO[c.slug], ok: !!done[chapterKey(c.slug)] }))
    .filter(({ info, ok }) => only === 'all' || (only === 'left' ? !ok : info?.kind === only));
  const curCh = STORY_CHAPTERS[cur];
  // Линия маршрута: залита до текущей главы (все главы до неё пройдены подряд)
  const fill = total > 1 ? (Math.min(cur, total - 1) / (total - 1)) * 100 : 100;
  // Главное действие — открыть текущую главу: снимаем фильтр, если он её прячет, раскрываем и прокручиваем к ней
  const goCurrent = () => {
    if (!curCh) return;
    if (only !== 'all' && only !== 'left' && CHAPTER_INFO[curCh.slug]?.kind !== only) setOnly('all');
    setOpen((o) => ({ ...o, [curCh.slug]: true }));
    setTimeout(() => document.getElementById(`st-${curCh.slug}`)?.scrollIntoView({ block: 'start',
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 0);
  };

  return (
    <section className="ref-page story r6s-story">
      <PageHeader route="story" sub="Все главы сюжета 1.0: как начать, что делать и что дают. Отмечайте шаги — когда все сделаны, глава засчитается сама. Развилки и концовки — внизу, под спойлером."
        meta={[<><b>{n}</b> из {total} глав пройдено</>]} />
      <Tabs label="Разделы сюжета" value="story" items={STORY_TABS} />

      <div className="card st-sum r6s-hero">
        <div className="r6s-hero-top">
          <div className="r6s-count r6-num" aria-hidden="true"><b>{n}</b><span>/{total}</span></div>
          <div className="r6s-now">
            <div className="r6s-now-label">{n === total ? 'Сюжет пройден' : n ? 'Текущая глава' : 'С чего начать'}</div>
            <div className="r6s-now-name">{n === total ? 'Все главы отмечены' : curCh && chapterTitle(curCh)}</div>
          </div>
          {curCh && <button className="btn r6s-go" onClick={goCurrent}>{n ? 'Открыть главу' : 'Начать с первой главы'}</button>}
        </div>
        <div className="r6s-track" aria-hidden="true">
          <svg className="r6s-line" viewBox="0 0 100 4" preserveAspectRatio="none">
            <line className="r6s-line-done" x1="0" y1="2" x2={fill} y2="2" pathLength={100} />
          </svg>
          {STORY_CHAPTERS.map((c, i) => {
            const ok = !!done[chapterKey(c.slug)];
            return <span key={c.slug} className={`r6s-node${ok ? ' done' : ''}${i === cur && !ok ? ' cur' : ''}`} style={{ ['--i' as string]: i }} />;
          })}
        </div>
        <div className="st-bar r6s-sr" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={n} aria-label="Пройдено глав">
          <span style={{ width: `${(n / total) * 100}%` }} />
        </div>
        <div className="small">
          {n === total ? <b>Сюжет пройден.</b> : n ? <>Сейчас: <b>{curCh && chapterTitle(curCh)}</b>.</> : <>Ещё ничего не отмечено — начните с «Тура».</>}{' '}
          Первые три главы идут по порядку, остальные — параллельно, в любом порядке.
        </div>
        <div className="small muted st-where">
          {progress.source === 'account'
            ? <>Отметки сохраняются в аккаунте <b>{progress.auth.name}</b> и видны на всех устройствах и в разделе <a className="link" href="#/terminal">«Терминал»</a>.</>
            : ownerLock(progress.auth) ? <>{ownerLock(progress.auth)}.</>
            : <>Отметки сохраняются на этом устройстве. <button className="linkbtn" onClick={signIn}>Войдите через Discord</button>, чтобы они синхронизировались между устройствами и были видны команде.</>}
        </div>
        {progress.loadError && <div className="alert">Не удалось загрузить прогресс из аккаунта: {progress.loadError}. Пока он не загружен, отметки менять нельзя.
          <button className="btn small" onClick={progress.reload}>Повторить</button></div>}
      </div>

      <div className="chips r6s-filter">
        {([['all', 'Все'], ['main', 'Основные'], ['side', 'Побочные'], ['left', 'Не пройдены']] as const).map(([k, t]) => (
          <button key={k} className={only === k ? 'chip on' : 'chip'} aria-pressed={only === k} onClick={() => setOnly(k)}>{t}</button>
        ))}
      </div>

      {list.length === 0 && (
        <div className="ref-empty r6s-empty">
          <b>{only === 'left' ? 'Все главы пройдены' : 'В этом фильтре глав нет'}</b>
          <div className="muted small">{only === 'left' ? 'Развилки и концовки — ниже, под спойлером.' : 'Покажите все главы, чтобы увидеть список целиком.'}</div>
          <button className="btn ghost small" onClick={() => setOnly('all')}>Показать все главы</button>
        </div>
      )}
      <div className="st-list">
        {list.map(({ c, i, info, ok }) => {
          const isOpen = open[c.slug] ?? (!ok && i === cur);
          const steps = info?.steps || [];
          const stepsDone = steps.filter((_, j) => done[stepKey(c.slug, j)]).length;
          return (
            <article key={c.slug} id={`st-${c.slug}`} className={`card st-ch${ok ? ' done' : ''}${i === cur && !ok ? ' cur' : ''}`}>
              <div className="st-head">
                <label className="st-check" title={ok ? 'Снять отметку' : 'Отметить главу пройденной'}>
                  <input type="checkbox" checked={ok} disabled={locked} aria-label={`Глава ${chapterTitle(c)} пройдена`}
                    onChange={() => save(ok ? { [chapterKey(c.slug)]: false }
                      : { [chapterKey(c.slug)]: true, ...Object.fromEntries((info?.steps || []).map((_, j) => [stepKey(c.slug, j), true])) })} />
                </label>
                <button className="st-title" aria-expanded={isOpen} onClick={() => setOpen({ ...open, [c.slug]: !isOpen })}>
                  <span className="st-num">{i + 1}</span>
                  <span>
                    <b>{chapterTitle(c)}</b>
                    <span className="st-tags">
                      <span className={`badge${info?.kind === 'main' ? ' open' : ''}`}>{info?.kind === 'main' ? 'основная' : 'побочная'}</span>
                      {steps.length > 0 && <span className={`badge${stepsDone === steps.length ? ' open' : ''}`}>шаги {stepsDone}/{steps.length}</span>}
                      {info?.evidence && <span className="badge">улика</span>}
                      {i === cur && !ok && <span className="badge warn">сейчас</span>}
                    </span>
                  </span>
                  {ok && <span className="r6-stamp r6s-stamp" aria-hidden="true">пройдена</span>}
                  <span className="st-arrow" aria-hidden>{isOpen ? '▴' : '▾'}</span>
                </button>
              </div>
              {steps.length > 0 && !ok && stepsDone > 0 && (
                <div className="r6s-stepbar" aria-hidden="true"><span style={{ transform: `scaleX(${stepsDone / steps.length})` }} /></div>
              )}
              {isOpen && info && (
                <div className="st-body">
                  <p><b>Как начать.</b> {info.start}</p>
                  <ol className="st-steps">
                    {steps.map((st, j) => {
                      const k = stepKey(c.slug, j); const on = !!done[k];
                      // Отметили последний шаг — глава пройдена
                      const last = !on && stepsDone === steps.length - 1 && !ok;
                      return (
                        <li key={j} className={on ? 'done' : ''}>
                          <label>
                            <input type="checkbox" checked={on} disabled={locked}
                              onChange={() => save(last ? { [k]: true, [chapterKey(c.slug)]: true } : { [k]: !on })} />
                            <span><span className="st-n">{j + 1}.</span> {st}</span>
                          </label>
                        </li>
                      );
                    })}
                  </ol>
                  {info.choice && <div className="tip warn">⚠️ <b>Выбор:</b> {info.choice}</div>}
                  <p className="small"><b>Награда.</b> {info.reward}</p>
                  {info.evidence && <p className="small"><b>Улика для концовок.</b> {info.evidence}</p>}
                </div>
              )}
            </article>
          );
        })}
      </div>

      <h2>Развилки и концовки</h2>
      <details className="g-spoiler st-endings">
        <summary>Показать (спойлеры)</summary>
        <GuideBlocks blocks={STORY_ENDINGS} />
      </details>
      <div className="small muted">Свой путь к концовке и готовность команды к финалу отмечайте в разделе <a className="link" href="#/terminal">«Терминал»</a>.</div>

      <h3>Источники</h3>
      <ul className="guide-links">
        {STORY_SOURCES.map(([t, u]) => safeUrl(u) ? <li key={u}><a className="link" href={safeUrl(u)} target="_blank" rel="noreferrer">{t} ↗</a></li> : null)}
      </ul>
      <div className="small muted">Шаги — по сторонним гайдам. Если в игре написано иначе, верьте игре.</div>
    </section>
  );
}
