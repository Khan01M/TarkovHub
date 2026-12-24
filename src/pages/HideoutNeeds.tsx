// Убежище, вкладка «Для стройки»: тот же список и расчёт, что в «Нужном», со срезом «убежище, следующий уровень».
import { useMemo } from 'react';
import type { Item, Station, Task } from '../api';
import { computeKeepList, viewRows } from '../keepList';
import type { KeepSort } from '../keepList';
import KeepRows, { SORT_C } from '../components/KeepRows';
import RefEmpty from '../components/RefEmpty';
import { CheckIcon } from '../icons';
import { useSession, useStored, flag, K } from '../storage';

export default function HideoutNeeds({ stations, tasks, done, byId, have, setHave, onItem }: {
  stations: Station[]; tasks: Task[]; done: Record<string, true>;
  byId: Record<string, Item>; have: Record<string, number>; setHave: (id: string, n: number) => void; onItem: (it: Item) => void;
}) {
  const [firOnly, setFirOnly] = useSession(K.hideout.firOnly, false, flag);
  const [hideGot, setHideGot] = useSession(K.hideout.hideGot, false, flag);
  const [q, setQ] = useSession(K.hideout.q, '');
  const [sort, setSort] = useStored<KeepSort>('needsSort', 'now', SORT_C);

  const { all, money } = useMemo(() => {
    const r = computeKeepList({ tasks, stations, done, hideoutScope: 'next' });
    return { all: viewRows(r.rows, 'hideout'), money: r.money.hideout };
  }, [tasks, stations, done]);
  const rows = useMemo(() => (firOnly ? viewRows(all, 'fir') : all), [all, firOnly]);

  return (
    <>
      <p className="k-note ux-needs-lead">Что собрать, чтобы поднять каждую станцию на один уровень.</p>
      <KeepRows rows={rows} slice={`убежище, следующий уровень${firOnly ? ', только найдено в рейде' : ''}`} money={firOnly ? undefined : money}
        byId={byId} have={have} setHave={setHave} onItem={onItem}
        q={q} setQ={setQ} sort={sort} setSort={setSort} hideGot={hideGot} setHideGot={setHideGot}
        active={firOnly ? 1 : 0} onReset={() => setFirOnly(false)}
        filters={<label className="k-check"><input type="checkbox" checked={firOnly} onChange={(e) => setFirOnly(e.target.checked)} />Только найдено в рейде</label>}
        empty={firOnly && all.length > 0
          ? <RefEmpty text="Таких предметов нет" hint="Для следующих уровней подойдут и купленные предметы." onReset={() => setFirOnly(false)} resetLabel="Показать все" />
          : <RefEmpty icon={<CheckIcon />} text="Собирать нечего" hint="Для следующих уровней убежища предметы не нужны." />} />
      <a className="link ux-needs-all" href="#/needs">Весь список → Нужное</a>
    </>
  );
}
