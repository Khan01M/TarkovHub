import { describe, expect, it, vi } from 'vitest';
import { modalHistory } from './modalHistory';

/** Подменённые history и window: стек записей, back() шлёт popstate асинхронно (как браузер) */
function fake(opts: { popOnBack?: boolean } = {}) {
  const stack: any[] = [null];
  let idx = 0;
  const listeners = new Set<() => void>();
  const timers = new Map<number, () => void>();
  let tid = 0;
  const queued: (() => void)[] = [];
  const h = {
    get state() { return stack[idx]; },
    pushState(data: any) { stack.splice(idx + 1); stack.push(data); idx++; },
    back() {
      if (idx === 0) return;
      queued.push(() => { idx--; if (opts.popOnBack !== false) listeners.forEach((f) => f()); });
    },
  };
  const w = {
    addEventListener: (_: 'popstate', f: () => void) => { listeners.add(f); },
    removeEventListener: (_: 'popstate', f: () => void) => { listeners.delete(f); },
    setTimeout: (f: () => void) => { timers.set(++tid, f); return tid; },
    clearTimeout: (id: number) => { timers.delete(id); },
  };
  return {
    h, w, stack: () => stack.slice(0, idx + 1), listeners,
    /** доставить отложенные back() */
    flush() { while (queued.length) queued.shift()!(); },
    /** «Назад» в браузере */
    userBack() { h.back(); this.flush(); },
    runTimers() { const fs = [...timers.values()]; timers.clear(); fs.forEach((f) => f()); },
    timers,
  };
}

describe('modalHistory', () => {
  it('open кладёт одну запись, «Назад» закрывает окно', () => {
    const f = fake(); const onClose = vi.fn();
    const m = modalHistory(onClose, f.h, f.w);
    m.open();
    expect(f.stack()).toHaveLength(2);
    f.userBack();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(f.stack()).toHaveLength(1);
    expect(f.listeners.size).toBe(0);
  });

  it('✕/Esc — шаг назад, закрытие по popstate, таймер снят', () => {
    const f = fake(); const onClose = vi.fn();
    const m = modalHistory(onClose, f.h, f.w);
    m.open();
    m.close();
    expect(onClose).not.toHaveBeenCalled();
    f.flush();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(f.timers.size).toBe(0);
    expect(f.stack()).toHaveLength(1);
  });

  it('двойной Esc — один шаг назад и одно закрытие', () => {
    const f = fake(); const onClose = vi.fn();
    const back = vi.spyOn(f.h, 'back');
    const m = modalHistory(onClose, f.h, f.w);
    m.open();
    m.close(); m.close();
    f.flush();
    m.close();
    expect(back).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('popstate не пришёл — закрываем по таймеру, поздний popstate не закрывает второй раз', () => {
    const f = fake({ popOnBack: false }); const onClose = vi.fn();
    const m = modalHistory(onClose, f.h, f.w);
    m.open();
    m.close();
    f.flush();
    expect(onClose).not.toHaveBeenCalled();
    f.runTimers();
    expect(onClose).toHaveBeenCalledTimes(1);
    f.listeners.forEach((l) => l());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('чужая запись в history.state (после F5) — не уходим назад, закрываем сразу', () => {
    const f = fake(); const onClose = vi.fn();
    const back = vi.spyOn(f.h, 'back');
    f.h.pushState({ thModal: 'old' });
    const m = modalHistory(onClose, f.h, f.w);
    m.open();
    f.h.pushState({ other: 1 }); // запись окна уже не текущая
    m.close();
    expect(back).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('размонтирование без закрытия убирает свою запись, если она текущая', () => {
    const f = fake(); const onClose = vi.fn();
    const m = modalHistory(onClose, f.h, f.w);
    m.open();
    m.dispose();
    f.flush();
    expect(f.stack()).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('размонтирование после смены страницы (запись не текущая) историю не трогает', () => {
    const f = fake(); const onClose = vi.fn();
    const back = vi.spyOn(f.h, 'back');
    const m = modalHistory(onClose, f.h, f.w);
    m.open();
    f.h.pushState({ page: 'maps' });
    m.dispose();
    expect(back).not.toHaveBeenCalled();
  });

  it('после закрытия dispose ничего не делает', () => {
    const f = fake(); const onClose = vi.fn();
    const back = vi.spyOn(f.h, 'back');
    const m = modalHistory(onClose, f.h, f.w);
    m.open();
    f.userBack();
    m.dispose();
    expect(back).toHaveBeenCalledTimes(1); // только «Назад» пользователя
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
