import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { loadItems, loadTasks, loadMaps, loadTraders } from '../api';
import type { Item } from '../api';
import { GUIDES } from '../guides';
import { ROUTES } from '../routes';
import { Icon, IconName, ICON_NAMES } from '../icons';
import { Img } from '../ui';
import { useModalFocus, useModalHistory } from '../modalHistory';
import { K } from '../storage';
import { searchAll, flatHits, MIN_QUERY, Hit, SearchSource } from '../search';
import type { Act } from '../searchWords';
import ItemModal, { useLazyNeeds } from './ItemModal';

// Открыть поиск из любого места (быстрые действия на Главной): окно живёт в App и слушает это событие
const OPEN_EVENT = 'th:search';
export const openSearch = () => window.dispatchEvent(new Event(OPEN_EVENT));
/** App перемонтирует страницу: переход на тот же адрес (квест на «Квестах», карта на «Картах») */
export const REMOUNT_EVENT = 'th:remount';

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
};

function SearchGlyph({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" />
    </svg>
  );
}

/** Кнопка поиска в шапке и само окно. Клавиши: «/» и Ctrl+K (⌘K). */
export default function GlobalSearch() {
  const [open, setOpen] = useState(false);
  // Окно предмета — отдельно от окна поиска (у каждого своя запись в истории). Закрыли предмет — вернулись к найденному.
  const [item, setItem] = useState<Item | null>(null);
  const [lastQ, setLastQ] = useState('');
  const src = useSearchData(open || !!item);
  const lazy = useLazyNeeds(!!item);
  useEffect(() => {
    const onOpen = () => setOpen(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey) return;
      const k = e.key.toLowerCase();
      if ((k === 'k' || k === 'л') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); setOpen(true); return; }
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !isTyping(e.target) && !document.querySelector('.im-backdrop')) { e.preventDefault(); setOpen(true); }
    };
    addEventListener(OPEN_EVENT, onOpen); document.addEventListener('keydown', onKey);
    return () => { removeEventListener(OPEN_EVENT, onOpen); document.removeEventListener('keydown', onKey); };
  }, []);
  return (
    <>
      <button type="button" className="gs-open" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label="Поиск по сайту" title="Поиск по сайту (/ или Ctrl+K)">
        <SearchGlyph /><span className="gs-open-text">Поиск</span><kbd className="gs-open-kbd" aria-hidden="true">/</kbd>
      </button>
      {/* Окна — в body: шапка с backdrop-filter стала бы им рамкой для position: fixed */}
      {open && createPortal(<SearchDialog src={src} initial={lastQ} onClose={() => setOpen(false)}
        onItem={(it, q) => { setLastQ(q); setItem(it); }} onQuery={setLastQ} />, document.body)}
      {lazy.loader}
      {item && createPortal(<ItemModal item={item} allItems={src.items || undefined} needs={lazy.needs} onOpen={setItem}
        onClose={() => { setItem(null); setOpen(true); }} />, document.body)}
    </>
  );
}

type Loaded = Omit<SearchSource, 'routes'>;

type Src = { data: Loaded; items: Item[] | null; loading: boolean; failed: boolean; retry: () => void };
function useSearchData(active: boolean): Src {
  const [d, setD] = useState<Loaded>({ guides: GUIDES });
  const [items, setItems] = useState<Item[] | null>(null);
  const [pending, setPending] = useState(4);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [wasActive, setWasActive] = useState(false);
  const retry = () => { setPending(4); setFailed(false); setAttempt((n) => n + 1); };
  if (active !== wasActive) {
    setWasActive(active);
    // Первое открытие или прошлая загрузка сорвалась (не было сети) — грузим; удачные наборы придут из кэша
    if (active && (!attempt || (failed && !pending))) retry();
  }
  useEffect(() => {
    if (!attempt) return;
    let alive = true;
    const fail = (what: string) => (e: unknown) => { console.warn(`search ${what}:`, e); if (alive) setFailed(true); };
    const done = () => { if (alive) setPending((n) => n - 1); };
    // Данные грузятся при первом открытии окна (предметы тяжёлые, при старте сайта их не тянем); дальше — из кэша api.ts
    loadItems().then((r) => { if (alive) { setItems(r.items); setD((x) => ({ ...x, items: r.items })); } }).catch(fail('items')).finally(done);
    loadTasks().then((r) => { if (alive) setD((x) => ({ ...x, quests: r.tasks })); }).catch(fail('tasks')).finally(done);
    // Только торговцы с товаром: у Скупщика и Смотрителя страницы нет
    Promise.all([loadTraders(), loadItems()]).then(([t, r]) => {
      const sells = new Set(r.items.flatMap((i) => (i.offers || []).map((o) => o.trader)));
      if (alive) setD((x) => ({ ...x, traders: t.traders.filter((v) => sells.has(v.id)) }));
    }).catch(fail('traders')).finally(done);
    loadMaps().then((r) => { if (alive) setD((x) => ({ ...x, maps: r.maps, bosses: r.bosses })); }).catch(fail('maps')).finally(done);
    return () => { alive = false; };
  }, [attempt]);
  return { data: d, items, loading: pending > 0, failed, retry };
}

