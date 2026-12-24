import { useEffect, useMemo, useRef, useState } from 'react';
import { State } from '../ui';
import type { QuestTask } from '../questdata';
import { signIn } from '../auth';
import PageHeader from '../components/PageHeader';
import TeamPlan from '../components/TeamPlan';
import StoryNow from '../components/StoryNow';
import TraderTimers from '../components/TraderTimers';
import ServerStatus from '../components/ServerStatus';
import RaidStats from '../components/RaidStats';
import { toast } from '../components/Toast';
import { useNow } from '../components/now/useNow';
import RaidHeader from '../components/now/RaidHeader';
import LevelField from '../components/now/LevelField';
import MapPriority from '../components/now/MapPriority';
import GoonTracker from '../components/now/GoonTracker';
import Gunsmiths from '../components/now/Gunsmiths';
import RaidItems from '../components/now/RaidItems';
import CurrentList from '../components/now/CurrentList';

export default function Overview() {
  const { mode, data, error, loading, progress, open, openIds, current, cur, mapRows } = useNow();
  const goMap = cur.pick;
  // Ни одной отметки квеста — список «текущих» показывает всё, что открыто с самого начала игры
  // Плашку показываем, только когда отметки точно загружены: пока проверяется вход и читается аккаунт,
  // отметки ещё локальные — у вошедшего игрока она бы мигнула (тот же приём, что на главной)
  const auth = progress.auth;
  const who = progress.source === 'account' ? 'a:' + auth.userId : 'local';
  const sawLoading = useRef('');
  const [marksReady, setMarksReady] = useState(false);
  useEffect(() => {
    if (progress.source !== 'account') { setMarksReady(auth.status !== 'loading'); return; }
    if (progress.loading) { sawLoading.current = who; setMarksReady(false); return; }
    setMarksReady(sawLoading.current === who && !progress.loadError);
  }, [who, progress.source, progress.loading, progress.loadError, auth.status]);
  const noMarks = useMemo(() => marksReady && !!data && !data.tasks.some((t) => progress.done[t.id] || progress.done['a:' + t.id]),
    [marksReady, data, progress.done]);
  const canSignIn = auth.status === 'signedOut' || (auth.status === 'error' && !auth.userId);
  // Галочка «выполнен» прямо в списке: квест сразу уходит из текущих, поэтому всегда тост с «Отменить»
  // (побочные отметки «взят»/«провален» ставит и откатывает setMarksUndoable)
  const markDone = (t: QuestTask) => {
    const { undo } = progress.setMarksUndoable({ [t.id]: true });
    toast(`Выполнен: ${t.name}`, undo ? { undo } : {});
  };

  return (
    <section>
      <PageHeader route="overview" sub="Ваш план на рейд: открытые задания, на какую карту идти и что взять с собой." />
      <RaidHeader rows={openIds && data ? mapRows : null} busy={loading || progress.loading || open.loading} goMap={goMap}
        levelInput={<LevelField done={progress.done} canEdit={progress.canEdit} setMarks={progress.setMarks} />} />
      <p className="muted small ov-note">Задания, открытые у торговцев по вашему уровню и квестам. Лояльность и фракция — на странице <a className="link" href="#/quests">Квесты</a>.</p>
      <TraderTimers />
      <ServerStatus />
      {data && <TeamPlan mode={mode} progress={progress} data={data} openIds={openIds} goMap={goMap} />}
      <StoryNow where="overview" />
      {noMarks && !progress.loading && !progress.loadError && (
        <div className="alert info ov-line">
          <span className="grow"><b>Квесты не отмечены</b> — ниже все задания с начала игры.</span>
          <a className="btn small" href="#/quests">Отметить квесты</a>
        </div>
      )}
      {canSignIn && (
        <div className="ov-line ov-line-plain muted small" title="Войдите через Discord, чтобы сохранить отметки в аккаунте и видеть прогресс друзей">
          <span className="grow">Отметки хранятся только на этом устройстве — войдите, чтобы видеть прогресс друзей.</span>
          <button className="btn ghost small" onClick={() => { signIn().catch((e) => console.warn('signIn:', e)); }}>Войти</button>
        </div>
      )}
      {progress.loadError && (
        <div className="alert">Не удалось загрузить прогресс из аккаунта: {progress.loadError}. Текущие задания могут быть неточными.
          <button className="btn small" onClick={progress.reload}>Повторить</button></div>
      )}
      {/* Загрузку показываем, только пока данных нет: при повторной загрузке прогресса блоки не прыгают */}
      <State loading={!data && (loading || progress.loading || open.loading)} error={error || (open.error && `список квестов не загрузился (${open.error}) — текущие задания не посчитать`)} />
      {data && (
        <>
          {openIds && <RaidItems data={data} current={current} done={progress.done} chosen={cur.chosen ? cur.name : ''} pick={cur.pick} />}
          <div className={data.goonReports.length ? 'ov-grid' : ''}>
            {openIds && <MapPriority rows={mapRows} goMap={goMap} />}
            {data.goonReports.length > 0 && <GoonTracker data={data} />}
          </div>
          {!data.goonReports.length && <GoonTracker data={data} />}
          <RaidStats mode={mode} />
          {openIds && (
            <>
              <Gunsmiths data={data} current={current} />
              <CurrentList data={data} current={current} canEdit={progress.canEdit} onDone={markDone} />
            </>
          )}
        </>
      )}
    </section>
  );
}
