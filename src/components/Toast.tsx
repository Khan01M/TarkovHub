// Короткие сообщения внизу/вверху экрана: toast('Снято: …', { undo }) из любого места, без провайдера.
// Хост (ToastHost) монтируется один раз в App.tsx. Одновременно виден один тост — новый заменяет старый.
import { useEffect, useState } from 'react';

export type ToastOptions = { undo?: () => void; ms?: number };
type Item = { id: number; msg: string; undo?: () => void };

const UNDO_MS = 5000;
const PLAIN_MS = 4000;

let current: Item | null = null;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const subs = new Set<(t: Item | null) => void>();

function set(t: Item | null) {
  clearTimeout(timer);
  current = t;
  subs.forEach((f) => f(t));
}

/** Показать сообщение; с undo — с кнопкой «Отменить» (~5 с). */
export function toast(msg: string, opts: ToastOptions = {}) {
  const t: Item = { id: ++seq, msg, undo: opts.undo };
  set(t);
  timer = setTimeout(() => { if (current === t) set(null); }, opts.ms ?? (opts.undo ? UNDO_MS : PLAIN_MS));
}

/** Убрать тост (смена страницы или режима: откат не должен сработать в другом месте) */
export function clearToast() {
  if (current) set(null);
}

export function ToastHost() {
  const [t, setT] = useState<Item | null>(current);
  useEffect(() => {
    subs.add(setT);
    setT(current);
    return () => { subs.delete(setT); };
  }, []);
  const undo = () => {
    if (!t?.undo) return;
    const f = t.undo;
    set(null);
    f();
  };
  // Контейнер живёт всегда, меняется только текст — иначе скринридеры не озвучат сообщение
  return (
    <div className={`nav-toast fb-toast${t ? ' on' : ''}`} role="status">
      {t && <span key={t.id} className="fb-toast-msg">{t.msg}</span>}
      {t?.undo && <button type="button" className="fb-toast-undo" onClick={undo}>Отменить</button>}
    </div>
  );
}
