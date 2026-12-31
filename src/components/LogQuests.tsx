// Квесты из логов игры, которых нет в справочнике tarkov.dev (ивенты, новый патч).
// Данные копит parseLogs (logQuests.ts) на этом устройстве; здесь только показываем.
import { useMemo, useState } from 'react';
import { useData } from '../ui';
import { loadItems, num, traderNames, type GameMode, type Task } from '../api';
import { DOLLARS, EUROS, GUESS, questTitle, ROUBLES, STATUS_TEXT, unknownQuests, useLogQuests, type Reward } from '../logQuests';

const MONEY: Record<string, string> = { [ROUBLES]: '₽', [DOLLARS]: '$', [EUROS]: '€' };
const date = (s: number) => new Date(s * 1000).toLocaleDateString('ru-RU');

export default function LogQuests({ tasks, mode }: { tasks: Task[]; mode: GameMode }) {
  const all = useLogQuests(mode);
  const list = useMemo(() => {
    const known = new Set(tasks.map((t) => t.id));
    return unknownQuests(all, (id) => known.has(id));
  }, [all, tasks]);
  const [open, setOpen] = useState(false);
  if (!list.length) return null;
  return (
    <details className="log-import ux-quests-fold" onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary><span>Квесты из логов вне справочника</span><span className="muted">{list.length}</span></summary>
      <div className="ux-quests-fold-body">
      <div className="small muted">Игра сообщила о них в логах, а в справочнике tarkov.dev их нет: ивенты и квесты нового патча. В прогресс не отмечаются.</div>
      {open && <QuestList list={list} />}
      </div>
    </details>
  );
}

/** Отдельно, чтобы имена торговцев и предметов грузились только при открытом блоке */
function QuestList({ list }: { list: ReturnType<typeof unknownQuests> }) {
  const { data: traders } = useData(traderNames);
  return (
    <ul className="plain small lw-told">
      {list.map((q) => (
        <li key={q.id}>
          <b>{questTitle(q.id)}</b>{GUESS[q.id]?.note && <span className="muted"> ({GUESS[q.id].note})</span>}
          {' · '}{(q.trader && traders?.[q.trader]) || 'торговец ?'}
          {' · '}{STATUS_TEXT[q.status]} {date(q.dt)}
          {q.rewards.length > 0 && <> · <Rewards list={q.rewards} /></>}
          <div className="muted"><code>{q.id}</code></div>
        </li>
      ))}
    </ul>
  );
}

function Rewards({ list }: { list: Reward[] }) {
  const names = list.some((r) => !MONEY[r.tpl]);
  const { data } = useData(() => (names ? loadItems() : Promise.resolve(null)), [names]);
  const byId = useMemo(() => new Map((data?.items || []).map((i) => [i.id, i.name])), [data]);
  return (
    <>
      {list.map((r, i) => (
        <span key={r.tpl}>
          {i > 0 && ', '}
          {MONEY[r.tpl] ? `${num(r.count)} ${MONEY[r.tpl]}` : `${byId.get(r.tpl) || 'предмет'}${r.count > 1 ? ` ×${num(r.count)}` : ''}`}
        </span>
      ))}
    </>
  );
}
