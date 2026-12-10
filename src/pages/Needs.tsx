// «Нужные предметы» («что не продавать»): всё, что ещё понадобится для невыполненных квестов и непостроенных
// уровней убежища, по своему прогрессу текущего режима (PvP/PvE). Расчёт — keepList.ts.
import { useMemo, useState } from 'react';
import { useData, State, Search, norm, Img } from '../ui';
import { loadHideout, loadTasks, loadItems, getGameMode, rub, num } from '../api';
import type { Item } from '../api';
import { useProgress } from '../progress';
import ItemModal, { useProgressState } from '../components/ItemModal';
import type { NeedsState } from '../components/ItemModal';
import { MONEY, computeNeeds } from '../needs';
import { computeKeepList, purposeLabel, rowPrice, sortRows, summarizeRows, viewRows } from '../keepList';
import type { KeepRow, KeepSort, KeepView } from '../keepList';
import PageHeader, { plural as pluralOf } from '../components/PageHeader';
import RefEmpty from '../components/RefEmpty';
import MoreButton from '../components/MoreButton';
import { CheckIcon } from '../icons';
import { useSession, useStored } from '../storage';
import type { Codec } from '../storage';

const VIEWS: [KeepView, string][] = [
  ['all', 'Все'], ['quests', 'Для квестов'], ['fir', 'Найдено в рейде'], ['hideout', 'Для убежища'], ['kappa', 'Для Каппы'],
];
const SORTS: [KeepSort, string][] = [['count', 'По количеству'], ['price', 'По цене'], ['name', 'По алфавиту']];
const oneOf = <T extends string>(xs: T[]): Codec<T> => ({ dec: (r) => (xs.includes(r as T) ? (r as T) : undefined), enc: (v) => v });
const VIEW_C = oneOf(VIEWS.map(([v]) => v));
const SORT_C = oneOf(SORTS.map(([v]) => v));
const PAGE = 40;
/** Сколько «на что» показывать в строке до раскрытия */
const SHORT = 2;

/** Цена за штуку — как на «Барахолке»: средняя за сутки, иначе последняя */
const fleaPrice = (it?: Item) => (it ? it.avg24hPrice || it.lastLowPrice || 0 : 0);

