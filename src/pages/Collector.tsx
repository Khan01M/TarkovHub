// «Коллекционер» (#/collector): квест Скупщика — сетка предметов стримеров с отметкой «нашёл».
// Список — из самого квеста (tarkov.dev), отметка — цель квеста `o:<id>`, расчёт — collector.ts.
import { useMemo, useState } from 'react';
import { useData, State, Search, norm, Img } from '../ui';
import { wikiUrl } from '../wiki';
import { loadTasks, loadItems, getGameMode, rub } from '../api';
import type { Item } from '../api';
import { useProgress } from '../progress';
import ItemModal, { useLazyNeeds } from '../components/ItemModal';
import { COLLECTOR_HINTS, collectorRows, findCollector, missingReqs, viewCollector } from '../collector';
import type { CollectorView } from '../collector';
import PageHeader from '../components/PageHeader';
import RefEmpty from '../components/RefEmpty';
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

  const nq = norm(q);
  const inView = viewCollector(rows, view);
  const list = inView.filter((r) => !nq || norm(byId[r.itemId]?.name || '').includes(nq) || norm(byId[r.itemId]?.shortName || '').includes(nq));
  const leftCost = rows.filter((r) => !r.found).reduce((a, r) => a + fleaPrice(byId[r.itemId]) * r.count, 0);
  const canMark = progress.canEdit && !handed;

  const loading = tasks.loading || items.loading || (progress.loading && !progress.loadError);
  return (
    <section className="cl-page">
      <PageHeader route="collector" sub="Квест Скупщика: принести предметы стримеров, найденные в рейде. Нужен для Каппы."
        meta={task ? [`найдено ${found} из ${total}`] : undefined} />
      {progress.loadError && (
        <div className="alert">Не удалось загрузить прогресс из аккаунта: {progress.loadError}.
          <button className="btn small" onClick={progress.reload}>Повторить</button></div>
      )}
      <State loading={loading} error={tasks.error || items.error} />
      {!loading && tasks.data && !task && <RefEmpty text="Квест «Коллекционер» не найден в данных" hint="Данные tarkov.dev могли измениться — загляните позже." />}
      {task && (
        <>
          <div className="cl-bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={found} aria-label="Найдено предметов">
            <span style={{ transform: `scaleX(${total ? found / total : 0})` }} />
          </div>

          <div className="card cl-req">
            {handed ? (
              <div className="cl-req-done"><CheckIcon /> Квест сдан — все предметы отмечены.</div>
            ) : (
              <>
                <div className="cl-req-line"><b>Открывается:</b> уровень {task.minPlayerLevel}+{task.loyalty > 1 && <>, {task.trader} ЛЛ{task.loyalty}</>}
                  {task.traderReqs.length > 0 && <>, {task.traderReqs.join(', ')}</>}.</div>
                <div className="cl-req-line">
                  {missing.length === 0
                    ? <><b className="cl-ok">Цепочки готовы:</b> все нужные квесты выполнены.</>
                    : <><b>Сначала выполнить:</b> {missing.join(', ')}.</>}
                </div>
                <div className="small muted cl-req-line">
                  Предмет сдаётся только найденным в рейде (FIR) — купленный не подойдёт. Нашли — сразу отметьте здесь:
                  отметка сохраняется {progress.source === 'account' ? <>в аккаунте <b>{progress.auth.name}</b></> : 'на этом устройстве'} ({mode === 'pve' ? 'PvE' : 'PvP'}) и
                  убирает предмет из «Нужных предметов».
                </div>
              </>
            )}
          </div>

          <div className="chips cl-views" role="group" aria-label="Какие предметы показать">
            {VIEWS.map(([v, l]) => {
              const n = v === 'all' ? total : v === 'found' ? found : total - found;
              return <button key={v} className={view === v ? 'chip on' : 'chip'} aria-pressed={view === v} onClick={() => setView(v)}>{l}<b>{n}</b></button>;
            })}
          </div>
          <div className="toolbar"><Search value={q} onChange={setQ} placeholder="Название предмета…" /></div>
          {view === 'left' && leftCost > 0 && !q && (
            <div className="small muted cl-sum">Осталось найти: <b className="r6-num">{total - found}</b> · по барахолке ≈ <b className="r6-num">{rub(leftCost)}</b></div>
          )}

          <div className="cl-grid">
            {list.map((r) => {
              const it = byId[r.itemId];
              const name = it?.name || r.itemId;
              const hint = COLLECTOR_HINTS[r.itemId];
              const p = fleaPrice(it);
              return (
                <div key={r.objId} className={r.found ? 'card cl-card found' : 'card cl-card'}>
                  <button className="cl-img" onClick={() => it && setOpen(it)} title="Подробнее о предмете">
                    <Img src={it?.iconLink} alt="" letter={name} size={64} />
                    {r.found && <span className="cl-tick" aria-hidden="true"><CheckIcon /></span>}
                  </button>
                  <button className="title cl-name linkbtn" onClick={() => it && setOpen(it)}>{name}</button>
                  <div className="small muted cl-where">
                    {hint ? <>Где: {hint}</> : wikiUrl(it?.name, it?.wikiLink) ? <a className="link" href={wikiUrl(it?.name, it?.wikiLink)} target="_blank" rel="noreferrer">Где искать — вики ↗</a> : 'Место не уточнено'}
                  </div>
                  {p > 0 && <div className="small muted cl-price">≈ {rub(p)}</div>}
                  <button className={r.found ? 'btn cl-mark on' : 'btn cl-mark'} aria-pressed={r.found}
                    disabled={!canMark} onClick={() => progress.toggle('o:' + r.objId)}>
                    {r.found ? <><CheckIcon /> Найден</> : 'Нашёл'}
                  </button>
                </div>
              );
            })}
          </div>
          {list.length === 0 && (inView.length === 0
            ? <RefEmpty icon={<CheckIcon />} text={view === 'left' ? 'Всё найдено' : 'Пока ничего не отмечено'}
                hint={view === 'left' ? 'Можно нести Скупщику.' : 'Нашли предмет в рейде — нажмите «Нашёл» на его карточке.'}
                onReset={() => setView('all')} resetLabel="Показать все" />
            : <RefEmpty text="Ничего не найдено" hint="Попробуйте другое название." onReset={() => setQ('')} resetLabel="Сбросить поиск" />)}
        </>
      )}
      {loader}
      {open && <ItemModal item={open} allItems={items.data?.items} needs={needs} onClose={() => setOpen(null)} onOpen={setOpen} />}
    </section>
  );
}