function SearchDialog({ src, initial, onClose, onItem, onQuery }: {
  src: Src; initial: string; onClose: () => void; onItem: (it: Item, q: string) => void; onQuery: (q: string) => void;
}) {
  const go = useRef<{ href?: string; item?: Item; before?: () => void; after?: () => void } | null>(null);
  const [q, setQ] = useState(initial);
  const qRef = useRef(q); qRef.current = q;
  // Закрылись — уходим по выбранному адресу или открываем предмет. Ждём, пока «Назад» снимет запись окна,
  // иначе оно отменит переход (а окно предмета сняло бы вместе с собой и поиск).
  const close = useModalHistory(() => {
    onClose();
    const g = go.current;
    if (!g) { onQuery(qRef.current); return; }
    if (g.item) { onItem(g.item, qRef.current); return; }
    g.before?.();
    if (g.href) {
      if (location.hash === g.href) dispatchEvent(new Event(REMOUNT_EVENT));
      else location.hash = g.href;
    }
    g.after?.();
  });
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useModalFocus(box);
  const { data, items, loading, failed, retry } = src;
  const groups = useMemo(() => searchAll(q, { routes: ROUTES, ...data }), [q, data]);
  const hits = useMemo(() => flatHits(groups), [groups]);
  useEffect(() => { setSel(0); }, [q]);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [close]);
  useEffect(() => { list.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  const pick = (h: Hit) => {
    if (h.kind === 'item') {
      const it = items?.find((x) => x.id === h.id);
      if (it) { go.current = { item: it }; close(); }
      return;
    }
    if (!h.href && !h.act) return;
    let before: (() => void) | undefined;
    let after: (() => void) | undefined;
    const act: Act | undefined = h.act;
    if (act?.type === 'pen') before = () => showAmmo(act.cls);
    if (act?.type === 'map') before = () => rememberMap(act.id);
    if (act?.type === 'scroll') after = () => scrollWhenReady(act.selector, location.hash);
    if (act?.type === 'theme') after = openThemeMenu;
    if (h.kind === 'quest') before = () => showQuest(h.title, h.sub || '');
    if (h.kind === 'map') before = () => rememberMap(h.id);
    go.current = { href: h.href, before, after };
    close();
  };
  const onKey = (e: ReactKeyboardEvent) => {
    if (!hits.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => (s + 1) % hits.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => (s - 1 + hits.length) % hits.length); }
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); pick(hits[sel]); }
  };

  const short = q.trim().length > 0 && q.trim().length < MIN_QUERY;
  const empty = q.trim().length >= MIN_QUERY && !hits.length;
  let i = -1;
  return (
    <div className="gs-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div ref={box} className="gs-dialog" role="dialog" aria-modal="true" aria-label="Поиск по сайту">
        <div className="gs-field">
          <SearchGlyph size={20} />
          <input ref={input} className="gs-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
            placeholder="Предмет, квест, карта, босс, раздел…" aria-label="Что найти" autoComplete="off" spellCheck={false}
            role="combobox" aria-expanded={hits.length > 0} aria-controls="gs-results" aria-activedescendant={hits.length ? `gs-hit-${sel}` : undefined} />
          <button type="button" className="gs-close" onClick={close} aria-label="Закрыть поиск">Esc</button>
        </div>
        <div className="gs-results" id="gs-results" ref={list} role="listbox" aria-label="Найдено">
          {!q.trim() && <p className="gs-note muted small">Цена и «нужен ли» — найдите предмет и откройте его. Квест откроется на странице «Квесты», карта — на схеме.</p>}
          {short && <p className="gs-note muted small">Ещё буква — и поищем предметы, квесты и карты.</p>}
          {groups.map((g) => (
            <div key={g.kind} className="gs-group" role="group" aria-label={g.title}>
              <div className="gs-group-title" aria-hidden="true">{g.title}</div>
              {g.hits.map((h) => {
                i += 1;
                const n = i;
                return (
                  <div key={g.kind + h.id} id={`gs-hit-${n}`} data-i={n} role="option" aria-selected={n === sel}
                    className={`gs-hit${n === sel ? ' on' : ''}`} onMouseMove={() => { if (sel !== n) setSel(n); }} onClick={() => pick(h)}>
                    <span className="gs-hit-ico">
                      {h.kind === 'item' ? <Img src={h.icon} alt="" size={32} letter={h.title} />
                        : h.icon && (ICON_NAMES as string[]).includes(h.icon) ? <Icon name={h.icon as IconName} size={18} />
                        : <Icon name={KIND_ICON[h.kind]} size={18} />}
                    </span>
                    <span className="gs-hit-body">
                      <span className="gs-hit-title">{h.title}</span>
                      {h.sub && <span className="muted small">{h.sub}</span>}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
          {loading && q.trim().length >= MIN_QUERY && <p className="gs-note muted small" role="status"><span className="spinner" aria-hidden="true" /> Загружаем предметы и квесты…</p>}
          {failed && !loading && <p className="gs-note muted small" role="status">Часть данных не загрузилась, найдётся не всё. <button type="button" className="linkbtn" onClick={retry}>Повторить</button></p>}
          {empty && !loading && !failed && <p className="gs-note muted small" role="status">Ничего не нашлось. Попробуйте короче или другим словом.</p>}
        </div>
        <div className="gs-foot muted small" aria-hidden="true"><kbd>↑</kbd><kbd>↓</kbd> выбрать · <kbd>Enter</kbd> открыть · <kbd>Esc</kbd> закрыть</div>
      </div>
    </div>
  );
}

const KIND_ICON: Record<Hit['kind'], IconName> = { action: 'more', route: 'home', item: 'market', quest: 'quests', map: 'maps', boss: 'bosses', guide: 'guides' };

/** Квест: на «Квестах» — поиск по названию у его торговца, среди всех квестов, без прочих фильтров */
function showQuest(name: string, trader: string) {
  try {
    sessionStorage.setItem(K.quests.q, name);
    for (const k of [K.quests.map, K.quests.kappa, K.quests.hideDone, K.quests.friendsDone]) sessionStorage.removeItem(k);
    localStorage.setItem('questsScope', 'all');
    if (trader) localStorage.setItem('questsTrader', trader);
  } catch { /* хранилище недоступно — просто откроем «Квесты» */ }
}

function rememberMap(id: string) {
  try { localStorage.setItem('mapById', id); } catch { /* ignore */ }
}

/** «Патроны» с выбранным классом брони, без прежних поиска и калибра */
function showAmmo(cls: string) {
  try {
    sessionStorage.setItem(K.weapons.tab, 'ammo');
    sessionStorage.removeItem(K.weapons.q + ':ammo');
    sessionStorage.removeItem(K.weapons.cal + ':ammo');
    sessionStorage.setItem(K.weapons.cal + ':ammo:pen', cls);
  } catch { /* хранилище недоступно — просто откроем «Оружие» */ }
}

/** Меню тем живёт в шапке (App) — открываем его же кнопкой */
const openThemeMenu = () => document.querySelector<HTMLButtonElement>('.theme-btn')?.click();

/** Прокрутить к блоку страницы, когда он появится (данные могут ещё грузиться); ушли со страницы — не ждём */
function scrollWhenReady(selector: string, hash: string, tries = 20) {
  setTimeout(() => {
    if (location.hash !== hash) return;
    const el = document.querySelector(selector);
    if (!el) { if (tries > 1) scrollWhenReady(selector, hash, tries - 1); return; }
    if (el instanceof HTMLDetailsElement) el.open = true;
    el.scrollIntoView({ block: 'center' });
  }, 150);
}
