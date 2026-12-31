import { useEffect, useRef, useState } from 'react';
import { ServerAlert } from './components/ServerStatus';
import { getGameMode, setGameMode, GAME_MODES, MODE_NAME, GameMode } from './api';
import Home from './pages/Home';
import Market from './pages/Market';
import Weapons from './pages/Weapons';
import Bosses from './pages/Bosses';
import Maps from './pages/Maps';
import Quests from './pages/Quests';
import Raid from './pages/Raid';
import Guides from './pages/Guides';
import Promo from './pages/Promo';
import Hideout from './pages/Hideout';
import Traders from './pages/Traders';
import Needs from './pages/Needs';
import Collector from './pages/Collector';
import Terminal from './pages/Terminal';
import Story from './pages/Story';
import News from './pages/News';
import ErrorBoundary from './components/ErrorBoundary';
import { ToastHost, toast, clearToast, hasUndoToast } from './components/Toast';
import LogWatchApplier from './components/LogWatchApplier';
import GlobalSearch, { REMOUNT_EVENT } from './components/GlobalSearch';
import { useAuth, signIn, signOut, recheckAuth } from './auth';
import { ownerLock, saveAlert } from './account';
import { useSaveState } from './progress';
import { failText } from './failText';
import { holidayOn, isHoliday, setHoliday } from './holiday';
import { Garland, Snow } from './components/Holiday';
import { THEMES, getTheme, setTheme, ThemeId } from './theme';
import { Icon } from './icons';
import { ROUTES, Route, RouteId, menuId, moreGroups, moreRoutes, resolveHash, routeById, shortName } from './routes';

// Компоненты страниц; подписи, иконки и группы разделов — в routes.ts
const PAGES: Record<RouteId, () => JSX.Element> = {
  home: Home, quests: Quests, raid: Raid, maps: Maps, market: Market, traders: Traders, weapons: Weapons,
  bosses: Bosses, hideout: Hideout, needs: Needs, collector: Collector, story: Story, terminal: Terminal, promo: Promo, guides: Guides, news: News,
};

