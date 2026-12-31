// Терминал — финал сюжета 1.0: как попасть, пропуска, убежище, главы и готовность команды.
// Логика и разбор данных — в ../terminal.ts. Отметки игрока — в общем прогрессе (ключи «t:…»).
import { useState } from 'react';
import { useData, State, Img } from '../ui';
import { wikiUrl } from '../wiki';
import { getGameMode, rub } from '../api';
import { useProgress, useTeam } from '../progress';
import { signIn } from '../auth';
import { STORY_CHAPTERS } from '../guides';
import PageHeader from '../components/PageHeader';
import { toast } from '../components/Toast';
import { Tabs } from '../components/kit';
import { STORY_TABS, chapterTitle } from './Story';
import { Face } from '../components/TeamPlan';
import {
  loadTerminal, SHORELINE_MAP_ID, HIDEOUT_REQS, ROUTES, PASS_KEY, chapterKey, routeOf, routeChanges, chaptersDone,
  personalSteps, summarize, teamReadiness, stationOrFallback, builtLevel, hoursText, groupIds, inGroup,
  ALL_CHAPTERS_DONE, currentChapter, currentChapterIndex, chapterChanges, chaptersOutOfOrder, CHAPTERS_BEFORE,
  linearChapterCount, fillChapterGaps,
  type TerminalData, type PassRule, type RouteId, type Member, type Step,
} from '../terminal';

const noop = () => { /* ошибку сохранения показывает плашка над разделами */ };

/** Разделы страницы — для быстрого перехода (якоря #id ломают роутер на хэше, поэтому прокрутка) */
const SECTIONS: [string, string][] = [
  ['pg-tm-how', 'Как попасть'], ['pg-tm-pass', 'Пропуск'], ['pg-tm-hideout', 'Убежище'],
  ['pg-tm-story', 'Сюжет и концовка'], ['pg-tm-team', 'Команда'], ['pg-tm-raid', 'Перед рейдом'],
];
const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ block: 'start',
  behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

const SOURCES: [string, string][] = [
  ['Timesaver: карта Терминал — как попасть', 'https://timesaver.gg/blog/tarkov-terminal-map-escape-guide'],
  ['Timesaver: глава The Ticket', 'https://timesaver.gg/blog/tarkov-the-ticket-quest-guide'],
  ['SenseOS: как открыть карты', 'https://senseos.gg/guides/escape-from-tarkov/how-to-unlock-maps/'],
  ['Aquapado: The Ticket', 'https://tarkov.aquapado.com/guide/en/story/the-ticket/'],
];

/** Пометка «не подтверждено данными игры»: компактный значок «⚠», полное пояснение — при наведении (title) и по нажатию.
 *  Ставится через неразрывный пробел после текста, чтобы значок не уходил на отдельную строку. */
function Unverified({ text = 'по гайдам, проверьте в игре' }: { text?: string }) {
  const [open, setOpen] = useState(false);
  const full = `${text[0].toUpperCase()}${text.slice(1)}: сведения из сторонних гайдов, данными игры не подтверждены`;
  return (
    <button type="button" className={`badge warn tm-unv${open ? ' on' : ''}`} title={full} aria-label={full} aria-expanded={open}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(!open); }}>
      ⚠{open && <span className="tm-unv-text"> {full}</span>}
    </button>
  );
}

function usePassRule() {
  const [v, setV] = useState<PassRule>(() => { try { return localStorage.getItem('terminalPassRule') === 'one' ? 'one' : 'each'; } catch { return 'each'; } });
  const set = (x: PassRule) => { setV(x); try { localStorage.setItem('terminalPassRule', x); } catch { /* ignore */ } };
  return [v, set] as const;
}

const ROUTE_TEXT: Record<RouteId, string> = {
  savior: 'Согласиться на предложение Кермана и искать улики TerraGroup. Нужны Разведцентр 3, 8 из 9 главных улик, репутация у Скупщика выше 4.0, солнечная батарея 1 и флешка Кермана. На вход — защищённый контейнер «Альфа-1» с уликами.',
  debtor: 'Согласиться на предложение Кермана, сдать 2 главные улики и отказаться искать дальше.',
  fallen: 'Согласиться на предложение Кермана, отказаться искать улики, выполнить задания Прапора; нужна солнечная батарея 1.',
  survivor: 'Отказаться от предложения Кермана и заплатить Прапору крупную сумму (по гайдам — сотни миллионов рублей).',
};

