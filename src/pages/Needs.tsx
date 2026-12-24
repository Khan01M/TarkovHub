// «Нужное» («что не продавать»): всё, что ещё понадобится для невыполненных квестов и непостроенных уровней
// убежища, по своему прогрессу текущего режима (PvP/PvE). Расчёт — keepList.ts, список — components/KeepRows.tsx.
import { useMemo, useState } from 'react';
import { useData, State } from '../ui';
import { loadHideout, loadTasks, loadItems, getGameMode } from '../api';
import type { Item } from '../api';
import { useProgress } from '../progress';
import ItemModal, { useProgressState } from '../components/ItemModal';
import type { NeedsState } from '../components/ItemModal';
import { computeNeeds } from '../needs';
import { computeKeepList, guessFaction, viewRows } from '../keepList';
import type { HideoutScope, KeepSort, KeepView } from '../keepList';
import { openTaskIds } from '../questAvail';
import PageHeader from '../components/PageHeader';
import RefEmpty from '../components/RefEmpty';
import SharedAlert from '../components/SharedAlert';
import KeepRows, { FIR_NOTE, SORT_C } from '../components/KeepRows';
import { Fold, Seg, Tabs } from '../components/kit';
import type { TabItem } from '../components/kit';
import { useHave } from '../components/hideout/data';
import { CheckIcon } from '../icons';
import { useSession, useStored, flag } from '../storage';
import type { Codec } from '../storage';

/** Вкладки раздела: «Коллекционер» — отдельный адрес, но часть «Нужного» */
export const NEED_TABS: TabItem[] = [
  { id: 'needs', label: 'Все предметы', href: '#/needs' },
  { id: 'collector', label: 'Коллекционер', href: '#/collector' },
];

const VIEWS: [KeepView, string][] = [
  ['all', 'Все'], ['quests', 'Квесты'], ['hideout', 'Убежище'], ['fir', 'Найдено в рейде'], ['kappa', 'Каппа'],
];
const oneOf = <T extends string>(xs: T[]): Codec<T> => ({ dec: (r) => (xs.includes(r as T) ? (r as T) : undefined), enc: (v) => v });
const VIEW_C = oneOf(VIEWS.map(([v]) => v));
const SCOPE_C = oneOf<HideoutScope>(['all', 'next']);

/** Что посчитано — словами, рядом с числом */
function sliceText(view: KeepView, scope: HideoutScope) {
  const h = scope === 'next' ? 'следующий уровень' : 'все уровни';
  if (view === 'quests') return 'невыполненные квесты';
  if (view === 'kappa') return 'квесты для Каппы';
  if (view === 'hideout') return `убежище, ${h}`;
  return `${view === 'fir' ? 'только найдено в рейде: ' : ''}квесты и убежище, ${h}`;
}