export default function Needs() {
  const tasks = useData(loadTasks);
  const hideout = useData(loadHideout);
  const items = useData(loadItems);
  const mode = getGameMode();
  const progress = useProgress(mode);
  const ps = useProgressState(progress);
  const { done } = progress;
  const [faction] = useStored('questsFaction', '');           // фракция выбирается во вкладке «Квесты»
  const [view, setView] = useSession<KeepView>('s:needs:view', 'all', VIEW_C);
  const [sort, setSort] = useStored<KeepSort>('ui:needs:sort', 'count', SORT_C);
  const [q, setQ] = useSession('s:needs:q', '');
  const [limit, setLimit] = useState(PAGE);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [open, setOpen] = useState<Item | null>(null);

  const byId = useMemo(() => {
    const m: Record<string, Item> = {};
    for (const it of items.data?.items || []) m[it.id] = it;
    return m;
  }, [items.data]);

  const ready = !!(tasks.data && hideout.data && items.data) && ps === 'ready';
  const keep = useMemo(() => (ready ? computeKeepList({ tasks: tasks.data!.tasks, stations: hideout.data!.stations, done, faction }) : null),
    [ready, tasks.data, hideout.data, done, faction]);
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

  const nameOf = (id: string) => byId[id]?.name || id;
  const rowName = (r: KeepRow) => (r.items.length > 1 ? `Любой из: ${r.items.map(nameOf).join(', ')}` : nameOf(r.items[0]));
  const price = (id: string) => fleaPrice(byId[id]);

  const counts = useMemo(() => {
    const c = {} as Record<KeepView, number>;
    for (const [v] of VIEWS) c[v] = keep ? viewRows(keep.rows, v).length : 0;
    return c;
  }, [keep]);
  const nq = norm(q);
  const inView = keep ? viewRows(keep.rows, view) : [];
  const list = sortRows(
    inView.filter((r) => !nq || r.items.some((id) => norm(byId[id]?.name || '').includes(nq) || norm(byId[id]?.shortName || '').includes(nq))),
    sort, rowName, price);
  const shown = q ? list : list.slice(0, limit);
  // Сводка — по тому, что видно: вкладка и поиск (шапка страницы — по всему списку)
  const sum = summarizeRows(list, price);
  const totalCost = inView.reduce((a, r) => a + rowPrice(r, price) * r.total, 0);
  const money = keep ? (view === 'quests' || view === 'kappa' ? keep.money.quest : view === 'hideout' ? keep.money.hideout
    : view === 'all' ? sumMoney(keep.money.quest, keep.money.hideout) : {}) : {};
  const moneyText = view === 'kappa' ? '' : Object.entries(money).map(([id, v]) => `${num(v)} ${MONEY[id]}`).join(', ');
  const pickView = (v: KeepView) => { setView(v); setLimit(PAGE); setOpenKey(null); };

  const loading = tasks.loading || hideout.loading || items.loading || (ps === 'loading' && !progress.loadError);
  return (
    <section className="kl-page">
      <PageHeader route="needs" sub="Что не продавать: предметы для невыполненных квестов и непостроенного убежища."
        meta={keep ? [`${counts.all} ${plural(counts.all)}`, totalCost > 0 && view === 'all' ? `≈ ${rub(totalCost)}` : null] : undefined} />
      <div className="small muted kl-note">
        Считается по {progress.source === 'account' ? <>отметкам аккаунта <b>{progress.auth.name}</b></> : 'отметкам на этом устройстве'} в
        режиме {mode === 'pve' ? 'PvE' : 'PvP'}: выполненные квесты, отмеченные цели и построенные уровни убежища не учитываются.
        {faction ? ` Квесты фракции ${faction}.`
          : fac ? ` Квесты фракции ${fac} (по выполненным квестам).`
          : ' Фракция не выбрана (выбирается на «Квестах»): у квестов для BEAR и USEC считается один вариант.'}
      </div>
      {progress.loadError && (
        <div className="alert">Не удалось загрузить прогресс из аккаунта: {progress.loadError}. Без него список был бы неверным.
          <button className="btn small" onClick={progress.reload}>Повторить</button></div>
      )}
      <State loading={loading} error={tasks.error || hideout.error || items.error} />
      {keep && (
        <>
          <div className="chips kl-views" role="group" aria-label="Для чего нужны">
            {VIEWS.map(([v, l]) => (
              <button key={v} className={view === v ? 'chip on' : 'chip'} aria-pressed={view === v} onClick={() => pickView(v)}>{l}<b>{counts[v]}</b></button>
            ))}
          </div>
          <div className="toolbar">
            <Search value={q} onChange={setQ} placeholder="Название предмета…" />
            <select value={sort} onChange={(e) => setSort(e.target.value as KeepSort)} aria-label="Сортировка">
              {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          {(sum.rows > 0 || (moneyText && !q)) && (
            <div className="small muted kl-sum">
              {q && <>Найдено: </>}<b className="r6-num">{sum.rows}</b> {plural(sum.rows)}, всего <b className="r6-num">{num(sum.pieces)}</b> шт.
              {sum.cost > 0 && <> · по барахолке ≈ <b className="r6-num">{rub(sum.cost)}</b></>}
              {moneyText && !q && <> · деньгами: {moneyText}</>}
            </div>
          )}
          <div className="list kl-list">
            {shown.map((r) => {
              const group = r.items.length > 1;
              const it = group ? undefined : byId[r.items[0]];
              const p = rowPrice(r, price);
              const isOpenRow = openKey === r.key;
              const rest = r.uses.length - SHORT;
              return (
                <div key={r.key} className={`card kl-row${group ? ' kl-group' : ''}`}>
                  <div className="kl-main">
                    {group ? (
                      <div className="kl-variants" aria-label="Подходит любой из">
                        {r.items.slice(0, 4).map((id) => (
                          <button key={id} className="kl-img" onClick={() => byId[id] && setOpen(byId[id])} title={nameOf(id)}>
                            <Img src={byId[id]?.iconLink} alt={nameOf(id)} size={32} />
                          </button>
                        ))}
                      </div>
                    ) : (
                      <button className="kl-img" onClick={() => it && setOpen(it)} title="Открыть предмет">
                        <Img src={it?.iconLink} alt="" letter={it?.name} size={44} />
                      </button>
                    )}
                    <div className="grow kl-info">
                      {group ? (
                        <div className="title kl-name"><span className="kl-any">Любой из</span>
                          {r.items.slice(0, 6).map((id, i) => (
                            <span key={id}>{i > 0 && ', '}<button className="linkbtn" onClick={() => byId[id] && setOpen(byId[id])}>{byId[id]?.shortName || nameOf(id)}</button></span>
                          ))}
                          {r.items.length > 6 && <span className="muted"> и ещё {r.items.length - 6}</span>}
                        </div>
                      ) : (
                        <button className="title kl-name linkbtn" onClick={() => it && setOpen(it)}>{it?.name || r.items[0]}</button>
                      )}
                      <div className="small muted kl-for">
                        {r.uses.slice(0, SHORT).map(purposeLabel).join(' · ')}
                        {rest > 0 && <> · и ещё {rest}</>}
                      </div>
                      <button className="linkbtn small kl-toggle" aria-expanded={isOpenRow} onClick={() => setOpenKey(isOpenRow ? null : r.key)}>
                        {isOpenRow ? 'Скрыть' : `На что нужно (${r.uses.length})`}
                      </button>
                    </div>
                    <div className="kl-nums">
                      <b className="kl-count r6-num" title="Сколько нужно всего"><span className="kl-x">×</span>{r.total}</b>
                      {r.fir > 0 && <span className="badge fir kl-fir" title="Найденные в рейде: купленные не подойдут">FIR ×{r.fir}</span>}
                      <div className="small kl-price" title={group ? 'Самый дешёвый вариант на барахолке, за штуку и всего' : 'Средняя цена на барахолке за 24 часа, за штуку и всего'}>
                        {p > 0 ? <><span className="muted">{group ? 'от ' : ''}{rub(p)}</span> · <b className="price">{rub(p * r.total)}</b></> : <span className="muted">нет на барахолке</span>}
                      </div>
                    </div>
                  </div>
                  {isOpenRow && (
                    <div className="details kl-uses">
                      {r.uses.map((u, i) => (
                        <div key={i} className="kv">
                          <span>{u.kind === 'quest' ? 'Квест' : 'Убежище'}: {purposeLabel(u)}{u.kappa && <span className="badge kl-kappa" title="Нужен для Каппы">Каппа</span>}</span>
                          <b>×{u.count}{u.fir ? ' FIR' : ''}</b>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <MoreButton shown={shown.length} total={list.length} step={PAGE} onMore={() => setLimit(limit + PAGE)} />
          {list.length === 0 && (inView.length === 0
            ? <RefEmpty icon={<CheckIcon />} text="Ничего не нужно" hint={view === 'all' ? 'Все квесты выполнены и убежище построено — можно продавать.' : 'Для этой вкладки предметы не нужны — смотрите «Все».'}
                onReset={view === 'all' ? undefined : () => pickView('all')} resetLabel="Показать все" />
            : <RefEmpty text="Ничего не найдено" hint="Попробуйте другое название предмета." onReset={() => setQ('')} resetLabel="Сбросить поиск" />)}
        </>
      )}
      {open && <ItemModal item={open} allItems={items.data?.items} needs={modalNeeds} onClose={() => setOpen(null)} onOpen={setOpen} />}
    </section>
  );
}

const plural = (n: number) => pluralOf(n, ['предмет', 'предмета', 'предметов']);

function sumMoney(a: Record<string, number>, b: Record<string, number>) {
  const r = { ...a };
  for (const [k, v] of Object.entries(b)) r[k] = (r[k] || 0) + v;
  return r;
}
