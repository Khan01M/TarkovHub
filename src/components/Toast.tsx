// Короткие сообщения внизу/вверху экрана: toast('Не выполнен: …', { undo }) из любого места, без провайдера.
// Хост (ToastHost) монтируется один раз в App.tsx. Одновременно виден один тост — новый заменяет старый.
import { useEffect, useRef, useState } from 'react';

/** undo может вернуть 'busy' — откат сейчас невозможен (отметки загружаются): об этом скажем отдельным тостом */
export type ToastOptions = { undo?: () => unknown; ms?: number };
type Item = { id: number; msg: string; undo?: () => unknown; ms: number };

const UNDO_MS = 7000;
const PLAIN_MS = 4000;
const FADE_MS = 250; // как transition у .nav-toast: текст держим, пока тост гаснет

let current: Item | null = null;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let paused = false;
const subs = new Set<(t: Item | null) => void>();

function set(t: Item | null) {
  clearTimeout(timer);
  current = t;
  subs.forEach((f) => f(t));
}
function arm() {
  clearTimeout(timer);
  const t = current;
  if (t && !paused) timer = setTimeout(() => { if (current === t) set(null); }, t.ms);
}

/** Показать сообщение; с undo — с кнопкой «Отменить» (~7 с, пока на тост навели или он в фокусе — не гаснет). */
export function toast(msg: string, opts: ToastOptions = {}) {
  set({ id: ++seq, msg, undo: opts.undo, ms: opts.ms ?? (opts.undo ? UNDO_MS : PLAIN_MS) });
  arm();
}

/** Сейчас виден тост с «Отменить» — второстепенные подсказки его не заменяют */
export function hasUndoToast() {
  return !!current?.undo;
}

/** Убрать тост (смена страницы, режима или аккаунта: откат не должен сработать в другом месте) */
export function clearToast() {
  if (current) set(null);
}

export function ToastHost() {
  const [t, setT] = useState<Item | null>(current);
  // Последний тост остаётся в разметке, пока гаснет, — иначе он схлопнулся бы мгновенно
  const [last, setLast] = useState<Item | null>(current);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    subs.add(setT);
    setT(current);
    return () => { subs.delete(setT); };
  }, []);
  useEffect(() => {
    if (t) { setLast(t); return; }
    paused = false;
    const id = setTimeout(() => setLast(null), FADE_MS);
    return () => clearTimeout(id);
  }, [t]);
  const pause = () => { paused = true; clearTimeout(timer); };
  const resume = () => {
    // Фокус ещё внутри (например, на «Отменить») — ждём, пока уйдёт
    if (box.current?.contains(document.activeElement)) return;
    paused = false; arm();
  };
  const undo = () => {
    const f = t?.undo;
    if (!f) return;
    paused = false; // кнопка исчезнет вместе с фокусом, blur может не прийти
    set(null);
    // Откат не использован — даём нажать ещё раз, когда отметки догрузятся
    if (f() === 'busy') toast('Отметки ещё загружаются — нажмите «Отменить» ещё раз', { undo: f });
  };
  const show = t || last;
  // Контейнер живёт всегда, меняется только текст — иначе скринридеры не озвучат сообщение
  return (
    <div ref={box} className={`nav-toast fb-toast${t ? ' on' : ''}`} role="status"
      onPointerEnter={pause} onPointerDown={pause} onPointerLeave={resume} onFocus={pause} onBlur={() => setTimeout(resume, 0)}>
      {show && <span key={show.id} className="fb-toast-msg">{show.msg}</span>}
      {show?.undo && <button type="button" className="fb-toast-undo" onClick={undo} tabIndex={t ? 0 : -1}>Отменить</button>}
    </div>
  );
}
