import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { activateDataKeys, collectDataKeys, onDataChange, onStaleDataChange, staleDataSince } from './api';

// «Повторить» перезапускает все загрузки useData, которые сейчас с ошибкой (и onRetry, если он передан):
// упасть могли сразу несколько загрузок, а кнопка работает и там, где страница не передаёт onRetry в State.
const failed = new Set<() => void>();
export function onRetryAll(f: () => void) { failed.add(f); return () => { failed.delete(f); }; }
export function retryAll() { [...failed].forEach((f) => f()); }

export function useData<T = any>(loader: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  // Повторный вызов загрузчика; ответ прошлой попытки отбрасывается через alive
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => {
    let alive = true;
    setLoading(true); setError(null);
    // Ключи наборов, которые запросил загрузчик, — «на экране», пока эффект жив: по ним считается плашка «данные от …»
    const { result, keys } = collectDataKeys(loader);
    const off = activateDataKeys(keys);
    result
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(String(e?.message || e)))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);
  useEffect(() => (error ? onRetryAll(reload) : undefined), [error, reload]);
  // Фоновое обновление наборов (api.load: сначала кэш): тихо берём свежие данные из памяти —
  // без заглушек и без сброса data, поэтому список не мигает и прокрутка не прыгает.
  // Ошибка тихого перезапроса не показывается: на экране остаются прежние данные.
  useEffect(() => {
    let alive = true;
    const off = onDataChange(() => {
      loader().then((d) => { if (!alive) return; setData((cur) => (cur === d ? cur : d)); setError(null); }, () => { /* остаются прежние данные */ });
    });
    return () => { alive = false; off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);
  return { data, error, loading, reload };
}

const fmtAge = (t: number) => new Date(t).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Время показанной копии данных, которую не удалось обновить (null — всё свежее) */
export const useStaleData = () => useSyncExternalStore(onStaleDataChange, staleDataSince, staleDataSince);

/** Тихая плашка «данные от …»: сеть не ответила, показана сохранённая копия. api повторяет обновление по событию online
 *  и раз в минуту; удачное обновление убирает плашку. Считается только по наборам открытой страницы. */
export function DataAge() {
  const t = useStaleData();
  if (t == null) return null;
  return (
    <div className="small muted data-age" role="status" title="Свежие данные с tarkov.dev получить не удалось — показана сохранённая копия. Сайт пробует снова раз в минуту и сразу, как появится сеть.">
      Данные от {fmtAge(t)} — обновить пока не удалось
    </div>
  );
}

// Сколько заглушек показывать на время загрузки: 'list' — строки списка, 'text' — абзац текста
export const SKELETON_ROWS = { list: 6, text: 5 } as const;
export type StateVariant = keyof typeof SKELETON_ROWS;

export function State({ loading, error, onRetry, variant = 'list' }: {
  loading: boolean; error: string | null; onRetry?: () => void; variant?: StateVariant;
}) {
  if (loading) return (
    <div className={`state-skel skel-${variant}`} role="status">
      {Array.from({ length: SKELETON_ROWS[variant] }, (_, i) => <div key={i} className="skeleton" aria-hidden="true" />)}
      <span className="sr-only">Загружаю данные…</span>
    </div>
  );
  if (error) return (
    <div className="state error" role="alert">
      <div>Не удалось получить данные: {error}</div>
      <div className="muted">Проверьте интернет. Данные берутся с открытого API tarkov.dev (json.tarkov.dev).</div>
      <button className="btn state-retry" onClick={() => { onRetry?.(); retryAll(); }}>Повторить</button>
    </div>
  );
  // Данные на экране есть, но это старая копия, которую не удалось обновить
  return <DataAge />;
}

export function Search({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <input className="search" type="search" value={value} placeholder={placeholder || 'Поиск…'}
      onChange={(e) => onChange(e.target.value)} />
  );
}

export const norm = (s: string) => (s || '').toLowerCase().replace(/ё/g, 'е');

/** Буква для заглушки картинки: первая буква или цифра названия, иначе пусто (тогда рисуется значок) */
export const imgLetter = (alt?: string) => ((alt || '').match(/[\p{L}\p{N}]/u)?.[0] || '').toUpperCase();

// wait — грузится (пульс), in — загрузилась (плавное появление), done — уже была в кэше (без анимации)
type ImgPhase = 'wait' | 'in' | 'done';

/**
 * Картинка предмета. Пока грузится — фон пульсирует, загрузилась — плавно проявляется,
 * не загрузилась (или ссылки нет) — заглушка с первой буквой названия.
 * fallback — запасная ссылка, её пробуем до заглушки. height — для нестандартных пропорций (по умолчанию квадрат size×size).
 * fill — занять весь родительский блок (размер задаёт CSS родителя; size/height — только пропорции картинки).
 * letter — откуда брать букву заглушки, если alt пустой (картинка рядом с названием): на доступность не влияет.
 */
export function Img({ src, alt, size = 48, height, className, round, fallback, fill, letter }: {
  src?: string; alt: string; size?: number; height?: number; className?: string; round?: boolean; fallback?: string; fill?: boolean; letter?: string;
}) {
  // Без повторов: fallback, совпавший с src, иначе ключ не сменится и картинка застрянет в «грузится»
  const list = [...new Set([src, fallback].filter(Boolean) as string[])];
  const key = list.join(' ');
  const [st, setSt] = useState<{ key: string; i: number; phase: ImgPhase }>({ key, i: 0, phase: 'wait' });
  const cur = st.key === key ? st : { key, i: 0, phase: 'wait' as ImgPhase };
  const url = list[cur.i];
  // Смена фазы только из «грузится»: поздний onLoad не перебьёт «уже из кэша» и наоборот
  const loaded = useCallback((phase: ImgPhase) => setSt((s) => {
    const c = s.key === key ? s : { key, i: 0, phase: 'wait' as ImgPhase };
    return c.phase === 'wait' ? { ...c, phase } : c;
  }), [key]);
  // Картинка из кэша может оказаться готовой ещё до подписки на onLoad — тогда сразу показываем без пульса
  const ref = useCallback((el: HTMLImageElement | null) => { if (el?.complete && el.naturalWidth > 0) loaded('done'); }, [loaded]);
  const h = height ?? size;
  const cls = (base: string) => [base, round && 'img-round', fill && 'img-fill', className].filter(Boolean).join(' ');
  if (!url) {
    const ch = imgLetter(alt || letter);
    return (
      <span className={cls('img-ph img-fb')} style={fill ? undefined : { width: size, height: h, fontSize: Math.round(Math.min(size, h) * 0.42) }}
        role={alt ? 'img' : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>
        {ch || <svg viewBox="0 0 24 24" width="50%" height="50%" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <path d="M12 3.5 4 7.5v9l8 4 8-4v-9l-8-4Z" /><path d="m4 7.5 8 4 8-4M12 11.5v9" />
        </svg>}
      </span>
    );
  }
  return (
    <img key={url} ref={ref} className={cls(`thumb img-${cur.phase}`)} src={url} alt={alt} width={size} height={h} loading="lazy" decoding="async"
      onLoad={() => loaded('in')}
      onError={() => setSt({ key, i: cur.i + 1, phase: 'wait' })} />
  );
}

// Пропускаем только http(s)-ссылки: данные приходят из внешнего API,
// и ссылка вида javascript: или file: не должна попасть в href.
export function safeUrl(u?: string | null): string | undefined {
  if (!u) return undefined;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch { return undefined; }
}
