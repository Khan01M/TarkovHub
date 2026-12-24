// Карточка «Сюжет сейчас»: текущая глава, следующий шаг и отметка шага в один клик.
// Стоит на Главной (where="home") и в «Обзоре» (where="overview"). Логика — storyNow.ts, отметки — общий прогресс,
// как в разделе «Сюжет» (последний шаг засчитывает главу). После отметки — тост с «Отменить».
import { ownerLock } from '../account';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getGameMode } from '../api';
import { useProgress } from '../progress';
import { doneChanges, storyNow } from '../storyNow';
import { toast } from './Toast';
import { plural } from './PageHeader';

const LOCKED_HINT = 'Прогресс из аккаунта не загружен — отметки пока нельзя менять';

export default function StoryNow({ where }: { where: 'home' | 'overview' }) {
  const progress = useProgress(getGameMode());
  const { done, setMarksUndoable } = progress;
  // Показываем, только когда отметки точно загружены (тот же приём, что на Главной): иначе у вошедшего
  // игрока сначала мелькнёт карточка по локальным отметкам
  const who = progress.source === 'account' ? 'a:' + progress.auth.userId : 'local';
  const sawLoading = useRef('');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (progress.source !== 'account') { setReady(!ownerLock(progress.auth)); return; }
    if (progress.loading) { sawLoading.current = who; setReady(false); return; }
    setReady(sawLoading.current === who && !progress.loadError);
  }, [who, progress.source, progress.loading, progress.loadError, progress.auth.status, progress.auth.userId]);
  const now = useMemo(() => storyNow(done), [done]);

  if (!ready) return null;
  if (now.state === 'done') {
    // На Главной пройденный сюжет не занимает место; в «Обзоре» — одна строка
    if (where === 'home') return null;
    return (
      <div className="card sn sn-done small">
        <b>Сюжет пройден</b> <span className="muted">— все {now.total} глав.</span>{' '}
        <a className="link" href="#/story">Сюжет →</a>
      </div>
    );
  }

  const locked = progress.loading || !progress.canEdit;
  const mark = () => {
    const ch = doneChanges(done, now);
    if (!ch) return;
    const { undo, saved } = setMarksUndoable(ch);
    saved.catch(() => { /* ошибку сохранения показывает плашка над разделами */ });
    const finished = Object.keys(ch).some((k) => k.startsWith('t:ch:'));
    const msg = finished ? `Глава «${now.title}» пройдена` : `Шаг ${now.next!.i + 1} отмечен: «${now.title}»`;
    toast(msg, undo ? { undo } : {});
  };

  return (
    <div className={`card sn sn-${where}`}>
      <div className="sn-head">
        <span className="sn-label">Сюжет</span>
        <b className="sn-title">{now.state === 'start' ? 'Начните с «Тура»' : <>Глава {now.index + 1}: {now.title}</>}</b>
        {now.title !== now.en && <span className="muted small">{now.en}</span>}
        {now.stepsTotal > 0 && <span className={`badge${now.stepsDone === now.stepsTotal ? ' open' : ''}`} title="Отмечено шагов главы">{now.stepsDone}/{now.stepsTotal}</span>}
      </div>
      <div className="sn-next">
        <span className="muted small">{now.next ? `Следующий шаг ${now.next.i + 1}:` : 'Все шаги отмечены —'}</span>{' '}
        <span>{now.next ? now.next.text : 'осталось засчитать главу.'}</span>
      </div>
      <div className="sn-actions">
        <button type="button" className="btn small" onClick={mark} disabled={locked}
          title={locked ? LOCKED_HINT : now.next ? 'Отметить шаг сделанным' : 'Отметить главу пройденной'}>
          {now.next ? 'Сделано' : 'Глава пройдена'}
        </button>
        <a className="link small" href="#/story">Вся глава →</a>
        {now.inWork > 0 && (
          <a className="chip sn-more" href="#/story">ещё {now.inWork} {plural(now.inWork, ['глава', 'главы', 'глав'])} в работе</a>
        )}
      </div>
    </div>
  );
}

