// Главная — экран «Сейчас»: на какую карту идти, какие квесты взяты, какой шаг сюжета. Остальное ниже и свёрнуто.
import { useEffect, useMemo, useRef, useState } from 'react';
import { State, useData } from '../ui';
import { getGameMode, loadTasks } from '../api';
import { useAuth } from '../auth';
import { desktop } from '../position';
import type { QuestTask } from '../questdata';
import { Icon, IconName } from '../icons';
import { GROUPS as G, ROUTES, GroupId } from '../routes';
import { doneQuestCount } from '../viewState';
import { homeVisitor, newsLine } from '../homeHero';
import { openSearch } from '../components/GlobalSearch';
import { Fold } from '../components/kit';
import HeroRadar from '../components/HeroRadar';
import StoryNow from '../components/StoryNow';
import QuickActions from '../components/QuickActions';
import RaidStats from '../components/RaidStats';
import { Draft, useNews, useNow as useClock } from '../components/NewsEvents';
import { plural } from '../components/PageHeader';
import { toast } from '../components/Toast';
import { useNow } from '../components/now/useNow';
import type { CurTask } from '../components/now/shared';
import RaidHeader from '../components/now/RaidHeader';
import LevelField from '../components/now/LevelField';

type Section = { href: string; title: string; text: string; icon: IconName };
// Карточки разделов — из ROUTES (порядок и группы там же): новый раздел появляется здесь сам.
// Дочерние («Коллекционер», «Терминал») открываются со страницы родителя
const GROUPS: { title: string; text: string; items: Section[] }[] = (Object.keys(G) as GroupId[]).map((g) => ({
  ...G[g],
  items: ROUTES.filter((r) => r.group === g && !r.parent).map((r) => ({
    href: `#/${r.id}`, title: r.label, icon: r.icon,
    text: r.id === 'maps' && desktop ? 'Выходы, спавны, точки заданий и ваша позиция в рейде' : r.card || r.hint,
  })),
})).filter((g) => g.items.length > 0);

/** Сколько взятых квестов показывать: остальные — в «Квестах» */
const TAKEN_MAX = 5;
const QUESTS: [string, string, string] = ['квест', 'квеста', 'квестов'];

