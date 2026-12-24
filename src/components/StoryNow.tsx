// «Сюжет» в блоке «Сейчас» на Главной: текущая глава, следующий шаг и отметка шага в один клик. Логика — storyNow.ts, отметки — общий прогресс,
// как в разделе «Сюжет» (последний шаг засчитывает главу). После отметки — тост с «Отменить».
import { ownerLock } from '../account';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getGameMode } from '../api';
import { useProgress } from '../progress';
import { doneChanges, storyNow } from '../storyNow';
import { toast } from './Toast';
import { plural } from './PageHeader';

const LOCKED_HINT = 'Прогресс из аккаунта не загружен — отметки пока нельзя менять';

export default function StoryNow() {
  const progress = useProgress(getGameMode());
  const { done, setMarksUndoable } = progress;
  // Показываем, только когда отметки точно загружены (тот же приём, что на Главной): иначе у вошедшего
  // игрока сначала мелькнёт шаг по локальным отметкам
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
  if (now.state === 'done') return null; // пройденный сюжет не занимает место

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
    <section className="sn" aria-labelledby="sn-h">
      <h2 id="sn-h" className="sn-h">Сюжет</h2>
      <div className="sn-head">
        <b className="sn-title">{now.state === 'start' ? 'Начните с «Тура»' : <>Глава {now.index + 1}: {now.title}</>}</b>
        {now.stepsTotal > 0 && <span className="sn-count" title="Отмечено шагов главы">{now.stepsDone}/{now.stepsTotal}</span>}
      </div>
      <p className="sn-next">
        {now.next ? <><span className="muted">Шаг {now.next.i + 1}.</span> {now.next.text}</> : 'Все шаги отмечены, осталось засчитать главу.'}
      </p>
      <div className="sn-actions">
        <button type="button" className="btn small" onClick={mark} disabled={locked}
          title={locked ? LOCKED_HINT : now.next ? 'Отметить шаг сделанным' : 'Отметить главу пройденной'}>
          {now.next ? 'Шаг сделан' : 'Глава пройдена'}
        </button>
        <a className="link" href="#/story">Вся глава</a>
      </div>
      {now.inWork > 0 && <p className="sn-more muted">Ещё в работе: {now.inWork} {plural(now.inWork, ['глава', 'главы', 'глав'])}</p>}
    </section>
  );
}
