// Кнопка «Назад» в браузере закрывает окно, а не уходит со страницы.
// При открытии кладём запись в историю (URL и хэш те же — хэш-роутер hashchange не получит),
// «Назад» её снимает (popstate) — окно закрывается. ✕/Esc/фон — шаг назад по истории.
import { useCallback, useEffect, useRef } from 'react';

const KEY = 'thModal';
let seq = 0;

export type HistoryLike = { readonly state: any; pushState(data: any, unused: string): void; back(): void };
export type WindowLike = {
  addEventListener(type: 'popstate', f: () => void): void;
  removeEventListener(type: 'popstate', f: () => void): void;
  setTimeout(f: () => void, ms: number): any;
  clearTimeout(id: any): void;
};

/** Управление записью истории для одного открытия окна. onClose вызывается ровно один раз. */
export function modalHistory(onClose: () => void, h: HistoryLike, w: WindowLike, fallbackMs = 400) {
  const id = `${Date.now()}-${++seq}`;
  let pushed = false;   // запись положили именно мы (history.state переживает F5 — на него не опираемся)
  let closing = false;
  let finished = false;
  let timer: any = null;
  const isCurrent = () => !!(h.state && h.state[KEY] === id);
  const finish = () => {
    if (finished) return;
    finished = true;
    if (timer != null) { w.clearTimeout(timer); timer = null; }
    w.removeEventListener('popstate', pop);
    onClose();
  };
  const pop = () => { pushed = false; finish(); };
  return {
    open() {
      try { h.pushState({ ...(h.state || {}), [KEY]: id }, ''); pushed = true; } catch { pushed = false; }
      w.addEventListener('popstate', pop);
    },
    /** ✕, Esc, фон. Если popstate не пришёл за fallbackMs — закрываем сами. */
    close() {
      if (closing || finished) return;
      closing = true;
      if (pushed && isCurrent()) {
        h.back();
        timer = w.setTimeout(() => { timer = null; pushed = false; finish(); }, fallbackMs);
      } else finish();
    },
    /** Размонтирование. Закрыли не мы (сменилась страница или режим) — убираем свою запись,
     *  если она ещё текущая, чтобы «Назад» не тратилось вхолостую. */
    dispose() {
      w.removeEventListener('popstate', pop);
      if (timer != null) { w.clearTimeout(timer); timer = null; }
      if (!closing && !finished && pushed && isCurrent()) h.back();
      pushed = false;
      finished = true;
    },
  };
}

/** Хук для окна: возвращает функцию закрытия для ✕/Esc/фона. onClose может меняться на каждый рендер. */
export function useModalHistory(onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const ctl = useRef<ReturnType<typeof modalHistory> | null>(null);
  useEffect(() => {
    const c = modalHistory(() => onCloseRef.current(), window.history, window);
    ctl.current = c;
    c.open();
    return () => { c.dispose(); if (ctl.current === c) ctl.current = null; };
  }, []);
  return useCallback(() => { if (ctl.current) ctl.current.close(); else onCloseRef.current(); }, []);
}