export default function Home() {
  const { mode, data, error, loading, progress, open, openIds, current, cur, mapRows } = useNow();
  const tasks = useData(loadTasks);
  // Кто пришёл, решаем только по загруженным отметкам: иначе у вошедшего игрока сначала мелькнут приветствие
  // или плашка по локальным отметкам
  const auth = progress.auth;
  const who = progress.source === 'account' ? 'a:' + auth.userId : 'local';
  const sawLoading = useRef('');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Вошёл, но доступ не проверился: отметки аккаунта неизвестны, «Квесты не отмечены» было бы неправдой
    if (progress.source !== 'account') { setReady(auth.status !== 'loading' && !(auth.status === 'error' && auth.userId)); return; }
    if (progress.loading) { sawLoading.current = who; setReady(false); return; }
    setReady(sawLoading.current === who && !progress.loadError);
  }, [who, progress.source, progress.loading, progress.loadError, auth.status, auth.userId]);
  const visitor = homeVisitor({ ready, userId: auth.userId, done: progress.done });
  const doneN = useMemo(() => (ready ? doneQuestCount(progress.done) : 0), [ready, progress.done]);

  const taken = useMemo(() => current.filter((t) => progress.done['a:' + t.id]), [current, progress.done]);
  // Галочка «выполнен»: квест сразу уходит из списка, поэтому всегда тост с «Отменить»
  // (побочные отметки «взят»/«провален» ставит и откатывает setMarksUndoable)
  const markDone = (t: QuestTask) => {
    const { undo, saved } = progress.setMarksUndoable({ [t.id]: true });
    saved.catch(() => { /* о сбое скажет общая плашка MarksAlert */ });
    toast(`Выполнен: ${t.name}`, undo ? { undo } : {});
  };

  // «С чего начать» из приветствия: раскрыть блок внизу и показать его
  const [startN, setStartN] = useState(0);
  const startRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!startN || !startRef.current) return;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    startRef.current.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
    startRef.current.querySelector<HTMLElement>('.k-fold-head')?.focus({ preventScroll: true });
  }, [startN]);

  const busy = loading || progress.loading || open.loading || tasks.loading;
  const known = !!openIds && !!data && !!tasks.data && !progress.loading && !progress.loadError;
  const fail = error || open.error || tasks.error;

  return (
    <section className="ux-home">
      <button type="button" className="ux-home-search" onClick={() => openSearch()} aria-haspopup="dialog">
        <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><circle cx="7.5" cy="7.5" r="5.5" /><path d="M12 12l4.5 4.5" /></svg>
        <span className="ux-home-search-text">Найти предмет, квест, карту, босса</span>
        <kbd className="ux-home-key" aria-hidden="true">/</kbd>
      </button>

      {progress.loadError && (
        <div className="alert ux-home-alert" role="alert">
          <span>Не удалось загрузить прогресс из аккаунта: {progress.loadError}. Пока его нет, текущие квесты не посчитать.</span>
          <button type="button" className="btn small" onClick={progress.reload}>Повторить</button>
        </div>
      )}
      {visitor === 'empty' && (
        <div className="alert info ux-home-alert">
          <span><b>Квесты не отмечены.</b> Ниже всё, что открыто с самого начала игры.</span>
          <a className="btn small" href="#/quests">Отметить квесты</a>
        </div>
      )}
      {visitor === 'novice' && (
        <div className="hero r6-hero ux-home-hello">
          <HeroRadar />
          <h2>Справочник по Таркову на русском</h2>
          <p>Отметьте свои квесты, и сайт подскажет, на какую карту идти.</p>
          <div className="ux-home-hello-go">
            <a className="btn" href="#/quests">Отметить квесты</a>
            <button type="button" className="linkbtn" onClick={() => setStartN((n) => n + 1)}>С чего начать</button>
          </div>
        </div>
      )}

      <div className="ux-home-now" key="now">
        <div className="ux-home-head">
          <h1>Сейчас</h1>
          <span className="ux-home-sum">
            {doneN > 0
              ? <><span className="ux-home-sum-more">{mode === 'pve' ? 'PvE' : 'PvP'}, </span>{plural(doneN, ['выполнен', 'выполнено', 'выполнено'])} <b>{doneN}</b><span className="ux-home-sum-more"> {plural(doneN, QUESTS)}</span></>
              : mode === 'pve' ? 'PvE' : 'PvP'}
          </span>
          <LevelField done={progress.done} canEdit={progress.canEdit} setMarks={progress.setMarks} />
        </div>
        {fail && <State loading={false} error={`список квестов не загрузился (${fail}), поэтому текущие задания не посчитать`} />}
        <div className="ux-home-cols">
          <div className="ux-home-main">
            {!progress.loadError && <section aria-labelledby="ux-home-go">
              <h2 id="ux-home-go">Куда идти</h2>
              <RaidHeader rows={known ? mapRows : null} busy={busy} goMap={cur.pick} />
            </section>}
            {known && <Taken taken={taken} openN={current.length} canEdit={progress.canEdit} onDone={markDone} />}
          </div>
          <div className="ux-home-side"><StoryNow /></div>
        </div>
      </div>

      <QuickActions />
      <NewsRow />

      <div className="ux-home-folds">
        <Fold head={<FoldHead title="Статистика рейдов" text="По логам игры" />}><RaidStats mode={mode} /></Fold>
        <div ref={startRef} className="ux-home-start">
          <Fold key={startN} open={startN > 0} head={<FoldHead title="С чего начать" text="Режим, вход и первые отметки" />}><StartSteps /></Fold>
        </div>
        <Fold head={<FoldHead title="Все разделы" text="Что есть на сайте" />}>
          {GROUPS.map((g) => (
            <div key={g.title} className="nav-group">
              <h2>{g.title}{g.text && <span className="muted small nav-group-sub">{g.text}</span>}</h2>
              <div className="cards nav-cards">
                {g.items.map((s) => (
                  <a key={s.href} href={s.href} className="card section-card">
                    <span className="big-icon"><Icon name={s.icon} size={22} /></span>
                    <span className="section-body">
                      <span className="title">{s.title}</span>
                      <span className="muted small r5-sec-text">{s.text}</span>
                    </span>
                  </a>
                ))}
              </div>
            </div>
          ))}
        </Fold>
      </div>
    </section>
  );
}

const FoldHead = ({ title, text }: { title: string; text: string }) => (
  <span className="ux-home-fold"><b>{title}</b><span>{text}</span></span>
);

