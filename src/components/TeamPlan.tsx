// «Идём вместе» на «Обзоре»: общие взятые квесты с тиммейтами по картам. Логика — в ../teamPlan.ts.
// Команда видна только при входе через аккаунт; без тиммейтов блок не показывается.
import { useMemo } from 'react';
import type { GameMode } from '../api';
import { useTeam, useProgress, type Teammate } from '../progress';
import { useStored } from '../storage';
import type { QuestData } from '../questdata';
import { hasQuestMarks, marksSig, pickMates, teamPlan } from '../teamPlan';

type Props = {
  mode: GameMode; progress: ReturnType<typeof useProgress>; data: QuestData; openIds: Set<string> | null; goMap: (id: string) => void;
};

function Face({ p }: { p: Pick<Teammate, 'name' | 'avatar'> }) {
  return p.avatar
    ? <img className="avatar" src={p.avatar} alt="" width={20} height={20} title={p.name} />
    : <span className="avatar ph" style={{ width: 20, height: 20 }} title={p.name}>{p.name.slice(0, 1).toUpperCase()}</span>;
}

export default function TeamPlan({ mode, progress, data, openIds, goMap }: Props) {
  const a = progress.auth;
  const done = progress.done;
  const team = useTeam(mode, progress.source === 'account', a.userId, a.name, a.avatar, done);
  // Тот же выбор, что «Вместе с…» на «Квестах»; меняется там
  const [stored] = useStored('questsTogether', '');
  const mates = team.team.filter((t) => !t.me);
  const picked = pickMates(stored, mates);
  // useTeam может отдавать новые массивы и Set на каждом рендере — пересчитываем по подписи содержимого
  const sig = picked.map((m) => m.userId + ':' + marksSig(m.done)).join('|');
  const plan = useMemo(() => teamPlan(data.tasks, { has: (k) => !!done[k] }, picked.map((m) => m.done), openIds, data.mapNames),
    [data, done, openIds, sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const noMarks = useMemo(() => {
    const ids = data.tasks.map((t) => t.id);
    return picked.filter((m) => !hasQuestMarks(m.done, ids)).map((m) => m.name);
  }, [data, sig]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!mates.length) return null;
  const meFace = { name: a.name || 'Я', avatar: team.team.find((t) => t.me)?.avatar || a.avatar };
  const faces = [meFace, ...picked];
  const names = picked.map((m) => m.name).join(', ');

  return (
    <div className="card tp" aria-label="Идём вместе">
      <div className="tp-head">
        <span className="ov-raidhead-label">Идём вместе</span>
        <span className="small muted tp-with grow">с {names}{picked.length === mates.length && mates.length > 1 ? ' (все)' : ''}</span>
        <a className="link small" href="#/quests" title="Кого брать — выбор «Вместе с…» на странице «Квесты»">Выбрать →</a>
      </div>

      {plan.togetherCount > 0 ? (
        <ul className="plain tp-maps">
          {plan.together.slice(0, 4).map((g) => (
            <li key={g.mapId} className="tp-row">
              <div className="grow tp-main">
                <div><b>{g.name}</b>: {g.tasks.length} взяли все <span className="tp-faces" aria-hidden="true">{faces.map((p, i) => <Face key={i} p={p} />)}</span></div>
                <div className="small muted tp-names">{g.tasks.map((x) => x.name).join(', ')}</div>
              </div>
              {g.mapId && <a className="btn small tp-go" href="#/maps" onClick={() => goMap(g.mapId)} title={`Открыть схему: ${g.name}`}>На карту</a>}
            </li>
          ))}
        </ul>
      ) : (
        <div className="small muted">Отметьте взятые квесты или сделайте импорт логов — тогда здесь появятся общие квесты. <a className="link" href="#/quests">Квесты →</a></div>
      )}

      {plan.laterCount > 0 && (
        <div className="small tp-later">
          <span className="muted">Можно взять вместе: открыты у вас и не выполнены у {names} —</span>{' '}
          {plan.later.slice(0, 5).map((g, i) => (
            <span key={g.mapId}>{i > 0 && ' · '}
              {g.mapId ? <a className="link" href="#/maps" onClick={() => goMap(g.mapId)}>{g.name} {g.tasks.length}</a> : <>{g.name} {g.tasks.length}</>}
            </span>
          ))}
          <div className="muted tp-fine">Открыты ли они у друзей, сайт не знает: их фракция и уровень неизвестны.</div>
        </div>
      )}

      {noMarks.length > 0 && (
        <div className="small tp-warn">У {noMarks.join(', ')} нет отметок квестов — список может быть неточным.</div>
      )}
    </div>
  );
}