// Те же подписи, что в terminal.ts (chapterStatusText, chaptersBeforeText), но с русскими названиями глав
function statusRu(done: Parameters<typeof chaptersDone>[0]) {
  if (!chaptersDone(done)) return 'не отмечено';
  const c = STORY_CHAPTERS[currentChapterIndex(done)];
  return c ? `на главе ${chapterTitle(c)}` : 'сюжет пройден';
}
// Названия глав в строках из terminal.ts — по-русски, оригинал в скобках
const withRu = (text: string) => STORY_CHAPTERS.reduce((s, c) => s.replace(c.name, chapterTitle(c)), text);
const beforeRu = () => STORY_CHAPTERS.filter((c) => CHAPTERS_BEFORE.includes(c.slug)).map(chapterTitle).join(', ');

export default function Terminal() {
  const mode = getGameMode();
  const { data, error, loading } = useData(loadTerminal);
  const progress = useProgress(mode);
  const { done, toggle, setMarks, setMarksUndoable, auth } = progress;
  const [spoilers, setSpoilers] = useState(false);
  const [rule, setRule] = usePassRule();
  const team = useTeam(mode, progress.source === 'account', auth.userId, auth.name, auth.avatar, done);

  const steps = personalSteps(done, data?.stations);
  const sum = summarize(steps);
  const route = routeOf(done);
  const busy = progress.loading;
  const locked = busy || !progress.canEdit;
  const lin = linearChapterCount();
  // Выбранная параллельная глава (после The Ticket) не обязательно первая неотмеченная — помним выбор, пока он верен
  const [picked, setPicked] = useState<string | null>(null);
  const pickedIdx = picked ? STORY_CHAPTERS.findIndex((c) => c.slug === picked) : -1;
  const pickedOk = pickedIdx >= lin && !done[chapterKey(picked!)] && currentChapterIndex(done) >= lin;
  const cur = pickedOk ? picked! : currentChapter(done);
  const curIdx = pickedOk ? pickedIdx : currentChapterIndex(done);
  const gaps = chaptersOutOfOrder(done);
  const fill = fillChapterGaps(done);
  const pick = (slug: string) => {
    const before = picked;
    const changes = chapterChanges(slug);
    const removed = Object.keys(changes).filter((k) => !changes[k] && done[k]).length;
    setPicked(slug);
    const { saved, undo } = setMarksUndoable(changes);
    saved.catch(noop);
    // Выбор ранней главы снимает отметки со следующих — говорим об этом и даём вернуть
    if (undo) toast(removed ? `Снято отметок с глав: ${removed}` : 'Главы отмечены', { undo: () => { const r = undo(); if (r === 'ok') setPicked(before); return r; } });
  };
  const openSpoilers = () => { setSpoilers(true); setTimeout(() => goTo('pg-tm-route'), 0); };
  const gapsHint = gaps && (
    <div className="small pg-gaps">
      Отмечены поздние главы, а {STORY_CHAPTERS.slice(0, lin).map(chapterTitle).join(' → ')} пройдены не все.{' '}
      {Object.keys(fill).length > 0 && <button className="btn small" disabled={locked} onClick={() => setMarks(fill).catch(noop)}>Отметить пропущенные</button>}
    </div>
  );

  return (
    <section className="terminal r6s-term">
      <PageHeader route="terminal" sub="Финал сюжета 1.0: что осталось до Терминала и готовы ли друзья." />
      <Tabs label="Разделы сюжета" value="terminal" items={STORY_TABS} />

      <div className="card tm-summary pg-me">
        <div className="r6s-ready">
          <div className="r6s-count r6-num" aria-hidden="true"><b>{sum.done}</b><span>/{sum.total}</span></div>
          <div className="r6s-now">
            <div className="r6s-now-label">{sum.next ? 'Следующий шаг' : 'Готовность'}</div>
            <div className="r6s-now-name">{sum.next ? withRu(sum.next.label) : 'Можно идти на Терминал'}</div>
          </div>
          {!sum.next && <span className="r6-stamp r6s-stamp r6s-stamp-ok" aria-hidden="true">готов</span>}
        </div>
        <label className="pg-where">
          <span className="pg-where-label">Где я сейчас:</span>
          <select value={cur} disabled={locked} onChange={(e) => pick(e.target.value)}>
            <optgroup label="По порядку">
              {STORY_CHAPTERS.slice(0, lin).map((c, i) => <option key={c.slug} value={c.slug}>глава {i + 1}. {chapterTitle(c)}</option>)}
            </optgroup>
            <optgroup label="После «Билета», в любом порядке">
              {STORY_CHAPTERS.slice(lin).map((c, i) => <option key={c.slug} value={c.slug}>глава {lin + i + 1}. {chapterTitle(c)}</option>)}
            </optgroup>
            <option value={ALL_CHAPTERS_DONE}>весь сюжет пройден</option>
          </select>
        </label>
        <details className="small muted tm-more">
          <summary>Подробнее</summary>
          Выберите главу, которую проходите сейчас, — предыдущие отметятся пройденными, со следующих отметки снимутся. После «Билета» главы идут параллельно:
          выбор такой главы не трогает остальные, их отмечайте по одной в разделе <button className="linkbtn" onClick={() => goTo('pg-tm-story')}>«Сюжет»</button>.
          Игра не пишет главы в логи — отмечаете вы.
        </details>
        {gapsHint}

        <div className="progress">
          <div className="bar"><i style={{ width: `${sum.total ? (sum.done / sum.total) * 100 : 0}%` }} /></div>
          <span className="small">До Терминала: <b className="r6-num">{sum.done}</b> из <b className="r6-num">{sum.total}</b></span>
        </div>
        <ul className="pg-steps r6s-steps">
          {steps.map((s, i) => (
            <li key={s.key} className={s.done ? 'ok' : s === sum.next ? 'next' : ''} style={{ ['--i' as string]: i }}>
              <span className="pg-mark" aria-hidden="true">{s.done ? '✓' : s === sum.next ? '→' : '○'}</span>
              <span className="grow">{withRu(s.label)}<span className="pg-sr">{s.done ? ' — сделано' : ' — не сделано'}</span></span>
              {!s.done && <StepLink step={s} onRoute={openSpoilers} />}
            </li>
          ))}
        </ul>
        {!sum.next && <div className="small"><b>Всё готово — можно идти на Терминал.</b></div>}
        <div className="small muted">
          {progress.source === 'account' ? <>Отметки сохраняются в аккаунте <b>{auth.name}</b> — друзья видят их в разделе «Команда».</> : <>Отметки сохраняются на этом устройстве.</>}
        </div>
      </div>
      {progress.loadError && <div className="alert">Не удалось загрузить прогресс: {progress.loadError}. Пока он не загружен, отметки менять нельзя. <button className="btn small" onClick={progress.reload}>Повторить</button></div>}

      <nav className="chips pg-toc tm-toc" aria-label="Разделы страницы">
        {SECTIONS.map(([id, t]) => <button key={id} className="chip" onClick={() => goTo(id)}>{t}</button>)}
      </nav>

      <h2 id="pg-tm-how" className="pg-anchor">Как попасть</h2>
      <div className="card">
        <p>На Терминал ведёт только <b>переход с Берега</b>{data?.transits[0] ? <> — точка «{data.transits[0].label}»</> : null}. Другого пути в данных игры нет. Для входа нужен пропуск{data?.passes.length ? ' (список ниже)' : ''}.</p>
        <p className="small">
          <a className="link" href="#/maps" onClick={() => { try { localStorage.setItem('mapById', data?.transits[0]?.mapId || SHORELINE_MAP_ID); } catch { /* ignore */ } }}>Открыть Берег на карте →</a>
          <span className="muted"> переход отмечен ромбом.</span>
        </p>
        <ul className="small">
          <li>Переход — через интерком у гарнизона порта.{'\u00a0'}<Unverified /></li>
          <li>Вход по времени рейда примерно с 21:00 до 06:00.{'\u00a0'}<Unverified /></li>
          <li>Когда тратится пропуск — неизвестно: по одной версии при входе, по другой — при смерти.{'\u00a0'}<Unverified text="не подтверждено" /></li>
        </ul>
      </div>

      <h2 id="pg-tm-pass" className="pg-anchor">Пропуск</h2>
      <label className="card tm-have">
        <input type="checkbox" checked={!!done[PASS_KEY]} disabled={locked} onChange={() => toggle(PASS_KEY)} />
        <span><b>У меня есть пропуск на Терминал</b><span className="muted small"> — любой, который игра принимает на вход</span></span>
      </label>
      <State loading={loading} error={error} />
      {data && data.passes.length > 0 && <Passes data={data} />}
      {(data ? data.passes.length === 0 : !!error) && <div className="card small muted">В данных tarkov.dev для этого режима пропусков нет.</div>}

      <h2 id="pg-tm-hideout" className="pg-anchor">Убежище</h2>
      <div className="card">
        <div className="tm-hideout">
          {HIDEOUT_REQS.map((r) => {
            const s = stationOrFallback(data?.stations, r.station);
            const ok = builtLevel(s, done) >= r.level;
            const mine = !r.routes || (route && r.routes.includes(route));
            return (
              <div key={r.key} className={`tm-hreq ${mine ? '' : 'other'}`}>
                <span className={`tag ${ok ? 'ok' : 'no'}`}>{ok ? '✓' : '✗'} {s.name} {r.level}</span>
                <span className="small muted">{spoilers ? r.whySpoiler : r.why}</span>
                {r.unverified && <Unverified text="по гайдам" />}
              </div>
            );
          })}
        </div>
        <div className="small muted">Уровни берутся из отметок на странице <a className="link" href="#/hideout">«Убежище»</a>. Генератор держите включённым: сюжетные крафты долгие.</div>
      </div>

      <h2 id="pg-tm-story" className="pg-anchor">Сюжет и концовка</h2>
      <div className="card">
        <div className="small">
          Сейчас: <b>{!chaptersDone(done) ? 'не отмечено' : STORY_CHAPTERS[curIdx] ? `на главе ${chapterTitle(STORY_CHAPTERS[curIdx])}` : 'сюжет пройден'}</b> · пройдено глав {chaptersDone(done)} из {STORY_CHAPTERS.length}.
        </div>
        <div className="small muted">До Терминала нужно пройти {beforeRu()}; следующая глава, «Билет», и ведёт на Терминал. Главы после неё идут параллельно, в любом порядке, — отмечайте их по одной.</div>
        <details className="pg-chapters" open={gaps || undefined}>
          <summary>Отметить главы по одной</summary>
          <div className="tm-chapters">
            {STORY_CHAPTERS.map((c, i) => (
              <label key={c.slug} className={done[chapterKey(c.slug)] ? 'done' : i === curIdx ? 'pg-cur' : ''}>
                <input type="checkbox" checked={!!done[chapterKey(c.slug)]} disabled={locked} onChange={() => toggle(chapterKey(c.slug))} />
                <span>{i + 1}. {chapterTitle(c)}{i === curIdx && <span className="badge open">сейчас</span>}{c.note ? <span className="muted small"> — {c.note}</span> : null}</span>
              </label>
            ))}
          </div>
        </details>

        <h3 id="pg-tm-route" className="pg-anchor">Мой путь</h3>
        <div className="small muted">Концовок четыре, путь выбирается решениями в главе «Билет». Отметьте, к какой идёте, — так команда увидит, кто определился. Названия путей — спойлер.</div>
        {spoilers ? (
          <div className="chips pg-wrap">
            {ROUTES.map((r) => (
              <button key={r.id} className={route === r.id ? 'chip on' : 'chip'} disabled={locked} aria-pressed={route === r.id} onClick={() => setMarks(routeChanges(done, r.id)).catch(noop)}>{r.name}</button>
            ))}
          </div>
        ) : (
          <div className="small">{route ? <b>Путь выбран.</b> : <>Путь не выбран — откройте спойлеры, чтобы выбрать.</>}</div>
        )}

        <button className="btn ghost small" onClick={() => setSpoilers(!spoilers)} aria-expanded={spoilers}>{spoilers ? 'Скрыть спойлеры' : 'Показать спойлеры'}</button>
        {spoilers && (
          <div className="tm-spoiler">
            <div className="tip warn">Всё ниже — по сторонним гайдам, данными игры не подтверждено. Версии патча в источниках разные (от 1.2.5 до 1.3.6) — проверяйте в игре.</div>
            <p>Глава «Билет» начинается после главы «Небеса в огне», нужен Разведцентр 1. Главное решение — предложение Кермана: отказ ведёт только к «Выжившему», согласие — к «Спасителю», «Должнику» или «Павшему».</p>
            <h4>Концовки</h4>
            <ul>{ROUTES.map((r) => <li key={r.id}><b>{r.name}.</b> {ROUTE_TEXT[r.id]}</li>)}</ul>
            <h4>Точки невозврата</h4>
            <ul>
              <li>Отказ Керману.</li>
              <li>Отказ искать улики.</li>
              <li>Сдача улик.</li>
              <li>На пути «Спасителя» нельзя выполнять квест «Choose Your Friends Wisely» (по одному источнику).</li>
            </ul>
            <h4>Долгие крафты</h4>
            <ul>
              <li>Экспериментальный глушитель сигнала — верстак 1, 25 ч, нужно электричество.</li>
              <li>Активированная RFID-карта с данными Круглова — Разведцентр 1, 23,5 ч.</li>
              <li>Генератор держите включённым.</li>
            </ul>
            <h4>Частые ошибки</h4>
            <ul>
              <li>Лагерь людей Прапора на Маяке после 1.1.5 переехал на южный холм.</li>
              <li>Записку людей Прапора нужно прочитать в справочнике.</li>
              <li>Инструкцию к RFID-карте обязательно прочитайте.</li>
            </ul>
            <h4>Перед рейдом</h4>
            <ul>
              <li>На пути «Спасителя» улики нужно нести в защищённом контейнере «Альфа-1».</li>
            </ul>
          </div>
        )}
      </div>

      <h2 id="pg-tm-team" className="pg-anchor">Готовность команды</h2>
      <TeamBlock progress={progress} team={team} rule={rule} setRule={setRule} spoilers={spoilers} />

      <h2 id="pg-tm-raid" className="pg-anchor">Перед рейдом</h2>
      <div className="card">
        <ul className="small">
          <li>Совет: возьмите пропуск каждому — неизвестно, хватит ли одного на группу.</li>
          <li>Заходите на Берег и идите к переходу на Терминал (точка перехода — из данных игры). Вход примерно с 21:00 до 06:00 по времени рейда.{'\u00a0'}<Unverified text="по гайдам" /></li>
          <li>Совет: договоритесь с командой, где встретиться на Береге перед переходом.</li>
          <li>Пропуск, по одной из версий, теряется при смерти — снаряжение берите с расчётом на это.{'\u00a0'}<Unverified text="по гайдам" /></li>
          <li>Если вы на одном из путей концовки — проверьте, что нужно взять с собой (в спойлерах выше).</li>
        </ul>
      </div>

      <h3>Источники</h3>
      <ul className="guide-links">
        {SOURCES.map(([t, u]) => <li key={u}><a className="link" href={u} target="_blank" rel="noreferrer">{t} ↗</a></li>)}
      </ul>
      <p className="small muted">Данные о пропусках, рецептах и переходе — из tarkov.dev. Остальное — из сторонних гайдов; версии патча в них разные (от 1.2.5 до 1.3.6).</p>
    </section>
  );
}