// Роутинг через #hash — GitHub Pages отдаёт один index.html, поэтому обычные пути не подошли бы.
// Старый адрес (ALIASES) сразу меняем на новый: replaceState не добавляет запись, «Назад» не возвращает на старый.
// Делаем это до отрисовки страницы — она читает хвост адреса сама.
function useHash(): RouteId {
  const read = () => {
    const { id, redirect } = resolveHash(location.hash);
    if (redirect) history.replaceState(history.state, '', redirect);
    return id;
  };
  const [r, setR] = useState(read);
  useEffect(() => {
    const f = () => { setR(read()); window.scrollTo(0, 0); };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return r;
}

export default function App() {
  const route = useHash();
  const [mode, setMode] = useState<GameMode>(getGameMode());
  const modeNote = useRef(false);
  const auth = useAuth();
  const current = routeById(route);
  // Поиск ведёт на тот же адрес (квест на «Квестах», карта на «Картах») — страницу перемонтируем, чтобы она
  // прочитала новый выбор из хранилища
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    const f = () => { setVisit((n) => n + 1); window.scrollTo(0, 0); };
    addEventListener(REMOUNT_EVENT, f);
    return () => removeEventListener(REMOUNT_EVENT, f);
  }, []);
  const Page = PAGES[current.id];

  // Сменили страницу, режим или аккаунт — прежний тост гасим: его «Отменить» относится к прежней странице.
  // Подсказку о смене режима показываем уже после этого.
  useEffect(() => {
    clearToast();
    if (modeNote.current) {
      modeNote.current = false;
      toast(`Режим ${MODE_NAME[mode]}: цены, квесты и отметки прогресса — для ${MODE_NAME[mode]}.`);
    }
  }, [current.id, mode, auth.userId, auth.status]);
  const switchMode = (m: GameMode) => {
    if (m === mode) return;
    setGameMode(m); setMode(m); modeNote.current = true;
  };

  return (
    <div className="app">
      <header className="topbar">
        <a href="#/home" className="brand" title="На главную"><img src="./icon.svg" alt="" width={26} height={26} /> <span className="nav-brand-text">Tarkov Hub</span></a>
        <nav className="nav" aria-label="Разделы">
          {ROUTES.filter((r) => r.top).map((r) => (
            <a key={r.id} href={`#/${r.id}`} className={r.id === menuId(current.id) ? 'active' : ''} aria-current={ariaCurrent(r, current.id)}
              title={r.short ? r.label : undefined}>{shortName(r)}</a>
          ))}
        </nav>
        <MoreMenu variant="top" current={current.id} />
        <GlobalSearch key={mode} />
        <AuthButton mode={mode} />
        <ThemeButton />
        {/* Подпись «Режим» видна только на широком экране (ui-w1a.css); на телефоне — aria-label и title группы */}
        <div className="mode" role="group" aria-label="Режим игры"
          title="Режим игры. PvP — обычный онлайн, Сезон — сезонный персонаж PvP, PvE — против ботов. У каждого режима свои цены, квесты и отметки прогресса">
          <span className="mode-label" aria-hidden="true">Режим</span>
          {GAME_MODES.map((m) => (
            <button key={m} className={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => switchMode(m)}>{MODE_NAME[m]}</button>
          ))}
        </div>
        <Garland />
      </header>
      {current.id !== 'maps' && <Snow />}
      <ToastHost />
      {/* Слежение за папкой Logs: новые события применяются, пока открыт сайт, на любой странице */}
      <LogWatchApplier siteMode={mode} />
      <MarksAlert mode={mode} own={current.id === 'promo'} />
      <ServerAlert />
      <main className="content" key={current.id + mode + visit}>
        <ErrorBoundary key={current.id + mode + visit}>
          <Page />
        </ErrorBoundary>
      </main>
      <nav className="tabbar" aria-label="Разделы">
        {ROUTES.filter((r) => r.tab).map((r) => (
          <a key={r.id} href={`#/${r.id}`} className={r.id === menuId(current.id) ? 'active' : ''} aria-current={ariaCurrent(r, current.id)}>
            <span className="ti"><Icon name={r.icon} size={22} /></span><span>{shortName(r)}</span>
          </a>
        ))}
        <MoreMenu variant="tab" current={current.id} />
      </nav>
      <footer className="footer">
        Данные: <a href="https://tarkov.dev" target="_blank" rel="noreferrer">tarkov.dev</a> (открытый API).
        Неофициальный фан-проект, не связан с Battlestate Games.
      </footer>
    </div>
  );
}

/** Сама страница — page; открыт дочерний раздел — его родитель в меню отмечен как «внутри него» */
const ariaCurrent = (r: Route, current: RouteId) => (r.id === current ? 'page' : r.id === menuId(current) ? 'true' : undefined);

