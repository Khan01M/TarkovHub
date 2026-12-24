import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useData, State, Img } from '../ui';
import { wikiUrl } from '../wiki';
import { getGameMode, loadMaps, loadTasks, rub } from '../api';
import { storedLevel, levelChanges } from '../questAvail';
import { readRaids, locName } from '../logimport';
import { useProgress, useLazyNumber } from '../progress';
import { loadQuestData, useOpenTaskIds, QuestData, QuestTask, Gunsmith } from '../questdata';
import { signIn } from '../auth';
import PageHeader from '../components/PageHeader';
import TeamPlan from '../components/TeamPlan';
import StoryNow from '../components/StoryNow';
import TraderTimers from '../components/TraderTimers';
import ServerStatus from '../components/ServerStatus';
import RaidStats from '../components/RaidStats';
import { toast } from '../components/Toast';
import { ObjIcon } from '../icons';
import { useChipInView, useCurrentMap } from '../currentMap';
import { canonMap, questMaps, questsByMap } from '../mapQuests';



export default function Overview() {
  const mode = getGameMode();
  const { data, error, loading } = useData(loadQuestData);
  const progress = useProgress(mode);
  // Уровень и лояльность — общие со страницей «Квесты» (хранятся вместе с прогрессом)
  const level = storedLevel(progress.done);
  // Пустое поле — «любой» (уровень оценивается по квестам); сохраняем по уходу с поля, Enter или паузе
  const levelInput = useLazyNumber(level, (s) => {
    const v = s.trim() === '' ? 0 : Math.max(0, Math.min(79, Math.floor(Number(s)) || 0));
    if (v !== storedLevel(progress.done)) progress.setMarks((cur) => levelChanges(cur, v)).catch(() => { /* saveError */ });
  }, 600, !progress.canEdit);

  // Текущие = открытые сейчас у торговцев (то же правило, что на странице «Квесты»)
  const open = useOpenTaskIds(progress.done);
  const openIds = open.ids;
  // Локации квестов — из общего списка: правило «квесты на карте» одно на все страницы
  const tasks = useData(loadTasks).data?.tasks;
  const current = useMemo<CurTask[]>(() => {
    if (!data || !openIds) return [];
    const maps = new Map((tasks || []).map((t) => [t.id, questMaps(t)]));
    return data.tasks.filter((t) => openIds.has(t.id)).map((t) => ({ ...t, maps: maps.get(t.id) }));
  }, [data, openIds, tasks]);
  // Карта общая с «Рейдом» и «Картами»
  const maps = useData(loadMaps).data?.maps;
  const cur = useCurrentMap(maps || NO_MAPS, mode);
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
  const mapRows = useMemo<MapRow[]>(() => (tasks && openIds ? questsByMap(tasks, openIds).maps.map((g) => ({ name: g.map, tasks: g.tasks.length })) : []), [tasks, openIds]);
  // Галочка «выполнен» прямо в списке: квест сразу уходит из текущих, поэтому всегда тост с «Отменить»
  // (побочные отметки «взят»/«провален» ставит и откатывает setMarksUndoable)
  const markDone = (t: QuestTask) => {
    const { undo } = progress.setMarksUndoable({ [t.id]: true });
    toast(`Выполнен: ${t.name}`, undo ? { undo } : {});
  };

  return (
    <section>
      <PageHeader route="overview" sub="Ваш план на рейд: открытые задания, на какую карту идти и что взять с собой." />
      <RaidHeader rows={openIds && data ? mapRows : null} busy={loading || progress.loading || open.loading} goMap={goMap} levelInput={
        <label className="small ov-level" title="Текущие задания — те, что открыты сейчас у торговцев: по уровню, лояльности и выполненным квестам. Лояльность и фракция — на странице «Квесты».">Мой уровень{' '}
          <input className="search level-input" type="number" min={1} max={79} placeholder="любой" disabled={!progress.canEdit} {...levelInput} />
        </label>
      } />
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

// ---------- Шапка рейда: куда идти и что взять ----------
type MapRow = { name: string; tasks: number };
type CurTask = QuestTask & { maps?: string[] };
const NO_MAPS: never[] = [];
const scrollToBlock = (id: string) => document.getElementById(id)?.scrollIntoView({ block: 'start',
  behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
const toRaidItems = () => scrollToBlock('ov-raid');
const toCurrent = () => scrollToBlock('ov-current');

function RaidHeader({ rows, busy, goMap, levelInput }: { rows: MapRow[] | null; busy: boolean; goMap: (map: string) => void; levelInput: ReactNode }) {
  return (
    <div className="card ov-raidhead">
      <div className="ov-raidhead-row">
        <span className="ov-raidhead-label">Куда идти</span>
        {rows && rows.length > 0 && rows.slice(0, 3).map((r) => (
          <a key={r.name} href="#/maps" className="ov-mapchip" onClick={() => goMap(r.name)} title={`${r.name}: текущих заданий — ${r.tasks}. Откроется схема с точками заданий`}>
            {r.name} <b>{r.tasks}</b>
          </a>
        ))}
        {rows && rows.length === 0 && <span className="muted small">нет заданий, привязанных к картам</span>}
        {!rows && busy && <span className="muted small">считаем…</span>}
      </div>
      <div className="ov-raidhead-row">
        <button className="btn small ov-raidhead-go" onClick={toRaidItems} disabled={!rows}>Что взять в рейд ↓</button>
        <button className="btn small ov-raidhead-go" onClick={toCurrent} disabled={!rows}>Задания ↓</button>
        {levelInput}
      </div>
    </div>
  );
}

// ---------- Приоритет карт ----------
// Топ-3 уже в «Куда идти», поэтому полный список свёрнут: на телефоне закрыт, на ПК открыт
const wide = () => !window.matchMedia?.('(max-width: 640px)').matches;
function MapPriority({ rows, goMap }: { rows: MapRow[]; goMap: (map: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.tasks));
  const [open] = useState(wide);
  return (
    <details className="card ov-block ov-allmaps" open={open}>
      <summary><b>Все карты по заданиям</b> <span className="muted small">· {rows.length}</span></summary>
      <p className="muted small">Где больше всего ваших текущих заданий.</p>
      {rows.length === 0 && <div className="muted small">Нет заданий, привязанных к картам.</div>}
      {rows.map((r, i) => (
        <a key={r.name} href={`#/maps`} onClick={() => goMap(r.name)} className="prio-row">
          <span className="prio-n">{i + 1}</span>
          <span className="grow">{r.name}</span>
          <span className="prio-bar"><i style={{ width: `${(r.tasks / max) * 100}%` }} /></span>
          <b>{r.tasks}</b><span className="muted small"> зад.</span>
        </a>
      ))}
      {rows.length > 0 && <p className="muted small">Нажмите на карту — откроется схема с точками заданий.</p>}
    </details>
  );
}

// ---------- Гонщики ----------
function ago(t: number) {
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 60) return `${Math.max(1, min)} мин назад`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} ч назад`;
  return `${Math.round(h / 24)} дн назад`;
}
function GoonTracker({ data }: { data: QuestData }) {
  const r = data.goonReports;
  const last = r[0];
  // Без свежих сообщений — одна строка вместо большой пустой карточки
  if (!last) return (
    <div className="card ov-block ov-line ov-goon-empty small">
      <span className="grow"><b>Кочевники</b> <span className="muted">· свежих сообщений нет в этом режиме</span></span>
      <a className="link small" href="#/bosses/knight">Страница Рыцаря →</a>
    </div>
  );
  return (
    <div className="card">
      <h3>Отслеживание Кочевников</h3>
      <p className="muted small">Гонщики — Рыцарь, Птичий Глаз и Большая Труба — кочуют между картами. Последние сообщения игроков (данные tarkov.dev):</p>
      <div className="goon-now">Последний раз: <b>{last.map}</b> · {ago(last.time)}</div>
      <ul className="plain goon-list">{r.slice(1, 8).map((x, i) => <li key={i}>{x.map} <span className="muted small">· {ago(x.time)}</span></li>)}</ul>
      <a className="link small" href="#/bosses/knight">Страница Рыцаря →</a>
    </div>
  );
}

// ---------- Оружейник ----------
function Gunsmiths({ data, current }: { data: QuestData; current: QuestTask[] }) {
  const [showAll, setShowAll] = useState(false);
  const curIds = new Set(current.map((t) => t.id));
  const names = new Map(data.tasks.map((t) => [t.id, t]));
  const list = data.gunsmith.filter((g) => showAll || curIds.has(g.taskId));
  // Свёрнут по умолчанию: в заголовке — итог по взятым частям
  const [open, setOpen] = useState(false);
  const taken = data.gunsmith.filter((g) => curIds.has(g.taskId));
  const takenNames = taken.map((g) => names.get(g.taskId)?.name.replace(/^Оружейник\.?\s*/, '')).filter(Boolean);
  const sum = taken.length ? `сейчас ${taken.length}: ${takenNames.join(', ')}` : 'сейчас нет взятых частей';
  return (
    <div className="card ov-block">
      <h3 className="ov-fold-h">
        <button className="ov-fold" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span className="ov-fold-title">Оружейник</span>
          <span className="grow muted small ov-fold-sum">{sum}</span>
          <span className="ov-fold-act">{open ? 'Скрыть' : 'Показать'} <span aria-hidden="true">{open ? '▾' : '▸'}</span></span>
        </button>
      </h3>
      {open && (
        <>
          <div className="ov-head">
            <button className={showAll ? 'chip on' : 'chip'} onClick={() => setShowAll(!showAll)}>{showAll ? 'Показаны все части' : 'Показать все части'}</button>
          </div>
          {!showAll && list.length === 0 && <div className="muted small">Сейчас у вас нет взятых частей «Оружейника». Нажмите «Показать все части», чтобы посмотреть любую сборку.</div>}
          <div className="gs-list">
            {list.map((g, i) => <GunsmithCard key={g.taskId + g.weapon} g={g} data={data} task={names.get(g.taskId)} initiallyOpen={i === 0} />)}
          </div>
        </>
      )}
    </div>
  );
}

function ItemLine({ id, data, note }: { id: string; data: QuestData; note?: string }) {
  const it = data.items[id];
  if (!it) return null;
  return (
    <div className="gs-item">
      <Img src={it.icon} alt="" size={44} />
      <div className="grow">
        <div>{it.name}</div>
        {it.sellers.length > 0
          ? <div className="muted small">{it.sellers.slice(0, 3).join(' · ')}</div>
          : <div className="muted small">У торговцев нет{it.price ? ', только барахолка' : ''}</div>}
        {note && <div className="small gs-note">{note}</div>}
      </div>
      <b className="price">{rub(it.price)}</b>
    </div>
  );
}

function GunsmithCard({ g, data, task, initiallyOpen }: { g: Gunsmith; data: QuestData; task?: QuestTask; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(!!initiallyOpen);
  const total = [g.weapon, ...g.parts].reduce((s, id) => s + (data.items[id]?.price || 0), 0);
  const opLabel = (op: string) => (op === '>=' ? 'не меньше' : op === '<=' ? 'не больше' : op === '>' ? 'больше' : op === '<' ? 'меньше' : op);
  return (
    <div className="gs-card">
      <button className="gs-title" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="grow">{task?.name || 'Оружейник'}</span>
        <span className="muted small">{task?.trader}{task && task.minPlayerLevel > 1 ? ` · ур. ${task.minPlayerLevel}` : ''}</span>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="gs-body">
          <div className="gs-col">
            <h4>Основа</h4>
            <ItemLine id={g.weapon} data={data} />
            {g.parts.length > 0 && <h4>Обязательные детали</h4>}
            {g.parts.map((p) => <ItemLine key={p} id={p} data={data} note="Нужна именно эта деталь — замены нет" />)}
            {g.categories.map((c) => (
              <div key={c.id}>
                <h4>Любой модуль: {c.name.toLowerCase()}</h4>
                <div className="muted small">Подойдёт любой совместимый — вот самые дешёвые варианты, чем можно закрыть:</div>
                {c.options.length ? c.options.map((p) => <ItemLine key={p} id={p} data={data} />) : <div className="muted small">Совместимых вариантов не нашлось.</div>}
              </div>
            ))}
            <div className="gs-total">Основа и обязательные детали: <b>{rub(total)}</b></div>
          </div>
          <div className="gs-col">
            <h4>Нужные характеристики</h4>
            {g.reqs.length ? (
              <table className="table gs-reqs"><tbody>
                {g.reqs.map((r) => <tr key={r.key}><td>{r.label}</td><td className="muted">{opLabel(r.op)}</td><td><b>{r.value}{r.unit}</b></td></tr>)}
              </tbody></table>
            ) : <div className="muted small">Особых требований нет.</div>}
            <p className="muted small">Характеристики собранного оружия видно в игре при сборке у Механика. Эргономику поднимают рукоятки, приклады и цевья, отдачу снижают дульные устройства и приклады.</p>
            {wikiUrl(task?.name, task?.wikiLink) && <a className="link small" href={wikiUrl(task?.name, task?.wikiLink)} target="_blank" rel="noreferrer">Гайд по сборке в Wiki ↗</a>}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Что взять в рейд ----------
type Need = { id: string; n: number; alts?: string[] };
type TaskNeeds = { task: QuestTask; maps: string[]; keys: Need[]; markers: Need[]; plant: Need[] };

/** Что нужно взять под каждое текущее задание, с картами. Выполненные цели не учитываются. */
function taskNeeds(data: QuestData, current: QuestTask[], done: Record<string, boolean>): TaskNeeds[] {
  const out: TaskNeeds[] = [];
  for (const t of current) {
    const r: TaskNeeds = { task: t, maps: [], keys: [], markers: [], plant: [] };
    const add = (list: Need[], id: string, n: number, alts?: string[]) => {
      const x = list.find((y) => y.id === id);
      if (x) x.n += n; else list.push({ id, n, alts });
    };
    for (const o of t.objectives) {
      if (done['o:' + o.id]) continue;
      const before = r.keys.length + r.markers.length + r.plant.length;
      for (const alts of o.keys) if (!r.keys.some((k) => k.id === alts[0])) r.keys.push({ id: alts[0], n: 1, alts: alts.slice(1) });
      if (o.marker) add(r.markers, o.marker, o.count || 1);
      for (const p of o.plant) add(r.plant, p, o.count || 1);
      if (r.keys.length + r.markers.length + r.plant.length > before) for (const m of o.maps) if (data.mapNames[m] && !r.maps.includes(m)) r.maps.push(m);
    }
    if (r.keys.length || r.markers.length || r.plant.length) out.push(r);
  }
  return out;
}

function RaidItems({ data, current, done, chosen, pick }: {
  data: QuestData; current: CurTask[]; done: Record<string, boolean>; chosen: string; pick: (map: string) => void;
}) {
  const [by, setBy] = useState<'map' | 'quest'>(() => { try { return (localStorage.getItem('raidBy') as 'map' | 'quest') || 'map'; } catch { return 'map'; } });
  const setByS = (v: 'map' | 'quest') => { setBy(v); try { localStorage.setItem('raidBy', v); } catch { /* ignore */ } };
  // Карты — по названию, ночные и «21+» варианты вместе с основной; скрытых (обучение) среди локаций квеста нет
  const needs = useMemo(() => taskNeeds(data, current, done).map((r) => {
    const own = questMaps(r.task as CurTask);
    return { ...r, maps: [...new Set(r.maps.map((m) => canonMap(data.mapNames[m])))].filter((m) => own.includes(m)) };
  }), [data, current, done]);
  const ANY = '*';
  // Карты с числом заданий, которым что-то нужно; «*» — задания без конкретной карты
  const maps = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of needs) for (const m of r.maps.length ? r.maps : [ANY]) c[m] = (c[m] || 0) + 1;
    // Выбранная карта есть в ленте всегда, даже если брать на неё нечего
    if (chosen) c[chosen] ||= 0;
    const last = (m: string) => Number(m === ANY);
    return Object.entries(c).sort((a, b) => b[1] - a[1] || last(a[0]) - last(b[0]) || a[0].localeCompare(b[0], 'ru'));
  }, [needs, chosen]);
  // «Любая карта» — не карта: другим страницам не передаётся
  const [any, setAny] = useState(false);
  const activeMap = any && maps.some(([m]) => m === ANY) ? ANY : chosen || maps[0]?.[0] || '';
  const setMap = (m: string) => { setAny(m === ANY); if (m !== ANY) pick(m); };
  const mapName = (m: string) => (m === ANY ? 'Любая карта' : m);
  const chipsRef = useRef<HTMLDivElement>(null);
  useChipInView(chipsRef, by + activeMap);
  const onMap = needs.filter((r) => (r.maps.length ? r.maps.includes(activeMap) : activeMap === ANY));
  const [openQ, setOpenQ] = useState<string | null>(null);

  // Итого на один рейд: ключи без повторов, маркеры и закладки суммой
  const total = useMemo(() => {
    const keys: Record<string, { alts?: string[]; tasks: string[] }> = {}, cnt: Record<string, { n: number; tasks: string[] }> = {};
    for (const r of onMap) {
      for (const k of r.keys) { const x = (keys[k.id] ||= { alts: k.alts, tasks: [] }); x.tasks.push(r.task.name); }
      for (const k of [...r.markers, ...r.plant]) { const x = (cnt[k.id] ||= { n: 0, tasks: [] }); x.n += k.n; x.tasks.push(r.task.name); }
    }
    return { keys, cnt };
  }, [onMap]);

  const Row = ({ id, n, note, alts }: { id: string; n?: number; note?: string; alts?: string[] }) => {
    const it = data.items[id];
    return (
      <div className="raid-item">
        <Img src={it?.icon} alt="" size={36} />
        <div className="grow">
          <div>{it?.name || id}{n && n > 1 ? <b> ×{n}</b> : ''}</div>
          {alts && alts.length > 0 && <div className="muted small">или: {alts.map((a) => data.items[a]?.name || a).join(', ')}</div>}
          {note && <div className="muted small">{note}</div>}
        </div>
        {it?.price ? <span className="muted small">{rub(it.price)}</span> : null}
      </div>
    );
  };
  const Items = ({ r }: { r: TaskNeeds }) => (
    <>
      {r.keys.map((k) => <Row key={'k' + k.id} id={k.id} alts={k.alts} note="ключ" />)}
      {r.markers.map((k) => <Row key={'m' + k.id} id={k.id} n={k.n} note="маркер" />)}
      {r.plant.map((k) => <Row key={'p' + k.id} id={k.id} n={k.n} note="заложить" />)}
    </>
  );

  return (
    <div className="card ov-block ov-raid" id="ov-raid">
      <div className="ov-head">
        <h3>Что взять в рейд</h3>
        <div className="seg small-seg">
          <button className={by === 'map' ? 'on' : ''} onClick={() => setByS('map')}>По локациям</button>
          <button className={by === 'quest' ? 'on' : ''} onClick={() => setByS('quest')}>По квестам</button>
        </div>
      </div>
      {needs.length === 0 && <div className="muted small">Для текущих заданий ключи, маркеры и закладки не нужны.</div>}

      {by === 'map' && needs.length > 0 && (
        <>
          <p className="muted small">Число у карты — задания, для которых нужны ключи, маркеры или закладки.</p>
          <div className="chips" ref={chipsRef} role="group" aria-label="Карта рейда">
            {maps.map(([m, n]) => <button key={m} className={m === activeMap ? 'chip on' : 'chip'} aria-pressed={m === activeMap} onClick={() => setMap(m)}>{mapName(m)} <b>{n}</b></button>)}
          </div>
          <div className="raid-total">
            <h4>Взять на {mapName(activeMap)}</h4>
            {onMap.length === 0 && <div className="muted small">Для заданий на этой карте ключи, маркеры и закладки не нужны.</div>}
            {Object.entries(total.keys).map(([id, x]) => <Row key={'k' + id} id={id} alts={x.alts} note={`ключ · ${x.tasks.join(', ')}`} />)}
            {Object.entries(total.cnt).map(([id, x]) => <Row key={'c' + id} id={id} n={x.n} note={x.tasks.join(', ')} />)}
          </div>
          {onMap.length > 0 && <h4>По заданиям на этой карте</h4>}
          <div className="raid-tasks">
            {onMap.map((r) => (
              <details key={r.task.id} className="raid-task">
                <summary><b>{r.task.name}</b> <span className="muted small">· {r.task.trader} · {r.keys.length + r.markers.length + r.plant.length} предм.</span></summary>
                <Items r={r} />
              </details>
            ))}
          </div>
        </>
      )}

      {by === 'quest' && needs.length > 0 && (
        <div className="raid-tasks">
          {needs.map((r) => (
            <div key={r.task.id} className="raid-task">
              <button className="raid-q" onClick={() => setOpenQ(openQ === r.task.id ? null : r.task.id)} aria-expanded={openQ === r.task.id}>
                <span className="grow"><b>{r.task.name}</b> <span className="muted small">· {r.task.trader}</span></span>
                <span className="muted small">{r.maps.length ? r.maps.map(mapName).join(', ') : 'любая карта'}</span>
                <span className="small">{openQ === r.task.id ? '▲' : '▼'}</span>
              </button>
              {openQ === r.task.id && <Items r={r} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Мои рейды (из логов игры) ----------
function RaidHistory({ mode }: { mode: string }) {
  const raids = useMemo(() => readRaids(mode as any), [mode]);
  if (!raids.length) return (
    <div className="card ov-block">
      <h3>Мои рейды</h3>
      <div className="muted small">Пока пусто. Импортируйте логи игры на странице <a className="link" href="#/quests">Квесты</a> — здесь появится история рейдов по картам.</div>
    </div>
  );
  const byMap: Record<string, number> = {};
  for (const r of raids) byMap[locName(r.map)] = (byMap[locName(r.map)] || 0) + 1;
  const week = raids.filter((r) => r.t > Date.now() - 7 * 864e5).length;
  const fmt = (t: number) => new Date(t).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return (
    <div className="card ov-block">
      <h3>Мои рейды <span className="muted small">· всего {raids.length}, за неделю {week}</span></h3>
      <div className="chips">
        {Object.entries(byMap).sort((a, b) => b[1] - a[1]).map(([m, n]) => <span key={m} className="chip">{m} <b>{n}</b></span>)}
      </div>
      <div className="raid-hist">
        {raids.slice(0, 8).map((r) => <div key={r.id} className="kv"><span>{locName(r.map)}</span><span className="muted small">{fmt(r.t)}</span></div>)}
      </div>
      <div className="muted small">По логам игры, хранится на этом устройстве. Обновляется при импорте логов.</div>
    </div>
  );
}

// ---------- Текущие задания ----------
function CurrentList({ data, current, canEdit, onDone }: {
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
