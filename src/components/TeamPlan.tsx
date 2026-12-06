// «Идём вместе» на «Обзоре»: общие взятые квесты с тиммейтами по картам. Логика — в ../teamPlan.ts.
// Команда видна только при входе через аккаунт; без тиммейтов блок не показывается.
import { useMemo, useState } from 'react';
import type { GameMode } from '../api';
import { useTeam, useProgress, type Teammate } from '../progress';
import { useStored } from '../storage';
import type { QuestData } from '../questdata';
import { parsePicked } from '../together';
import { hasQuestMarks, marksSig, pickMates, teamPlan } from '../teamPlan';
import { plural } from './PageHeader';

type Props = {
  mode: GameMode; progress: ReturnType<typeof useProgress>; data: QuestData; openIds: Set<string> | null; goMap: (id: string) => void;
};

const MAPS_MAX = 4, LATER_MAX = 5;

/** Аватар с инициалом вместо картинки, если её нет или она не загрузилась */
export function Face({ p, size = 20 }: { p: Pick<Teammate, 'name' | 'avatar'>; size?: number }) {
  const [bad, setBad] = useState('');
  return p.avatar && bad !== p.avatar
    ? <img className="avatar" src={p.avatar} alt={p.name} width={size} height={size} title={p.name} onError={() => setBad(p.avatar!)} />
    : <span className="avatar ph" style={{ width: size, height: size }} title={p.name}>{p.name.slice(0, 1).toUpperCase()}</span>;
}

export default function TeamPlan({ mode, progress, data, openIds, goMap }: Props) {
  const a = progress.auth;
  const done = progress.done;
  const team = useTeam(mode, progress.source === 'account', a.userId, a.name, a.avatar, done);
  // Тот же выбор, что «Взяты вместе с:» на «Квестах»; меняется там
  const [stored] = useStored('questsTogether', '');
  const mates = team.team.filter((t) => !t.me);
  const chosen = parsePicked(stored, mates.map((m) => m.userId)).length > 0;
  const picked = pickMates(stored, mates);
  // useTeam может отдавать новые массивы и Set на каждом рендере — пересчитываем по подписи содержимого
  const sig = picked.map((m) => m.userId + ':' + marksSig(m.done)).join('|');
  const plan = useMemo(() => teamPlan(data.tasks, { has: (k) => !!done[k] }, picked.map((m) => m.done), openIds, data.mapNames),
    [data, done, openIds, sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const noMarks = useMemo(() => {
    const ids = data.tasks.map((t) => t.id);
    return picked.filter((m) => !hasQuestMarks(m.done, ids)).map((m) => m.name);
  }, [data, sig]); // eslint-disable-line react-hooks/exhaustive-deps

  // Пока отметки из аккаунта не загружены, локальные пустые дали бы ложное «общих нет»
  if (progress.loading || progress.loadError || !mates.length) return null;
  const meFace = { name: a.name || 'Я', avatar: team.team.find((t) => t.me)?.avatar || a.avatar };
  const names = picked.map((m) => m.name).join(', ');
  const withText = chosen ? names : 'все друзья';
  const moreMaps = plan.together.length - MAPS_MAX;
  const moreLater = plan.later.length - LATER_MAX;

  return (
    <div className="card tp" aria-label="Идём вместе">
      <div className="tp-head">
        <span className="ov-raidhead-label">Идём вместе</span>
        <span className="tp-faces" aria-hidden="true">{[meFace, ...picked].map((p, i) => <Face key={i} p={p} />)}</span>
        <span className="small muted tp-with grow" title={`С кем: ${names}`}>С кем: {withText}</span>
        <a className="link small" href="#/quests" title="Кого брать — выбор «Взяты вместе с:» на странице «Квесты»">Взяты вместе с: выбрать →</a>
      </div>

      {plan.togetherCount > 0 ? (
        <ul className="plain tp-maps">
          {plan.together.slice(0, MAPS_MAX).map((g) => (
            <li key={g.mapId} className="tp-row">
              <div className="grow tp-main">
                <div><b>{g.name}</b> · {g.tasks.length} {plural(g.tasks.length, ['общий квест', 'общих квеста', 'общих квестов'])}</div>
                <div className="small muted tp-names">{g.tasks.map((x) => x.name).join(', ')}</div>
              </div>
              {g.mapId && <a className="btn small tp-go" href="#/maps" onClick={() => goMap(g.mapId)} title={`Открыть схему: ${g.name}`}>На карту</a>}
            </li>
          ))}
          {moreMaps > 0 && <li className="small muted">+ ещё {moreMaps} {plural(moreMaps, ['карта', 'карты', 'карт'])}: {plan.together.slice(MAPS_MAX).map((g) => `${g.name} · ${g.tasks.length}`).join(', ')}</li>}
        </ul>
      ) : (
        <div className="small muted">Общих взятых квестов пока нет. Взятый квест — это «Взят в игре» на <a className="link" href="#/quests">Квестах</a> или импорт логов — у каждого из вас.</div>
      )}

      {plan.laterCount > 0 && (
        <div className="small tp-later">
          <span className="muted">Возможно, подойдут и друзьям — открыты у вас, у {chosen ? names : 'друзей'} не выполнены:</span>{' '}
          {plan.later.slice(0, LATER_MAX).map((g, i) => (
            <span key={g.mapId}>{i > 0 && ' · '}
              {g.mapId ? <a className="link" href="#/maps" onClick={() => goMap(g.mapId)}>{g.name} · {g.tasks.length}</a> : <>{g.name} · {g.tasks.length}</>}
            </span>
          ))}
          {moreLater > 0 && <span className="muted"> + ещё {moreLater}</span>}
          <div className="muted tp-fine">Открыты ли они у друзей, сайт не знает: их фракция и уровень неизвестны.</div>
        </div>
      )}

      {noMarks.length > 0 && (
        <div className="small tp-warn">У {noMarks.join(', ')} нет отметок квестов — список может быть неточным.</div>
      )}
    </div>
  );
}
