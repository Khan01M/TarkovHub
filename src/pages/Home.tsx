import { useEffect, useMemo, useRef, useState } from 'react';
import { useData, Img } from '../ui';
import { rub, loadItems, getGameMode } from '../api';
import { useProgress } from '../progress';
import { useAuth, signIn } from '../auth';
import { hasTerminalProgress, personalSteps, summarize } from '../terminal';
import { desktop } from '../position';
import { Icon, IconName } from '../icons';
import { GROUPS as G } from '../routes';
import ItemModal, { useLazyNeeds } from '../components/ItemModal';
import type { Item } from '../api';
import { plural } from '../components/PageHeader';
import { doneQuestCount, topLootPerSlot } from '../viewState';
import { heroCta } from '../homeHero';
import StoryNow from '../components/StoryNow';
import NewsEvents from '../components/NewsEvents';
import HeroRadar from '../components/HeroRadar';
import { useCountUp } from '../components/useCountUp';

type Section = { href: string; title: string; text: string; icon: IconName };
const GROUPS: { title: string; text: string; items: Section[] }[] = [
  {
    ...G.progress,
    items: [
      { href: '#/overview', title: 'Обзор', text: 'Текущие задания: на какую карту идти и что взять с собой', icon: 'overview' },
      { href: '#/quests', title: 'Квесты', text: 'Все задания торговцев. Здесь отмечаете выполненное', icon: 'quests' },
      { href: '#/hideout', title: 'Убежище', text: 'Что нужно для улучшений — какие предметы не продавать', icon: 'hideout' },
      { href: '#/story', title: 'Сюжет', text: 'Все 10 глав: как начать, что делать, развилки и концовки', icon: 'story' },
      { href: '#/terminal', title: 'Терминал', text: 'Финал сюжета: пропуск, переход с Берега, готовность команды', icon: 'terminal' },
    ],
  },
  {
    ...G.raid,
    items: [
      { href: '#/maps', title: 'Карты', text: desktop ? 'Выходы, спавны, точки заданий и ваша позиция в рейде' : 'Выходы, спавны и точки заданий', icon: 'maps' },
      { href: '#/bosses', title: 'Боссы', text: 'Где появляются, с каким шансом и какой охраной', icon: 'bosses' },
      { href: '#/weapons', title: 'Оружие и патроны', text: 'Какой патрон пробивает броню, отдача и эргономика стволов', icon: 'weapons' },
      { href: '#/market', title: 'Барахолка', text: 'Сколько стоит предмет и кому его выгоднее продать', icon: 'market' },
    ],
  },
  {
    ...G.useful,
    items: [
      { href: '#/guides', title: 'Гайды', text: 'Механики, заработок, лечение — для новичков и не только', icon: 'guides' },
      { href: '#/promo', title: 'Промокоды', text: 'Рабочие коды на снаряжение и как их активировать', icon: 'promo' },
    ],
  },
];

const START_KEY = 'nav:startHidden';
// Ответ Supabase с ошибкой signIn сам кладёт в состояние auth; исключение (например, не загрузился модуль) — только в консоль
const login = () => { signIn().catch((e) => console.warn('signIn:', e)); };