/** Взятые квесты (отметка «взят» и открыты сейчас): отметить выполненным в один клик */
function Taken({ taken, openN, canEdit, onDone }: { taken: CurTask[]; openN: number; canEdit: boolean; onDone: (t: QuestTask) => void }) {
  // Отмеченная строка исчезает вместе с фокусом: переводим его на следующий квест, а если их нет — на ссылку
  const box = useRef<HTMLElement>(null);
  const at = useRef(-1);
  useEffect(() => {
    if (at.current < 0) return;
    const checks = box.current?.querySelectorAll<HTMLElement>('.pg-check');
    const next = checks?.length ? checks[Math.min(at.current, checks.length - 1)] : box.current?.querySelector<HTMLElement>('.ux-home-all');
    at.current = -1;
    next?.focus({ preventScroll: true });
  }, [taken]);
  return (
    <section aria-labelledby="ux-home-taken" ref={box}>
      <div className="ux-home-row">
        <h2 id="ux-home-taken">Взятые квесты</h2>
        <a className="link ux-home-all" href="#/quests">{taken.length > TAKEN_MAX ? `Все ${taken.length} в «Квестах»` : 'Открыть «Квесты»'}</a>
      </div>
      {taken.length ? (
        <ul className="ux-home-taken">
          {taken.slice(0, TAKEN_MAX).map((t, i) => (
            <li key={t.id}>
              <label className="rp-check ux-home-check" title="Отметить выполненным">
                <input type="checkbox" className="pg-check" checked={false} disabled={!canEdit} onChange={() => { at.current = i; onDone(t); }} aria-label={`Выполнен: ${t.name}`} />
              </label>
              <span className="ux-home-q">{t.name}</span>
              <span className="ux-home-q-sub">{t.trader}{t.maps?.length ? `, ${t.maps.join(', ')}` : ''}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ux-home-none">
          {openN ? `Вы не отметили, что взяли у торговцев. Сейчас открыто ${openN} ${plural(openN, QUESTS)}: отметьте взятые, и они появятся здесь.`
            : 'Открытых квестов нет. Проверьте уровень вверху и отметки в «Квестах».'}
        </p>
      )}
    </section>
  );
}

/** Одна строка свежей новости */
function NewsRow() {
  const { data } = useNews();
  const now = useClock();
  const line = useMemo(() => newsLine(data, now), [data, now]);
  if (!line) return null;
  return (
    <a className="ux-home-news" href="#/news">
      <span className="ux-home-news-tag">{line.tag}</span>
      <span className="ux-home-news-title">{line.title} <Draft on={line.draft} /></span>
      <span className="ux-home-news-when">{line.when}</span>
    </a>
  );
}

/** Первые шаги для новичка: режим, вход, отметки, план на рейд */
function StartSteps() {
  const a = useAuth();
  const mode = getGameMode() === 'pve' ? 'PvE' : 'PvP';
  const signedIn = a.status === 'allowed';
  return (
    <ol className="nav-steps">
      <li>
        <b>Выберите режим: PvP или PvE.</b> Сейчас — <b>{mode}</b>. Переключатель вверху экрана.
        <span className="muted"> PvP — обычный онлайн с живыми игроками, PvE — против ботов. Цены, квесты и отметки у режимов свои.</span>
      </li>
      <li className={signedIn ? 'done' : ''}>
        {a.status === 'off' || a.status === 'app' ? (
          <><b>Отметки хранятся на этом устройстве.</b><span className="muted"> Вход через Discord и общий прогресс с командой — на сайте.</span></>
        ) : signedIn ? (
          <><b>Вы вошли как {a.name}.</b><span className="muted"> Отметки сохраняются в аккаунте, друзья из команды видят ваш прогресс в квестах.</span></>
        ) : a.status === 'denied' ? (
          <><b>Вы вошли, но этого аккаунта нет в списке игроков.</b><span className="muted"> Попросите того, кто ведёт сайт, добавить вас. Пока отметки хранятся только на этом устройстве.</span></>
        ) : a.status === 'loading' ? (
          <><b>Проверяем вход…</b><span className="muted"> Вход через Discord сохраняет отметки в аккаунте и показывает ваш прогресс друзьям по команде.</span></>
        ) : a.status === 'error' && a.userId ? (
          <><b>Не удалось проверить доступ.</b><span className="muted"> Проверьте интернет и обновите страницу. Пока отметки хранятся только на этом устройстве.</span></>
        ) : (
          <>
            <b>Войдите через Discord</b> (кнопка «Войти» вверху экрана) — отметки сохранятся в аккаунте, а друзья по команде увидят, какие квесты у вас уже сделаны.
            <span className="muted"> Без входа всё работает, но отметки остаются только на этом устройстве.</span>
          </>
        )}
      </li>
      <li>
        <b>Отметьте, что уже сделано,</b> в <a className="link nav-inline" href="#/quests">Квестах</a>: уровень и выполненные задания.
        <span className="muted"> Тогда сайт поймёт, какие задания открыты у вас сейчас.</span>
      </li>
      <li>
        <b>Перед рейдом нажмите на карту в блоке «Сейчас»:</b> откроется <a className="link nav-inline" href="#/raid">Рейд</a> с квестами, выходами и списком, что взять.
      </li>
      {desktop && (
        <li>
          <b>Включите <a className="link nav-inline" href="#/guides/desktop">связь с игрой</a>:</b> программа покажет вашу позицию на карте и сама выберет карту рейда.
        </li>
      )}
    </ol>
  );
}