export default function Needs() {
  const tasks = useData(loadTasks);
  const hideout = useData(loadHideout);
  const items = useData(loadItems);
  const mode = getGameMode();
  const progress = useProgress(mode);
  const ps = useProgressState(progress);
  const { done } = progress;
  const { have, setHave, haveState } = useHave(mode);
  const [faction] = useStored('questsFaction', '');           // фракция выбирается во вкладке «Квесты»
  const [view, setView] = useSession<KeepView>('s:needs:view', 'all', VIEW_C);
  const [scope, setScope] = useSession<HideoutScope>('s:needs:scope', 'all', SCOPE_C);
  const [sort, setSort] = useStored<KeepSort>('ui:needs:sort', 'now', SORT_C);
  const [hideGot, setHideGot] = useSession('s:needs:hideGot', false, flag);
  const [q, setQ] = useSession('s:needs:q', '');
  const [open, setOpen] = useState<Item | null>(null);

  const byId = useMemo(() => {
    const m: Record<string, Item> = {};
    for (const it of items.data?.items || []) m[it.id] = it;
    return m;
  }, [items.data]);

  const ready = !!(tasks.data && hideout.data && items.data) && ps === 'ready';
  const keep = useMemo(() => {
    if (!ready) return null;
    const all = tasks.data!.tasks;
    return computeKeepList({ tasks: all, stations: hideout.data!.stations, done, faction, hideoutScope: scope,
      open: openTaskIds(all, done, faction || guessFaction(all, done)) });
  }, [ready, tasks.data, hideout.data, done, faction, scope]);
  const rows = useMemo(() => (keep ? viewRows(keep.rows, view) : []), [keep, view]);
  // Фракция для подписи и окна предмета: выбранная или угаданная по выполненным квестам
  const fac = keep?.faction || faction;

  // Окно предмета — тот же расчёт «нужен ли», что на других страницах
  const isOpen = !!open;
  const modalNeeds = useMemo<NeedsState>(() => {
    if (!isOpen) return null;
    if (tasks.error || hideout.error || ps === 'error') return 'error';
    if (!tasks.data || !hideout.data || ps === 'loading') return null;
    return computeNeeds({ tasks: tasks.data.tasks, stations: hideout.data.stations, done, faction: fac, scope: 'all' });
  }, [isOpen, ps, tasks.data, tasks.error, hideout.data, hideout.error, done, fac]);

  const money = !keep || view === 'kappa' || view === 'fir' ? {} : view === 'quests' ? keep.money.quest : view === 'hideout' ? keep.money.hideout
    : sumMoney(keep.money.quest, keep.money.hideout);
  const loading = tasks.loading || hideout.loading || items.loading || (ps === 'loading' && !progress.loadError);
  const scoped = view !== 'quests' && view !== 'kappa';
  return (
    <section className="ux-needs-page">
      <PageHeader route="needs" sub="Не продавайте эти предметы: они понадобятся для квестов и убежища." />
      <Tabs label="Разделы «Нужного»" items={NEED_TABS} value="needs" />
      <SharedAlert what="Счётчики «есть»" state={haveState} />
      {progress.loadError && (
        <div className="alert">Не удалось загрузить прогресс из аккаунта: {progress.loadError}. Без него список был бы неверным.
          <button className="btn small" onClick={progress.reload}>Повторить</button></div>
      )}
      <State loading={loading} error={tasks.error || hideout.error || items.error} />
      {keep && (
        <>
          <div className="ux-needs-views"><Seg label="Для чего нужны" items={VIEWS} value={view} onChange={setView} /></div>
          <KeepRows key={view} rows={rows} slice={sliceText(view, scope)} money={money} byId={byId} have={have} setHave={setHave} onItem={setOpen}
            q={q} setQ={setQ} sort={sort} setSort={setSort} hideGot={hideGot} setHideGot={setHideGot}
            active={scoped && scope === 'next' ? 1 : 0} onReset={() => setScope('all')}
            filters={scoped && <label className="k-check"><input type="checkbox" checked={scope === 'next'} onChange={(e) => setScope(e.target.checked ? 'next' : 'all')} />Убежище: только следующий уровень</label>}
            empty={<RefEmpty icon={<CheckIcon />} text="Ничего не нужно" hint={view === 'all' ? (scope === 'next' ? 'Для квестов и следующих уровней убежища предметы не нужны. Уровни дальше сейчас не посчитаны.' : 'Все квесты выполнены и убежище построено, можно продавать.') : 'Для этого среза предметы не нужны.'}
              onReset={view === 'all' ? undefined : () => setView('all')} resetLabel="Показать все" />} />
        </>
      )}
      <div className="ux-needs-help">
        <Fold head="Как считается список">
          <p className="k-note">
            Режим {mode === 'pve' ? 'PvE' : 'PvP'}, {progress.source === 'account' ? <>отметки аккаунта <b>{progress.auth.name}</b></> : 'отметки на этом устройстве'}.
            Выполненные квесты, отмеченные цели и построенные уровни убежища не учитываются.
          </p>
          <p className="k-note">
            {faction ? `Квесты фракции ${faction}.`
              : fac ? `Квесты фракции ${fac}, она определена по выполненным квестам.`
              : 'Фракция не выбрана (выбирается на «Квестах»), поэтому у квестов для BEAR и USEC считается один вариант.'}
          </p>
          <p className="k-note">{FIR_NOTE}</p>
          <p className="k-note">Счётчик «есть» общий с вкладкой «Для стройки» в убежище и хранится на этом устройстве.</p>
        </Fold>
      </div>
      {open && <ItemModal item={open} allItems={items.data?.items} needs={modalNeeds} onClose={() => setOpen(null)} onOpen={setOpen} />}
    </section>
  );
}

function sumMoney(a: Record<string, number>, b: Record<string, number>) {
  const r = { ...a };
  for (const [k, v] of Object.entries(b)) r[k] = (r[k] || 0) + v;
  return r;
}