/** «Ещё»: на компьютере — выпадающий список у меню, на телефоне — панель над нижними вкладками, группами в две колонки */
function MoreMenu({ variant, current }: { variant: 'top' | 'tab'; current: RouteId }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const inside = moreRoutes(variant).find((r) => r.id === menuId(current));
  useEffect(() => { setOpen(false); }, [current]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const link = (r: Route) => (
    <a key={r.id} href={`#/${r.id}`} className={`nav-more-item${r === inside ? ' on' : ''}`} aria-current={ariaCurrent(r, current)}
      onClick={() => { setOpen(false); btn.current?.focus(); }}>
      <span className="nav-more-ico"><Icon name={r.icon} size={20} /></span>
      {variant === 'top'
        ? <span className="grow"><b>{r.label}</b><span className="muted small">{r.hint}</span></span>
        : <span className="nav-more-name">{r.label}</span>}
    </a>
  );
  return (
    // Ушли клавишей Tab за пределы меню — закрываем (нажатие мимо ловит pointerdown)
    <div className={`nav-more nav-more-${variant}`} ref={ref}
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false); }}>
      <button ref={btn} className={`nav-more-btn${inside ? ' active' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}
        aria-label={`Ещё разделы${inside ? `, открыт: ${inside.label}` : ''}`}>
        {variant === 'tab'
          ? <><span className="ti"><Icon name="more" size={22} /></span><span>{inside ? shortName(inside) : 'Ещё'}</span></>
          : <>{inside ? shortName(inside) : 'Ещё'} <span aria-hidden="true">▾</span></>}
      </button>
      {open && (
        <>
          {variant === 'tab' && <div className="nav-more-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />}
          <div className="nav-more-menu">
            {variant === 'top' ? moreRoutes('top').map(link) : moreGroups().map((g) => (
              <div key={g.id} className="nav-more-group" role="group" aria-labelledby={`nav-more-${g.id}`}>
                <div className="nav-more-cap" id={`nav-more-${g.id}`}>{g.title}</div>
                {g.items.map(link)}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** «Выйти»: не вышло (нет сети, вход остался на устройстве) — говорим честно, интерфейс остаётся в аккаунте.
 *  Кэш команды чистит progress.ts, когда вход действительно пропал. */
function logout() {
  signOut().then((ok) => { if (!ok) toast('Не удалось выйти — проверьте сеть и попробуйте ещё раз'); },
    (e) => { console.warn('signOut:', e); toast('Не удалось выйти — проверьте сеть и попробуйте ещё раз'); });
}

/** Почему отметки сейчас не меняются или не сохранились — на любой странице.
 *  own — страница сама говорит о сбое записи (Промокоды: там отметки сразу двух режимов) */
function MarksAlert({ mode, own }: { mode: GameMode; own: boolean }) {
  const a = useAuth();
  const lock = ownerLock(a);
  const local = useSaveState(mode, null);
  const account = useSaveState(mode, a.status === 'allowed' ? a.userId : null);
  const failed = a.status === 'allowed' && !!a.userId && !!account.unsaved && !!account.error;
  // Плашка вверху, а отметку ставят и внизу страницы: один раз на сбой говорим ещё и сообщением.
  // «Отменить» не затираем — ждём, пока погаснет
  const told = useRef(false);
  useEffect(() => { if (!account.unsaved) told.current = false; }, [account.unsaved]);
  useEffect(() => {
    if (!failed || told.current) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const say = () => {
      if (hasUndoToast()) { t = setTimeout(say, 500); return; }
      told.current = true;
      toast('Отметки не сохранились в аккаунт. Подробности вверху страницы', { ms: 7000 });
    };
    say();
    return () => clearTimeout(t);
  }, [failed]);
  const [slow, setSlow] = useState(false); // обычная проверка входа длится доли секунды — не мигаем
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (a.status !== 'loading') return;
    const t = setTimeout(() => setSlow(true), 1500);
    return () => clearTimeout(t);
  }, [a.status]);
  if (lock && a.status === 'loading') return slow ? <div className="alert info" role="status">{lock}.</div> : null;
  if (lock) {
    return (
      <div className="alert" role="status">{lock}. Причина: {failText(a.error)}. Проверяем снова сами, пока сайт открыт.{' '}
        <button className="btn small" disabled={busy} onClick={() => { setBusy(true); recheckAuth().finally(() => setBusy(false)); }}>{busy ? 'Проверяем…' : 'Повторить'}</button></div>
    );
  }
  const alert = saveAlert({ signedIn: a.status === 'allowed', own, local, account });
  if (!alert) return null;
  return (
    <div className="alert" role="alert">{alert.text}{' '}
      <button className="btn small" onClick={alert.who === 'account' ? account.retry : local.retry}>Повторить</button></div>
  );
}

function AuthButton({ mode }: { mode: GameMode }) {
  const a = useAuth();
  if (a.status === 'off') return null;
  if (a.status === 'loading') return <span className="auth muted small" role="status"><span className="spinner" aria-hidden="true" /><span className="nav-sr">Проверяем вход</span></span>;
  if (a.status === 'signedOut' || (a.status === 'error' && !a.userId)) {
    return (
      <button className="btn ghost small auth-btn nav-login" onClick={() => { signIn().catch((e) => console.warn('signIn:', e)); }}
        title={a.error ? `Ошибка входа: ${a.error}` : 'Вход через Discord: отметки квестов сохранятся в аккаунте и будут видны вашей команде'}>
        Войти<span className="nav-wide"> через Discord</span>
      </button>
    );
  }
  const why = a.status === 'denied' ? 'Этого аккаунта нет в списке игроков — отметки хранятся только на этом устройстве'
    : a.status === 'error' ? `Не удалось проверить доступ: ${a.error}` : `Вы вошли как ${a.name}. Отметки сохраняются в аккаунте`;
  return (
    <div className="auth" title={why}>
      <AuthAvatar src={a.avatar} name={a.name || ''} />
      {a.status === 'allowed' && a.userId && <SaveDot mode={mode} userId={a.userId} />}
      <span className="auth-name">{a.name}</span>
      {a.status === 'denied' && <span className="badge bad">нет доступа</span>}
      {a.status === 'error' && <span className="badge bad">ошибка</span>}
      <button className="linkbtn small nav-logout" onClick={logout} aria-label={`Выйти из аккаунта ${a.name || ''}`.trim()}>Выйти</button>
    </div>
  );
}

/** Значок «не сохранено» у аватара: отметки лежат в очереди дольше пары секунд (нет сети, сбой) или запись
 *  не удалась. Пока запрос просто идёт, не мигаем. Нажатие — отправить снова. */
const DOT_HINT = 'saveDotHint';

/** Аватар у кнопки «Выйти»; нет картинки или она не загрузилась — инициал */
function AuthAvatar({ src, name }: { src?: string; name: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  if (src && !broken) return <img src={src} alt="" width={24} height={24} className="avatar" onError={() => setBroken(true)} />;
  return <span className="avatar ph fb-avatar-ph" aria-hidden="true">{(name || '?').slice(0, 1).toUpperCase()}</span>;
}

function SaveDot({ mode, userId }: { mode: GameMode; userId: string }) {
  const { unsaved, error, retry } = useSaveState(mode, userId);
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!unsaved) { setLate(false); return; }
    const t = setTimeout(() => setLate(true), 2500);
    return () => clearTimeout(t);
  }, [unsaved]);
  const on = !!unsaved && !!(error || late);
  // Первый раз за сессию объясняем, что это за точка
  useEffect(() => {
    if (!on || error || hasUndoToast()) return; // о сбое скажет MarksAlert, «Отменить» не затираем
    try { if (sessionStorage.getItem(DOT_HINT)) return; sessionStorage.setItem(DOT_HINT, '1'); } catch { /* без sessionStorage — подсказываем каждый раз */ }
    toast('Отметки не сохранены — нажмите на точку, чтобы повторить');
  }, [on]);
  if (!on) return null;
  const label = 'Отметки ещё не сохранены — повторить';
  return (
    <button type="button" className={`fb-save-dot${error ? ' err' : ''}`} onClick={retry} title={error ? `${label} (${error})` : label} aria-label={label}>
      <span aria-hidden="true" />
    </button>
  );
}

function ThemeButton() {
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState<ThemeId>(getTheme());
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const holiday = holidayOn();
  const pick = (id: ThemeId) => { setTheme(id); setCur(id); setOpen(false); };
  return (
    <div className="theme" ref={ref}>
      <button className="theme-btn" onClick={() => setOpen(!open)} aria-haspopup="true" aria-expanded={open}
        title={`Оформление: ${THEMES.find((t) => t.id === cur)?.name}`} aria-label="Сменить оформление">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.9 1.8-1.8 0-.5-.2-.9-.5-1.3-.3-.3-.5-.8-.5-1.2 0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3Z" />
          <circle cx="7.5" cy="11" r="1.2" fill="currentColor" /><circle cx="10.5" cy="7.2" r="1.2" fill="currentColor" />
          <circle cx="15" cy="7.5" r="1.2" fill="currentColor" />
        </svg>
      </button>
      {open && (
        <div className="theme-menu" role="menu">
          {THEMES.map((t) => (
            <button key={t.id} role="menuitemradio" aria-checked={t.id === cur} className={`theme-item ${t.id === cur ? 'on' : ''}`} onClick={() => pick(t.id)}>
              {/* Превью красится переменными самой темы: отдельных цветов для меню нет */}
              <span className="theme-prev" data-theme={t.id} aria-hidden="true"><i /><i /><b /></span>
              <span>{t.name}{t.light && <small>светлая</small>}</span>
            </button>
          ))}
          {isHoliday(new Date()) && (
            <button role="menuitem" className="theme-item hol-toggle"
              onClick={() => { setHoliday(!holiday); setOpen(false); }}>
              {holiday ? 'Убрать новогоднее' : 'Вернуть новогоднее'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
