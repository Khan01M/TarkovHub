// «Коллекционер» (#/collector) — вкладка «Нужного»: квест Скупщика, предметы стримеров с отметкой «нашёл».
// Список — из самого квеста (tarkov.dev), отметка — цель квеста `o:<id>`, расчёт — collector.ts.
import { useMemo, useState } from 'react';
import { useData, State, Search, norm, Img } from '../ui';
import { wikiUrl } from '../wiki';
import { loadTasks, loadItems, getGameMode, rub } from '../api';
import type { Item } from '../api';
import { useProgress } from '../progress';
import { ownerLock } from '../account';
import ItemModal, { useLazyNeeds } from '../components/ItemModal';
import { COLLECTOR_HINTS, collectorRows, findCollector, missingReqs, viewCollector } from '../collector';
import type { CollectorView } from '../collector';
import PageHeader, { plural } from '../components/PageHeader';
import RefEmpty from '../components/RefEmpty';
import { Fold, Reqs, Seg, Status, Tabs } from '../components/kit';
import type { Req } from '../components/kit';
import { NEED_TABS } from './Needs';
import { CheckIcon } from '../icons';
import { useSession } from '../storage';
import type { Codec } from '../storage';

const VIEWS: [CollectorView, string][] = [['left', 'Не найдено'], ['found', 'Найдено'], ['all', 'Все']];
const VIEW_C: Codec<CollectorView> = { dec: (r) => (VIEWS.some(([v]) => v === r) ? (r as CollectorView) : undefined), enc: (v) => v };
const fleaPrice = (it?: Item) => (it ? it.avg24hPrice || it.lastLowPrice || 0 : 0);

