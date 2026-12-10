import { useEffect, useRef, useState } from 'react';

/** Замедление к концу: цифра быстро набегает и мягко встаёт на место */
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/** Значение счётчика в момент t (0…1) при переходе from → to, целое */
export function countAt(from: number, to: number, t: number): number {
  const k = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 1));
  return Math.round(from + (to - from) * easeOutCubic(k));
}

function reducedMotion(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Число, которое набегает до target за duration мс (requestAnimationFrame, без библиотек).
 * При «уменьшить движение» и там, где нет rAF, сразу показывает target.
 * Смена target посреди набега продолжает с текущего показанного значения.
 */
export function useCountUp(target: number, duration = 900): number {
  const [shown, setShown] = useState(() => (reducedMotion() ? target : 0));
  const last = useRef(shown);
  useEffect(() => {
    if (reducedMotion() || typeof requestAnimationFrame !== 'function') {
      last.current = target;
      setShown(target);
      return;
    }
    const from = last.current;
    if (from === target) return;
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const v = countAt(from, target, (now - t0) / duration);
      last.current = v;
      setShown(v);
      if (v !== target) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return shown;
}
