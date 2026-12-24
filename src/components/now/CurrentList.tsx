import { useMemo } from 'react';
import type { QuestData, QuestTask } from '../../questdata';
import { ObjIcon } from '../../icons';
import { questsByMap } from '../../mapQuests';
import type { CurTask } from './shared';

// ---------- Текущие задания ----------
export default function CurrentList({ data, current, canEdit, onDone }: {
  data: QuestData; current: CurTask[]; canEdit: boolean; onDone: (t: QuestTask) => void;
}) {
  // Квест на нескольких картах стоит в каждой — число у карты то же, что в «Рейде», «Квестах» и «Картах»
  const groups = useMemo(() => {
    const g = questsByMap(current, new Set(current.map((t) => t.id)));
    const list = g.maps.map((x): [string, CurTask[]] => [x.map, x.tasks]);
    if (g.any.length) list.push(['Любая карта', g.any]);
    return list;
  }, [current]);
  return (
    <div className="card ov-block" id="ov-current">
      <h3>Текущие задания ({current.length})</h3>
      <p className="muted small">Галочка слева — квест выполнен (ошиблись — «Отменить» во всплывающем сообщении). Цели по одной — на странице <a className="link" href="#/quests">Квесты</a>, точки заданий — на <a className="link" href="#/maps">Картах</a> (слой «Квесты»). Задание на нескольких картах показано в каждой.</p>
      {current.length === 0 && <div className="muted small">Открытых заданий сейчас нет. Проверьте уровень выше и лояльность у торговцев на странице «Квесты» — возможно, следующие задания ждут повышения.</div>}
      {groups.map(([name, list]) => (
        <details key={name} open={groups.length <= 3}>
          <summary><b>{name}</b> <span className="muted small">· {list.length}</span></summary>
          <div className="cur-list">
            {list.map((t) => (
              <div key={t.id} className="cur-task">
                <div className="cur-head">
                  <label className="rp-check cur-check" title={canEdit ? 'Отметить выполненным' : 'Прогресс не загружен — отметки пока нельзя менять'}>
                    <input type="checkbox" className="pg-check" checked={false} disabled={!canEdit} onChange={() => onDone(t)} aria-label={`Выполнен: ${t.name}`} />
                  </label>
                  <div className="title small">{t.name} <span className="muted">· {t.trader}{t.loyalty > 1 ? ` ЛЛ${t.loyalty}` : ''}</span></div>
                </div>
                <ul className="plain small">
                  {t.objectives.filter((o) => !o.optional).map((o) => (
                    <li key={o.id}><span className="obj-ico"><ObjIcon type={o.type} size={14} /></span>{o.description}{o.maps.length > 1 ? <span className="muted"> ({o.maps.map((m) => data.mapNames[m]).filter(Boolean).join(', ')})</span> : null}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}
