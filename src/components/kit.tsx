// Общий набор элементов нового вида сайта. К убежищу не привязан: только props и классы k-* (styles/hideout-kit.css).
// Sheet — панель (сбоку на ПК, шторка снизу на телефоне), Tabs, Status, Reqs, ItemTile, Pips, LevelPicker, Section.
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode, MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Img } from '../ui';
import type { Item } from '../api';

/** Подписка на медиазапрос */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (f) => { const m = window.matchMedia(query); m.addEventListener('change', f); return () => m.removeEventListener('change', f); },
    () => window.matchMedia(query).matches, () => false);
}
/** Панель помещается сбоку, не закрывая страницу целиком */
export const WIDE = '(min-width: 1000px)';

// ---------- панель ----------
type SheetProps = {
  title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode;
  /** Имя для чтения с экрана */
  label: string;
  /** Поверх открыто другое окно (предмет) — Esc и фокус принадлежат ему */
  covered?: boolean;
  /** Сменилось — возвращаем прокрутку в начало и фокус в заголовок */
  resetKey?: string;
};
const LinkCtx = createContext<((href: string) => void) | null>(null);

/** Ссылка изнутри панели: сначала панель закрывается (и снимает свою запись «Назад»), потом идёт переход */
export function SheetLink({ href, className, children, before }: { href: string; className?: string; children: ReactNode; before?: () => void }) {
  const go = useContext(LinkCtx);
  const click = (e: MouseEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    before?.();
    if (go) { e.preventDefault(); go(href); }
  };
  return <a href={href} className={className} onClick={click}>{children}</a>;
}

export function Sheet(props: SheetProps) {
  const wide = useMedia(WIDE);
  return createPortal(wide ? <SidePanel {...props} /> : <BottomSheet {...props} />, document.body);
}

function SidePanel(p: SheetProps) {
  return (
    <LinkCtx.Provider value={null}>
      <Body {...p} close={p.onClose} className="k-side" />
    </LinkCtx.Provider>
  );
}

let seq = 0;
/** «Назад» закрывает шторку. Своя запись в истории вместо useModalHistory: над шторкой открывается окно предмета,
 *  и его «Назад» не должно закрывать шторку — мы вернулись к своей записи, значит она ещё открыта. */
function useSheetHistory(onClose: () => void) {
  const cb = useRef(onClose), id = useRef('');
  cb.current = onClose;
  useEffect(() => {
    const my = id.current = `${Date.now()}-${++seq}`;
    const mine = () => window.history.state?.kSheet === my;
    let gone = false;
    const pop = () => { if (!gone && !mine()) { gone = true; cb.current(); } };
    window.history.pushState({ ...(window.history.state || {}), kSheet: my }, '');
    window.addEventListener('popstate', pop);
    return () => { window.removeEventListener('popstate', pop); if (!gone && mine()) window.history.back(); };
  }, []);
  return useCallback(() => { if (window.history.state?.kSheet === id.current) window.history.back(); else cb.current(); }, []);
}

function BottomSheet(p: SheetProps) {
  const href = useRef<string | null>(null);
  const close = useSheetHistory(() => { p.onClose(); if (href.current) location.hash = href.current; });
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);
  return (
    <LinkCtx.Provider value={(h) => { href.current = h; close(); }}>
      <div className="k-back" onClick={close} />
      <Body {...p} close={close} modal className="k-bottom" />
    </LinkCtx.Provider>
  );
}

const FOCUSABLE = 'a[href],button:not(:disabled),input:not(:disabled),select,summary,[tabindex="0"]';
function Body({ title, sub, label, children, covered, resetKey, close, modal, className }: SheetProps & { close: () => void; modal?: boolean; className: string }) {
  const box = useRef<HTMLDivElement>(null), head = useRef<HTMLHeadingElement>(null), body = useRef<HTMLDivElement>(null);
  const live = useRef({ close, covered }); live.current = { close, covered };
  useEffect(() => {
    // Фокус возвращаем туда, откуда открыли; если элемента уже нет — ничего
    const from = document.activeElement as HTMLElement | null;
    const key = (e: KeyboardEvent) => {
      if (live.current.covered || e.defaultPrevented) return;
      if (e.key === 'Escape') { live.current.close(); return; }
      if (e.key !== 'Tab' || !modal || !box.current) return;
      const f = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent);
      if (!f.length) return;
      const a = document.activeElement;
      if (e.shiftKey ? a === f[0] || a === head.current : a === f[f.length - 1]) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); if (from?.isConnected) from.focus({ preventScroll: true }); };
  }, [modal]);
  // После запоминания, откуда открыли: иначе «откуда» — уже сам заголовок
  useEffect(() => { head.current?.focus({ preventScroll: true }); if (body.current) body.current.scrollTop = 0; }, [resetKey]);
  return (
    <div ref={box} className={`k-sheet ${className}`} role="dialog" aria-modal={modal || undefined} aria-label={label}>
      <div className="k-sheet-head">
        <div className="k-grow">
          <h2 ref={head} tabIndex={-1}>{title}</h2>
          {sub && <div className="k-sub">{sub}</div>}
        </div>
        <button type="button" className="k-x" onClick={close} aria-label="Закрыть"><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M4 4L16 16M16 4L4 16" /></svg></button>
      </div>
      <div className="k-sheet-body" ref={body}>{children}</div>
    </div>
  );
}