/** Где сделать шаг: ссылка на раздел или страницу */
function StepLink({ step, onRoute }: { step: Step; onRoute: () => void }) {
  if (step.key.startsWith('hideout:')) return <a className="link small" href="#/hideout">в «Убежище» →</a>;
  if (step.key === PASS_KEY) return <button className="linkbtn small" onClick={() => goTo('pg-tm-pass')}>где взять ↓</button>;
  if (step.key === 't:route') return <button className="linkbtn small" onClick={onRoute}>выбрать ↓</button>;
  return null; // главы — выбором «Где я сейчас» выше
}

// ---------- пропуска ----------
function Passes({ data }: { data: TerminalData }) {
  return (
    <>
      <div className="small muted">Подходит любой из предметов, которые игра принимает на вход (список из данных карты).</div>
      <div className="tm-passes">
        {data.passes.map((id) => {
          const it = data.items[id];
          const recipes = data.crafts.filter((c) => c.product === id);
          const isLetter = id === '68f213f8ea61d1803707cf7a';
          return (
            <div key={id} className="card tm-pass">
              <div className="row-main">
                <Img src={it.icon} alt="" size={48} />
                <div className="grow">
                  <div className="title">{it.name}</div>
                  {wikiUrl(it.name, it.wiki) && <a className="link small" href={wikiUrl(it.name, it.wiki)} target="_blank" rel="noreferrer">Wiki ↗</a>}
                </div>
              </div>
              {it.buy.length > 0 && (
                <div className="small">{it.buy.map((b, i) => <div key={i} className="kv"><span>Купить: {b.vendor}</span><b>{rub(b.price)}</b></div>)}</div>
              )}
              {isLetter && <div className="small muted">Лимит — 2 шт. за сброс торговца.{'\u00a0'}<Unverified text="по гайдам" /></div>}
              {recipes.map((c) => (
                <div key={c.id} className="tm-craft">
                  <div className="small"><b>Крафт:</b> {c.stationName} {c.level}, {hoursText(c.duration)}</div>
                  <div className="hd-items">
                    {c.items.map((r) => {
                      const x = data.items[r.id];
                      return (
                        <div key={r.id} className="hd-item" title={x?.name}>
                          <Img src={x?.icon} alt="" size={32} />
                          <span className="grow">{x?.name || r.id}</span>
                          {r.tool ? <span className="badge" title="Не тратится при крафте">не тратится</span> : <b>×{r.count}</b>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
              {!recipes.length && !it.buy.length && <div className="small muted">Крафта и покупки в данных нет — выдаётся по сюжету.</div>}
            </div>
          );
        })}
      </div>
    </>
  );
}

// ---------- команда ----------
/** Кто в группе: id игроков в localStorage; null — выбор ещё не делали (тогда «я и все с отметками t:») */
function useGroup() {
  const key = 'terminalGroup';
  const [v, setV] = useState<string[] | null>(() => {
    try { const x = JSON.parse(localStorage.getItem(key) || 'null'); return Array.isArray(x) ? x.filter((s) => typeof s === 'string') : null; } catch { return null; }
  });
  const set = (ids: string[]) => { setV(ids); try { localStorage.setItem(key, JSON.stringify(ids)); } catch { /* ignore */ } };
  return [v, set] as const;
}

function TeamBlock({ progress, team, rule, setRule, spoilers }: {
  progress: ReturnType<typeof useProgress>; team: ReturnType<typeof useTeam>; rule: PassRule; setRule: (r: PassRule) => void; spoilers: boolean;
}) {
  const auth = progress.auth;
  const [group, setGroup] = useGroup();
  if (progress.source !== 'account') {
    return (
      <div className="card small muted">
        {auth.status === 'signedOut' || (auth.status === 'error' && !auth.userId)
          ? <>Здесь видно, кто из друзей готов к Терминалу: на какой он главе, есть ли пропуск и выбран ли путь.
              Для этого все <button className="linkbtn" onClick={signIn}>входят через Discord</button> и отмечают свои шаги у себя.</>
          : auth.status === 'denied' ? <>У аккаунта <b>{auth.name}</b> нет доступа: вход только для игроков из списка.</>
          : <>Готовность команды видна после входа в аккаунт.</>}
      </div>
    );
  }
  if (team.missingTable) return <div className="card small muted">Список команды в базе ещё не настроен.</div>;
  const all: Member[] = team.team.map((t) => ({ userId: t.userId, name: t.name, me: t.me, done: t.done }));
  const ids = groupIds(all, group);
  const st = teamReadiness(inGroup(all, ids), rule);
  const byId = new Map(st.members.map((m) => [m.userId || m.name, m]));
  const routeName = (r: RouteId | null) => (r ? (spoilers ? ROUTES.find((x) => x.id === r)?.name : 'выбран') : '—');
  const flip = (id: string) => { const n = new Set(ids); if (n.has(id)) n.delete(id); else n.add(id); setGroup([...n]); };
  const ruleText = rule === 'each' ? 'пропуск нужен каждому' : 'хватит одного пропуска на группу';
  const avatars = new Map(team.team.map((t) => [t.userId, t.avatar]));
  return (
    <div className="card">
      <div className={`tm-verdict tm-verdict-top ${st.ready ? 'ok' : ''}`} role="status">
        {team.loading && !all.length ? <><span className="spinner" /> Загружаю…</>
          : team.error ? <><span className="down">Не удалось загрузить команду: {team.error}</span> <button className="btn small" onClick={team.reload}>Повторить</button></>
          : !all.length ? <span className="tm-verdict-empty">В команде пока никого нет. Друзья появятся здесь, когда войдут через Discord на сайте.</span>
          : st.ready ? <>Команда готова <span className="muted small">(считали так: {ruleText})</span></>
          : <>Ждём: {withRu(st.waiting.join('; '))} <span className="muted small">(считали так: {ruleText})</span></>}
      </div>
      <div className="small">Пропуск нужен:{'\u00a0'}<Unverified text="не проверено" /></div>
      <div className="chips">
        <button className={rule === 'each' ? 'chip on' : 'chip'} onClick={() => setRule('each')}>каждому</button>
        <button className={rule === 'one' ? 'chip on' : 'chip'} onClick={() => setRule('one')}>одного на группу</button>
      </div>
      {all.length > 0 && (
        <div className="table-wrap tm-team-table">
          <table className="table">
            <thead><tr><th>В группе</th><th>Игрок</th><th>Сюжет</th><th>Пропуск</th><th>Путь</th><th>Не хватает</th></tr></thead>
            <tbody>
              {all.map((t) => {
                const id = t.userId || t.name;
                const m = byId.get(id);
                const done = t.done as Set<string>;
                return (
                  <tr key={id} className={m ? '' : 'tm-out'}>
                    <td><input type="checkbox" checked={!!m} disabled={t.me} onChange={() => flip(id)} aria-label={`${t.name} в группе`} /></td>
                    <td>{t.me ? 'Я' : t.name}</td>
                    <td title={`Пройдено глав: ${chaptersDone(done)} из ${STORY_CHAPTERS.length}`}>{statusRu(done)}</td>
                    <td>{done.has(PASS_KEY) ? <span aria-label="есть">✓</span> : <span aria-label="нет">✗</span>}</td>
                    <td>{routeName(routeOf(done))}</td>
                    <td className={!m ? 'muted' : m.missing.length ? 'down' : 'up'}>{!m ? 'не в группе' : m.missing.length ? withRu(m.missing.join(', ')) : 'готов'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {all.length > 0 && (
        <ul className="plain tm-cards">
          {all.map((t) => {
            const id = t.userId || t.name;
            const m = byId.get(id);
            const done = t.done as Set<string>;
            const av = avatars.get(t.userId);
            return (
              <li key={id} className={`tm-pcard ${m ? '' : 'tm-out'}`}>
                <label className="tm-pcard-in" title={t.me ? 'Вы всегда в группе' : 'В группе'}>
                  <input type="checkbox" checked={!!m} disabled={t.me} onChange={() => flip(id)} aria-label={`${t.name} в группе`} />
                </label>
                <Face p={{ name: t.name, avatar: av }} size={32} />
                <div className="grow tm-pcard-body">
                  <div><b>{t.me ? 'Я' : t.name}</b> <span className="muted small">· {statusRu(done)}</span></div>
                  <div className="small">
                    {done.has(PASS_KEY) ? <span className="up">✓ пропуск</span> : <span className="muted">✗ пропуска нет</span>}
                    <span className="muted"> · путь: </span>{routeName(routeOf(done))}
                  </div>
                  <div className={`small ${!m ? 'muted' : m.missing.length ? 'down' : 'up'}`}>
                    {!m ? 'не в группе' : m.missing.length ? `не хватает: ${withRu(m.missing.join(', '))}` : 'готов'}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="small muted">
        Готовность — только по отмеченным «в группе» (выбор хранится на этом устройстве). Каждому нужны главы {beforeRu()} и выбранный путь; пропуск — по правилу выше, сейчас он есть у {st.passHolders}.
        {' '}<button className="linkbtn small" onClick={team.reload} disabled={team.loading}>{team.loading ? 'Загружаю…' : 'Обновить'}</button>
      </div>
    </div>
  );
}
