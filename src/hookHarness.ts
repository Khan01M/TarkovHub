// Только для тестов: запустить хук в окружении node (без jsdom). Компонент ничего не рисует, поэтому
// React DOM хватает пустого контейнера; события окна и документа — обычные EventTarget.
import { act, createElement, StrictMode, type ReactNode } from 'react';
import type { Root } from 'react-dom/client';

const g = globalThis as any;
g.IS_REACT_ACT_ENVIRONMENT = true;
const win = new EventTarget();
const doc = Object.assign(new EventTarget(), { nodeType: 9, visibilityState: 'visible', activeElement: null });
g.document ??= doc;
g.HTMLIFrameElement ??= class {}; // React проверяет фокус внутри iframe
if (!g.addEventListener) {
  g.addEventListener = win.addEventListener.bind(win);
  g.removeEventListener = win.removeEventListener.bind(win);
  g.dispatchEvent = win.dispatchEvent.bind(win);
}

const emptyBox = (): any => Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: g.document, textContent: '' });

export async function renderHook<T>(use: () => T, strict = false) {
  const { createRoot } = await import('react-dom/client');
  const out = { current: null as T, seen: [] as T[] };
  const Probe = () => { out.current = use(); out.seen.push(out.current); return null; };
  const root: Root = createRoot(emptyBox());
  const rerender = () => act(async () => { root.render(strict ? createElement(StrictMode, null, createElement(Probe)) : createElement(Probe)); });
  await rerender();
  return { out, rerender, unmount: () => act(async () => { root.unmount(); }) };
}

/** Смонтировать компонент, который сам ничего не рисует (фоновые вроде LogWatchApplier) */
export async function renderSilent<P extends object>(comp: (p: P) => ReactNode, props: P) {
  const { createRoot } = await import('react-dom/client');
  const root: Root = createRoot(emptyBox());
  const rerender = () => act(async () => { root.render(createElement(comp, props)); });
  await rerender();
  return { rerender, unmount: () => act(async () => { root.unmount(); }) };
}

/** Дать отработать промисам и эффектам */
export const settle = () => act(async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); });
/** Другая вкладка записала ключ: значение уже в localStorage, нам приходит событие */
export const otherTab = (key: string, value: string | null) => act(async () => {
  if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
  g.dispatchEvent(Object.assign(new Event('storage'), { key, newValue: value }));
});
/** Вернулись на вкладку */
export const comeBack = async () => { await act(async () => { g.document.dispatchEvent(new Event('visibilitychange')); }); await settle(); };