export default function Collector() {
  const tasks = useData(loadTasks);
  const items = useData(loadItems);
  const mode = getGameMode();
  const progress = useProgress(mode);
  const { done } = progress;
  const [view, setView] = useSession<CollectorView>('s:collector:view', 'left', VIEW_C);
  const [q, setQ] = useSession('s:collector:q', '');
  const [open, setOpen] = useState<Item | null>(null);
  const { needs, loader } = useLazyNeeds(!!open);

  const byId = useMemo(() => {
    const m: Record<string, Item> = {};
    for (const it of items.data?.items || []) m[it.id] = it;
    return m;
  }, [items.data]);

  const task = tasks.data ? findCollector(tasks.data.tasks) : undefined;
  const rows = useMemo(() => (task ? collectorRows(task, done) : []), [task, done]);
  const found = rows.filter((r) => r.found).length;
  const total = rows.length;
  const handed = !!(task && done[task.id]);
  const missing = task && tasks.data ? missingReqs(task, tasks.data.tasks, done) : [];
  const lock = ownerLock(progress.auth);

  const nq = norm(q);
  const inView = viewCollector(rows, view);
  const list = inView.filter((r) => !nq || norm(byId[r.itemId]?.name || '').includes(nq) || norm(byId[r.itemId]?.shortName || '').includes(nq));
  const leftCost = rows.filter((r) => !r.found).reduce((a, r) => a + fleaPrice(byId[r.itemId]) * r.count, 0);
  const canMark = progress.canEdit && !handed;
  const count: Record<CollectorView, number> = { left: total - found, found, all: total };

  // Уровень и лояльность сайт знает только со слов игрока, поэтому они «проверьте сами»
  const reqs: Req[] = task ? [
    { ok: null, text: `Уровень ${task.minPlayerLevel}` },
    ...(task.loyalty > 1 ? [{ ok: null, text: `${task.trader}, лояльность ${task.loyalty}` }] : []),
    ...task.traderReqs.map((t) => ({ ok: null, text: t })),
    ...(missing.length ? missing.map((m) => ({ ok: false, text: `Квест «${m}»` })) : [{ ok: true, text: 'Все нужные квесты выполнены' }]),
  ] : [];

  const loading = tasks.loading || items.loading || (progress.loading && !progress.loadError);
  return (
    <section className="ux-needs-page">
      <PageHeader route="needs" sub="Квест Скупщика для Каппы: принести предметы стримеров, найденные в рейде." />
      <Tabs label="Разделы «Нужного»" items={NEED_TABS} value="collector" />
      {progress.loadError && (
        <div className="alert">Не удалось загрузить прогресс из аккаунта: {progress.loadError}.
          <button className="btn small" onClick={progress.reload}>Повторить</button></div>
      )}
      {progress.saveError && <div className="alert">Не удалось сохранить: {progress.saveError} <button className="btn small" onClick={progress.retry}>Повторить</button></div>}
      <State loading={loading} error={tasks.error || items.error} />
      {!loading && tasks.data && !task && <RefEmpty text="Квест «Коллекционер» не найден в данных" hint="Данные tarkov.dev могли измениться, загляните позже." />}
      {task && (
        <>
          <div className="ux-needs-prog">
            <p><b className="k-num">{found}</b> из {total} {plural(total, ['предмета', 'предметов', 'предметов'])} найдено</p>
            {handed ? <Status kind="done">Квест сдан</Status> : leftCost > 0 && <span className="k-sub">Остальные стоят на барахолке около {rub(leftCost)}, но купленные не засчитают</span>}
            <div className="ux-needs-bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={found} aria-label="Найдено предметов">
              <span style={{ transform: `scaleX(${total ? found / total : 0})` }} />
            </div>
          </div>
          {lock && <p className="k-note ux-needs-lead">{lock}.</p>}

          <div className="ux-needs-tools">
            <Seg label="Какие предметы показать" value={view} onChange={setView} items={VIEWS.map(([v, l]) => [v, <>{l} <b className="k-num">{count[v]}</b></>])} />
            <Search value={q} onChange={setQ} placeholder="Название предмета…" />
          </div>

          <div className="ux-needs-coll">
            {list.map((r) => {
              const it = byId[r.itemId];
              const name = it?.name || r.itemId;
              const hint = COLLECTOR_HINTS[r.itemId];
              const wiki = wikiUrl(it?.name, it?.wikiLink);
              const p = fleaPrice(it);
              return (
                <div key={r.objId} className={`ux-needs-find${r.found ? ' got' : ''}`}>
                  <button type="button" className="ux-needs-img" tabIndex={-1} aria-hidden="true" onClick={() => it && setOpen(it)}><Img src={it?.iconLink} alt="" letter={name} size={44} /></button>
                  <div className="ux-needs-info">
                    <button type="button" className="ux-needs-name" onClick={() => it && setOpen(it)}>{name}{r.count > 1 && `, ${r.count} шт.`}</button>
                    <span className="ux-needs-meta">
                      {hint ? <span>{hint}</span> : wiki ? <a className="link" href={wiki} target="_blank" rel="noreferrer" title="Страница предмета на вики">Где искать ↗</a> : <span>Место не уточнено</span>}
                      {p > 0 && <span className="k-num">{rub(p)}</span>}
                    </span>
                  </div>
                  <button type="button" className="btn ghost ux-needs-mark" aria-pressed={r.found} aria-label={`${name}: ${r.found ? 'найден, снять отметку' : 'отметить, что найден'}`}
                    disabled={!canMark} onClick={() => progress.toggle('o:' + r.objId)}>
                    {r.found ? <><CheckIcon /> Найден</> : 'Нашёл'}
                  </button>
                </div>
              );
            })}
          </div>
          {list.length === 0 && (inView.length === 0
            ? <RefEmpty icon={<CheckIcon />} text={view === 'left' ? 'Всё найдено' : 'Пока ничего не отмечено'}
                hint={view === 'left' ? 'Можно нести Скупщику.' : 'Нашли предмет в рейде, нажмите «Нашёл» рядом с ним.'}
                onReset={() => setView('all')} resetLabel="Показать все" />
            : <RefEmpty text="Ничего не найдено" hint="Попробуйте другое название." onReset={() => setQ('')} resetLabel="Сбросить поиск" />)}

          <div className="ux-needs-help">
            {!handed && (
              <Fold head={<span className="k-grow">Когда откроется квест <span className="k-sub">уровень {task.minPlayerLevel}{missing.length > 0 && `, осталось квестов: ${missing.length}`}</span></span>}>
                <Reqs list={reqs} />
              </Fold>
            )}
            <Fold head="Как отмечать">
              <p className="k-note">Нашли предмет в рейде, сразу нажмите «Нашёл». Он пропадёт из списка «Все предметы», а в «Квестах» цель станет выполненной.</p>
              <p className="k-note">Отметки сохраняются {progress.source === 'account' ? <>в аккаунте <b>{progress.auth.name}</b></> : 'на этом устройстве'}, режим {mode === 'pve' ? 'PvE' : 'PvP'}.</p>
            </Fold>
          </div>
        </>
      )}
      {loader}
      {open && <ItemModal item={open} allItems={items.data?.items} needs={needs} onClose={() => setOpen(null)} onOpen={setOpen} />}
    </section>
  );
}