// ---------- вкладки ----------
export type TabItem = { id: string; label: string; href: string; count?: ReactNode };
/** Вкладки-ссылки: у каждой свой адрес, работает «Назад» */
export function Tabs({ items, value, label }: { items: TabItem[]; value: string; label: string }) {
  return (
    <nav className="k-tabs" aria-label={label}>
      {items.map((t) => (
        <a key={t.id} href={t.href} aria-current={t.id === value ? 'page' : undefined}>{t.label}{t.count != null && <span className="k-num">{t.count}</span>}</a>
      ))}
    </nav>
  );
}
/** Переключатель на месте, без адреса */
export function Seg<T extends string>({ items, value, onChange, label }: { items: [T, ReactNode][]; value: T; onChange: (v: NoInfer<T>) => void; label: string }) {
  return (
    <div className="k-seg" role="group" aria-label={label}>
      {items.map(([v, l]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

// ---------- статус ----------
export type StatusKind = 'open' | 'locked' | 'done' | 'unsure';
const MARK: Record<StatusKind, string> = {
  open: 'M3 8.5L6.5 12L13 4.5', done: 'M3 8.5L6.5 12L13 4.5', locked: 'M4 7.5H12V13.5H4ZM5.5 7.5V5a2.5 2.5 0 0 1 5 0V7.5', unsure: 'M5.5 6a2.5 2.5 0 1 1 3.6 2.2Q8 8.8 8 10M8 12.5V13',
};
/** Доступно, закрыто, построено, не подтверждено — значок и слово, не только цвет */
export function Status({ kind, children }: { kind: StatusKind; children: ReactNode }) {
  return <span className={`k-status k-${kind}`}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d={MARK[kind]} /></svg>{children}</span>;
}

// ---------- требования ----------
export type Req = { ok: boolean | null; text: ReactNode; note?: ReactNode; href?: string; before?: () => void; onClick?: () => void };
/** Список условий: выполнено, не выполнено, неизвестно (сайт не может проверить) */
export function Reqs({ list }: { list: Req[] }) {
  return (
    <ul className="k-reqs">
      {list.map((r, i) => (
        <li key={i} className={r.ok ? 'ok' : r.ok === null ? 'na' : 'no'}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">{r.ok ? <path d={MARK.open} /> : <rect x="3.5" y="3.5" width="9" height="9" />}</svg>
          <span>
            <span className="k-sr">{r.ok ? 'Выполнено: ' : r.ok === null ? 'Проверьте сами: ' : 'Не выполнено: '}</span>
            {r.href ? <SheetLink href={r.href} className="link" before={r.before}>{r.text}</SheetLink> : r.onClick ? <button type="button" className="k-link" onClick={r.onClick}>{r.text}</button> : r.text}
            {r.note && <small>{r.note}</small>}
          </span>
        </li>
      ))}
    </ul>
  );
}

// ---------- предмет ----------
/** Имя предмета в плитке: полное, если короткое, иначе игровое сокращение */
export const shortTitle = (it?: Item) => (!it ? 'Предмет' : it.name.length <= 26 ? it.name : it.shortName || it.name);
export function ItemTile({ item, name, count, got, fir, tag, onClick }: {
  item?: Item; name?: string; count?: ReactNode; got?: boolean; fir?: boolean; tag?: ReactNode; onClick?: () => void;
}) {
  const full = item?.name || name || 'Предмет';
  return (
    <button type="button" className={`k-item ${got ? 'got' : ''}`} onClick={onClick} disabled={!onClick} title={full}>
      <Img src={item?.iconLink} alt={full} size={40} />
      <span className="k-item-name">{name || shortTitle(item)}</span>
      <span className="k-item-meta">{count != null && <b className="k-num">{count}</b>}{fir && <span className="badge fir" title="Засчитают только найденный в рейде">из рейда</span>}{tag}</span>
    </button>
  );
}

// ---------- уровень ----------
/** Риски уровня: заполненные — построено */
export function Pips({ level, max }: { level: number; max: number }) {
  return <span className="k-pips" aria-hidden="true">{Array.from({ length: max }, (_, i) => <i key={i} className={i < level ? 'on' : ''} />)}</span>;
}
export function LevelPicker({ name, level, max, disabled, onChange, labelOf = (n) => (n ? `Построен уровень ${n}` : 'Не построен') }: {
  name: string; level: number; max: number; disabled?: boolean; onChange: (n: number) => void; labelOf?: (n: number) => string;
}) {
  return (
    <div className="k-levels" role="group" aria-label={name}>
      {Array.from({ length: max + 1 }, (_, lv) => (
        <button type="button" key={lv} disabled={disabled} className={lv > 0 && lv <= level ? 'past' : ''} aria-pressed={lv === level} onClick={() => onChange(lv)}
          aria-label={labelOf(lv)} title={labelOf(lv)}>{lv || '–'}</button>
      ))}
    </div>
  );
}

/** На узком экране подвести к результату действия, если он выше или ниже видимой части.
 *  Таймер: переход по адресу сам прокручивает страницу наверх, ждём, пока он закончит */
export const bringUp = (selector: string) => setTimeout(() => {
  const el = innerWidth <= 860 ? document.querySelector(selector) : null;
  const top = el?.getBoundingClientRect().top;
  if (el && top !== undefined && (top < 0 || top > innerHeight * 0.4)) el.scrollIntoView({ block: 'start' });
}, 60);

export function Section({ title, aside, children }: { title: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return <section className="k-sec"><div className="k-sec-head"><h3>{title}</h3>{aside && <span className="k-sub">{aside}</span>}</div>{children}</section>;
}

/** Раскрывающаяся строка: заголовок-кнопка и тело, тело рисуется только открытым */
export function Fold({ head, children, open: init }: { head: ReactNode; children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(!!init);
  return (
    <div className={`k-fold ${open ? 'open' : ''}`}>
      <button type="button" className="k-fold-head" aria-expanded={open} onClick={() => setOpen(!open)}>{head}<svg className="k-chev" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 6L8 11L13 6" /></svg></button>
      {open && <div className="k-fold-body">{children}</div>}
    </div>
  );
}
