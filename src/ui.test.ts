import { describe, it, expect, vi } from 'vitest';
import { onRetryAll, retryAll } from './ui';
import { ICON_NAMES } from './icons';

describe('retryAll — «Повторить» без своего обработчика', () => {
  it('вызывает все подписанные загрузки', () => {
    const a = vi.fn(), b = vi.fn();
    const offA = onRetryAll(a), offB = onRetryAll(b);
    retryAll();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    offA(); offB();
  });

  it('после отписки загрузка больше не вызывается', () => {
    const a = vi.fn();
    const off = onRetryAll(a);
    off();
    retryAll();
    expect(a).not.toHaveBeenCalled();
  });

  it('отписка во время повтора не ломает обход', () => {
    const calls: string[] = [];
    const offs: (() => void)[] = [];
    // как useData: при повторе ошибка сбрасывается и подписка снимается
    offs.push(onRetryAll(() => { calls.push('a'); offs[0](); }));
    offs.push(onRetryAll(() => { calls.push('b'); offs[1](); }));
    retryAll();
    expect(calls).toEqual(['a', 'b']);
    retryAll();
    expect(calls).toEqual(['a', 'b']);
  });
});

describe('иконки навигации', () => {
  it('есть все иконки, которые используют меню и Главная', () => {
    for (const n of ['home', 'overview', 'quests', 'maps', 'market', 'weapons', 'bosses', 'hideout', 'terminal', 'promo', 'guides', 'more']) {
      expect(ICON_NAMES).toContain(n);
    }
  });
});