export default function Home() {
  const { data, loading } = useData(loadItems);
  // Чип «Терминал X/Y» — только по отметкам прогресса, без загрузки данных tarkov.dev
  const progress = useProgress(getGameMode());
  // Показываем, только когда прогресс точно загружен: иначе у вошедшего игрока сначала мелькнут локальные отметки
  const who = progress.source === 'account' ? 'a:' + progress.auth.userId : 'local';
  const sawLoading = useRef('');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (progress.source !== 'account') { setReady(progress.auth.status !== 'loading'); return; }
    if (progress.loading) { sawLoading.current = who; setReady(false); return; }
    setReady(sawLoading.current === who && !progress.loadError);
  }, [who, progress.source, progress.loading, progress.loadError, progress.auth.status]);
  const term = useMemo(() => (ready && hasTerminalProgress(progress.done) ? summarize(personalSteps(progress.done)) : null), [ready, progress.done]);
  const top = useMemo(() => topLootPerSlot<Item>(data?.items || []), [data]);
  const [open, setOpen] = useState<Item | null>(null);
  const lazy = useLazyNeeds(!!open);
  const [hideStart, setHideStart] = useState(() => { try { return localStorage.getItem(START_KEY) === '1'; } catch { return false; } });
  const toggleStart = (v: boolean) => { setHideStart(v); try { if (v) localStorage.setItem(START_KEY, '1'); else localStorage.removeItem(START_KEY); } catch { /* ignore */ } };
  // Вернувшийся игрок — есть выполненные квесты. Решаем только по загруженному прогрессу.
  // Ряд кнопок hero есть сразу (кнопка входа/«Обзора», «С чего начать?»), ряд чипов держит место до решения — страница не прыгает.
  // Сам блок раскрывается автоматически только без аккаунта (решение мгновенное); у вошедшего — по ссылке.
  const doneN = useMemo(() => (ready ? doneQuestCount(progress.done) : 0), [ready, progress.done]);
  const returning = ready && doneN > 0;
  const [showStart, setShowStart] = useState(false); // «С чего начать?» нажата в этот заход
  const decided = ready || !!progress.loadError; // прогресс не загрузился — ведём себя как раньше (по «Скрыть»)
  const startOpen = showStart || (decided && !returning && !hideStart && progress.source !== 'account');
  const openStart = () => { if (hideStart) toggleStart(false); setShowStart(true); };
  const closeStart = () => { toggleStart(true); setShowStart(false); };

  const cta = heroCta(progress.auth);
  // Ряд чипов: пока прогресс не решён, его место держим пустым (у вошедшего чипы появятся после загрузки — без прыжка кнопок)
  const chips = returning || !!term || desktop;
  const termTitle = term ? `До Терминала: ${term.done} из ${term.total}${term.next ? `, дальше: ${term.next.label}` : ' — всё готово'}` : '';

  return (
    <section>
      <div className="hero r5-hero r6-hero">
        <HeroRadar />
        <h1>Справочник по Таркову на русском</h1>
        <p className="r5-hero-lead">Квесты с трекером, карты, боссы и цены — для вас и друзей.</p>
        <div className="r5-hero-actions">
          {cta === 'login' && <button type="button" className="btn r5-cta" onClick={login}>Войти через Discord</button>}
          {cta === 'overview' && <a className="btn r5-cta" href="#/overview">Открыть Обзор →</a>}
          {cta === 'wait' && <span className="r5-cta r5-cta-wait" aria-hidden="true" />}
          {!startOpen && <button type="button" className="linkbtn r5-start-link" onClick={openStart}>С чего начать?</button>}
        </div>
        {(chips || !decided) && (
          <div className="r5-chips">
            {returning && (
              <a className="r5-chip" href="#/quests">
                <b>{getGameMode() === 'pve' ? 'PvE' : 'PvP'}</b> · выполнено <Count value={doneN} />
                <span className="nav-sr"> {plural(doneN, ['квест', 'квеста', 'квестов'])}</span>
              </a>
            )}
            {term && (
              <a className="r5-chip" href="#/terminal" title={termTitle} aria-label={termTitle}>
                Терминал <b><Count value={term.done} />/{term.total}</b>
              </a>
            )}
            {desktop && <span className="r5-chip r5-chip-info" title="Позиция в рейде появится на карте после скриншота">Связь с игрой</span>}
          </div>
        )}
      </div>
      <StoryNow where="home" />
      <NewsEvents />
      {startOpen && <StartSteps onHide={closeStart} />}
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
      {/* Лента в конце страницы: под ней только подвал, а высота зарезервирована заглушками — кнопки разделов не сдвигаются */}
      {(loading || top.length > 0) && (
        <div className="nav-group">
          <h2>Дорогой лут сейчас <span className="muted small nav-group-sub">цена за клетку рюкзака: что выгоднее нести из рейда</span></h2>
          <div className="r5-loot" aria-busy={loading && !top.length}>
            {top.length > 0
              ? top.map((i) => (
                <button type="button" key={i.id} className="card r5-loot-card" onClick={() => setOpen(i)}>
                  <Img src={i.iconLink} alt="" size={48} letter={i.name} />
                  <span className="r5-loot-name">{i.name}</span>
                  <span className="price">{rub(i.perSlot)}</span>
                  <span className="muted small">{i.slots > 1 ? `за клетку · ${i.slots} кл.` : 'за 1 клетку'}</span>
                </button>
              ))
              : Array.from({ length: 6 }, (_, k) => <span key={k} className="skeleton r5-loot-card" />)}
            {top.length > 0 && <a className="card r5-loot-card r5-loot-more" href="#/market">Вся барахолка →</a>}
          </div>
        </div>
      )}
      {lazy.loader}
      {open && <ItemModal item={open} allItems={data?.items} needs={lazy.needs} onClose={() => setOpen(null)} onOpen={setOpen} />}
    </section>
  );
}

/** Число набегает от 0 (useCountUp); скринридер получает сразу итог, а не каждый кадр */
function Count({ value }: { value: number }) {
  const shown = useCountUp(value);
  return <><span className="r6-num" aria-hidden="true">{shown}</span><span className="nav-sr">{value}</span></>;
}

/** Первые шаги для новичка: режим, вход, отметки, план на рейд */
function StartSteps({ onHide }: { onHide: () => void }) {
  const a = useAuth();
  const mode = getGameMode() === 'pve' ? 'PvE' : 'PvP';
  const signedIn = a.status === 'allowed';
  return (
    <div className="card nav-start r5-start">
      <div className="ov-head">
        <h2 className="nav-start-title">С чего начать</h2>
        <button className="linkbtn small" onClick={onHide}>Скрыть</button>
      </div>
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
              <b>Войдите через Discord</b> (кнопка выше) — отметки сохранятся в аккаунте, а друзья по команде увидят, какие квесты у вас уже сделаны.
              <span className="muted"> Без входа всё работает, но отметки остаются только на этом устройстве.</span>
            </>
          )}
        </li>
        <li>
          <b>Отметьте, что уже сделано,</b> в <a className="link nav-inline" href="#/quests">Квестах</a>: уровень и выполненные задания.
          <span className="muted"> Тогда сайт поймёт, какие задания открыты у вас сейчас.</span>
        </li>
        <li>
          <b>Перед рейдом откройте <a className="link nav-inline" href="#/overview">Обзор</a>:</b> на какую карту идти и какие ключи и маркеры взять.
          <span className="muted"> Выходы и точки заданий — на <a className="link nav-inline" href="#/maps">Картах</a>.</span>
        </li>
      </ol>
    </div>
  );
}
