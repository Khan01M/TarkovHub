import { ownerLock, saveFailText } from '../account';
import { failText } from '../failText';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useData, State, Search } from '../ui';
import { wikiUrl } from '../wiki';
import { num, loadTasks, getGameMode, GameMode, MODE_NAME } from '../api';
import { useProgress, useTeam, Teammate, readLegacy, archiveLegacy, addLocal, readLocal, uploadMarks, useLazyNumber } from '../progress';
import { signIn } from '../auth';
import { forFaction, playerLevel, playerLL, availabilityFor, storedLevel, levelChanges, llChanges } from '../questAvail';
import { parseLogs, marksFromLogs, LogResult, saveRaids } from '../logimport';
import { canAutoApply, closeReview, disconnectWatch, folderFiles, importChanges, keepUnknown, ownerOf, pauseWatch, pickFolder, resumeWatch, useLogWatch, watchSupported } from '../logwatch';
import { isTaken, parsePicked, takenByAll, togglePicked } from '../together';
import { holdId, listInexact, matchQuest, NO_HELD, outsideFilters, PAGE, portion, questNorm, runs, statusNote, syncHeld } from '../questsView';
import { loadQuestData } from '../questdata';
import Gunsmiths from '../components/now/Gunsmiths';
import { Seg, Status } from '../components/kit';
import type { Task } from '../api';
import PageHeader from '../components/PageHeader';
import RefEmpty from '../components/RefEmpty';
import LogQuests from '../components/LogQuests';
import MissedQuests, { type LogFiles } from '../components/MissedQuests';
import { factionNote, factionPairs } from '../factionPairs';
import { useStored, useSession, flag, K } from '../storage';
import { activeFilters, allMaps, countByMap, doneByFriends, friendsDoneText, mapChips, onMap, questMaps, validMap } from '../questFilters';
import { toast } from '../components/Toast';

const fmt = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n);

export default function Quests() {
  const { data, error, loading } = useData(loadTasks);
  // loyalty — путь торговца (ступени по уровням лояльности), list — один общий список
  const [view, setView] = useStored('questsView', 'loyalty');
  // open — только открытые сейчас (как у торговцев в игре), all — все квесты
  const [scope, setScope] = useStored('questsScope', 'open');
  // Поиск и фильтры живут в sessionStorage: переживают переход на другую вкладку, но не залипают навсегда
  const [q, setQ] = useSession(K.quests.q, '');
  const [trader, setTrader] = useStored('questsTrader', '');
  const [mapF, setMapF] = useSession(K.quests.map, '');
  const [kappa, setKappa] = useSession(K.quests.kappa, false, flag);
  const [hideDone, setHideDone] = useSession(K.quests.hideDone, false, flag);
  const [friendsF, setFriendsF] = useSession(K.quests.friendsDone, false, flag);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [meOpen, setMeOpen] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const mode = getGameMode();
  const progress = useProgress(mode);
  const { unsaved } = progress;
  const toggle = progress.toggle;
  // Снятие выполненного квеста — с тостом «Отменить»: откат возвращает и побочные отметки («взят» и т. п.)
  const toggleQuest = (t: Task) => {
    if (!progress.done[t.id]) { toggle(t.id); return; }
    const { undo } = progress.setMarksUndoable({ [t.id]: false });
    if (undo) toast(`Не выполнен: ${t.name}`, { undo });
  };
  const myDone = progress.done;
  const a = progress.auth;
  const team = useTeam(mode, progress.source === 'account', a.userId, a.name, a.avatar, myDone);
  // Чей прогресс смотрим: '' — свой, иначе id товарища (только просмотр)
  const [viewing, setViewing] = useState('');
  const viewed: Teammate | undefined = viewing ? team.team.find((t) => t.userId === viewing) : undefined;
  const readOnly = !!viewed && !viewed.me;
  const done: Record<string, boolean> = useMemo(() => {
    if (!readOnly) return myDone;
    const o: Record<string, boolean> = {};
    viewed!.done.forEach((id) => { o[id] = true; });
    return o;
  }, [readOnly, viewed, myDone]);
  const othersOf = readOnly ? viewed!.userId : a.userId;
  const others = useMemo(() => team.team.filter((t) => t.userId !== othersOf), [team.team, othersOf]);

  // Уровень ЧВК и лояльность: свои — из настроек (или по выполненным квестам), у товарища — только по его квестам

  const [faction, setFaction] = useStored('questsFaction', '');

  // Квесты только для другой фракции (BEAR/USEC) прячем, если фракция выбрана
  const tasks = useMemo(() => forFaction(data?.tasks || [], faction), [data, faction]);
  // Пары BEAR/USEC — по всем квестам, а не только по видимым: у спрятанной фракции тоже есть название
  const pairs = useMemo(() => factionPairs(data?.tasks || []), [data]);
  // Указанные уровень/ЛЛ сохраняются с прогрессом; у товарища видны его значения.
  // Доступность считается тем же правилом, что в «Обзоре» и «Картах» (questAvail.availabilityFor).
  const setByUser = storedLevel(done);
  const level = playerLevel(tasks, done);
  const llOf = (tr: string) => playerLL(tasks, done, tr);
  const keep = () => { /* ошибку показывает панель прогресса */ };
  // Уровень сохраняем не на каждый символ: по уходу с поля, Enter или паузе ~600 мс
  const levelInput = useLazyNumber(level, (s) => {
    if (s.trim() === '') return; // пустое поле — вернётся прежнее значение
    const n = Math.max(1, Math.min(79, Math.floor(Number(s)) || 1));
    if (n !== storedLevel(myDone)) progress.setMarks((cur) => levelChanges(cur, n)).catch(keep);
  }, 600, readOnly || !progress.canEdit);
  const setLL = (tr: string, n: number) => progress.setMarks((cur) => llChanges(cur, tr, n)).catch(keep);
  const avail = useMemo(() => availabilityFor(tasks, done), [tasks, done]);
  const onlyOpen = scope === 'open';

  // «Вместе с…»: квесты, взятые и у меня, и у выбранных тиммейтов (выбор хранится на устройстве).
  // Пока смотрим чужой прогресс — фильтр не применяется.
  const [togetherRaw, setTogetherRaw] = useStored('questsTogether', '');
  const mates = useMemo(() => team.team.filter((t) => !t.me), [team.team]);
  const mateIds = mates.map((m) => m.userId);
  const pickedMates = useMemo(() => {
    if (readOnly) return [];
    const ids = parsePicked(togetherRaw, mates.map((m) => m.userId));
    return mates.filter((m) => ids.includes(m.userId));
  }, [readOnly, togetherRaw, mates]);
  const togetherOn = pickedMates.length > 0;
  // «Идём вместе со всеми»: одним нажатием выбрать всех тиммейтов (ещё раз — снять выбор)
  const pickAllMates = () => {
    const cur = parsePicked(togetherRaw, mateIds);
    setTogetherRaw(cur.length === mateIds.length ? '' : mateIds.filter((id) => !cur.includes(id)).reduce((raw, id) => togglePicked(raw, id, mateIds), togetherRaw));
  };
  const myMarks = useMemo(() => new Set(Object.keys(myDone)), [myDone]);
  const taskIds = useMemo(() => tasks.map((t) => t.id), [tasks]);
  const together = useMemo(() => takenByAll(taskIds, myMarks, pickedMates.map((m) => m.done)), [taskIds, myMarks, pickedMates]);
  const togetherCount = (m: Teammate) => takenByAll(taskIds, myMarks, [m.done]).size;
  const pickedNames = pickedMates.map((m) => m.name).join(', ');
  // «Выполнили друзья»: не выполнено у того, чей прогресс на экране, но выполнено у кого-то ещё из команды.
  // Без команды (не вошли, никого нет) фильтра нет вовсе, даже если флаг остался в sessionStorage.
  const hasFriends = others.length > 0;
  const friendsOn = friendsF && hasFriends;
  const byFriends = useMemo(() => doneByFriends(taskIds, done, others), [taskIds, done, others]);
  // Торговцы в игровом порядке, только те, у кого есть квесты
  const traderInfo = useMemo(() => (data?.traders || []).filter((t) => tasks.some((x) => x.trader === t.name)), [data, tasks]);
  const traders = traderInfo.map((t) => t.name);
  // Все локации квестов (основная карта и карты из целей); сохранённая карта, которой больше нет, — это «Все»
  const maps = useMemo(() => allMaps(tasks), [tasks]);
  const activeMap = validMap(mapF, maps);

  const activeTrader = traders.includes(trader) ? trader : '';
  // Путь торговца. В «открытых» у всех торговцев сразу ступеней по одному-два квеста — там общий список
  const path = view !== 'list' && (!onlyOpen || !!activeTrader);
  // Числа в списках выбора — по тем квестам, что на экране: открытые или все
  const pool = useMemo(() => (onlyOpen ? tasks.filter((t) => avail[t.id]?.state === 'open') : tasks), [onlyOpen, tasks, avail]);
  const openTotal = useMemo(() => tasks.filter((t) => avail[t.id]?.state === 'open').length, [tasks, avail]);
  // Счётчики согласованы: у торговцев — с учётом выбранной карты, у карт — с учётом выбранного торговца
  const count = (tr: string) => pool.filter((t) => (!tr || t.trader === tr) && onMap(t, activeMap)).length;
  const mapRow = useMemo(() => {
    const mine = pool.filter((t) => !activeTrader || t.trader === activeTrader);
    return { all: mine.length, chips: mapChips(countByMap(mine), maps, activeMap) };
  }, [pool, activeTrader, maps, activeMap]);

  const active = activeFilters({ q, map: activeMap, kappa, hideDone, trader: activeTrader, together: togetherOn, onlyOpen, friendsDone: friendsOn });
  const panelActive = active.filter((f) => f.panel);
  const anyFilter = active.length > 0;
  const clearFilter = (id: string) => {
    if (id === 'trader') setTrader('');
    if (id === 'map') setMapF('');
    if (id === 'kappa') setKappa(false);
    if (id === 'hideDone') setHideDone(false);
    if (id === 'friendsDone') setFriendsF(false);
    if (id === 'together') setTogetherRaw('');
  };
  const resetFilters = () => { setTrader(''); setMapF(''); setKappa(false); setHideDone(false); setFriendsF(false); setQ(''); setTogetherRaw(''); };

  // Только что отмеченный квест не исчезает из-под пальца: держим его в списке (приглушённым),
  // пока не сменились фильтры или вы не ушли со страницы
  const filterKey = [scope, view, activeTrader, activeMap, kappa, hideDone, friendsOn, q, togetherRaw, viewing, faction].join('|');
  const [heldState, setHeld] = useState(NO_HELD);
  // То же для найденных поиском вне фильтров: после отметки карточка остаётся в своём блоке
  const [asideState, setAside] = useState(NO_HELD);
  // Фильтры сменились — сбрасываем сразу (сброс состояния во время отрисовки, как советует React)
  const synced = syncHeld(heldState, filterKey);
  if (synced !== heldState) setHeld(synced);
  const held = synced.ids;
  const asideSynced = syncHeld(asideState, filterKey);
  if (asideSynced !== asideState) setAside(asideSynced);
  const aside = asideSynced.ids;
  // Сколько карточек показано; сменились фильтры — снова первая порция
  const [more, setMore] = useState({ key: '', list: 0, aside: 0 });
  const pages = more.key === filterKey ? more : { key: filterKey, list: 0, aside: 0 };
  const hold = (id: string) => (outside.some((t) => t.id === id) ? setAside : setHeld)((h) => holdId(h, filterKey, id, !!avail[id]?.active));
  const activeNow = (id: string) => (held.has(id) ? !!held.get(id) : !!avail[id]?.active);

  // Всё, кроме «Выполнили друзья», — от этого списка считается число на его чипе
  const nq = questNorm(q.trim());
  const baseList = useMemo(() => {
    return tasks
      .filter((t) => (!activeTrader || t.trader === activeTrader) && onMap(t, activeMap) && (!kappa || t.kappaRequired) && (!hideDone || !done[t.id] || held.has(t.id)))
      .filter((t) => !onlyOpen || avail[t.id]?.state === 'open' || held.has(t.id))
      .filter((t) => !togetherOn || together.has(t.id) || held.has(t.id))
      .filter((t) => matchQuest(t, nq) && !aside.has(t.id));
  }, [tasks, nq, aside, activeTrader, activeMap, kappa, hideDone, done, onlyOpen, avail, togetherOn, together, held]);
  const friendsCount = useMemo(() => baseList.filter((t) => byFriends.has(t.id)).length, [baseList, byFriends]);
  const traderOrder = useMemo(() => new Map(traderInfo.map((t, i) => [t.name, i])), [traderInfo]);
  const list = useMemo(() => baseList
    .filter((t) => !friendsOn || byFriends.has(t.id) || held.has(t.id))
    .sort((a, b) => (onlyOpen ? Number(activeNow(b.id)) - Number(activeNow(a.id)) : 0)
      || (path ? (traderOrder.get(a.trader) ?? 99) - (traderOrder.get(b.trader) ?? 99) : 0) || a.loyalty - b.loyalty || a.minPlayerLevel - b.minPlayerLevel || a.name.localeCompare(b.name, 'ru')),
  // activeNow читает held и avail — они в зависимостях
  [baseList, friendsOn, byFriends, held, onlyOpen, avail, path, traderOrder]);

  // Поиск идёт по всем квестам: что не прошло фильтры (выполнен, закрыт, другой торговец или фракция) — отдельным блоком ниже
  const outside = useMemo(() => outsideFilters(data?.tasks || [], list, nq), [data, list, nq]);
  const nothing = list.length === 0 && outside.length === 0;

  // Рисуем порциями: одна буква в поиске находит почти все квесты
  const shown = path && activeTrader ? list : portion(list, PAGE * (1 + pages.list), nq, open);
  const shownAside = portion(outside, Math.max(10, PAGE - list.length) + PAGE * pages.aside, nq, open);
  // Ступени пути: «взяты сейчас» (только в открытых), дальше торговец и его уровни лояльности
  // У одного торговца порция не режет путь: видны все его ступени
  const steps = path ? runs(shown, (t) => (onlyOpen && activeNow(t.id) ? TAKEN : `${t.trader}|${t.loyalty}`)) : [];
  const tally = useMemo(() => {
    const m = new Map<string, { done: number; total: number }>();
    for (const t of tasks) for (const k of [t.trader, `${t.trader}|${t.loyalty}`]) {
      const c = m.get(k) || { done: 0, total: 0 };
      c.total++; if (done[t.id]) c.done++;
      m.set(k, c);
    }
    return m;
  }, [tasks, done]);

  const meRef = useRef<HTMLDivElement>(null); // уровень, лояльность, фракция — сюда ведёт плашка «Список неточный»
  const editLevel = () => { setMeOpen(true); setTimeout(() => meRef.current?.querySelector('input')?.focus(), 60); };
  const doneCount = tasks.filter((t) => done[t.id]).length;
  const modeLabel = MODE_NAME[mode];

  const objDone = (t: (typeof tasks)[number]) => t.objectives.filter((o) => done['o:' + o.id]).length;

  /** inStep — карточка стоит на ступени пути: торговец и лояльность уже в заголовке */
  const card = (t: (typeof tasks)[number], inStep = false) => {
    const takers = others.filter((o) => isTaken(o.done, t.id));
    const finishers = others.filter((o) => o.done.has(t.id));
    const ak = 'a:' + t.id;
    // «Взят в игре» — только у открытого или уже взятого: «a:» открывает квест в обход замков.
    // Только что переключённый не прячем — снятую по ошибке галочку можно вернуть.
    const canTake = !readOnly && !done[t.id] && (avail[t.id]?.state === 'open' || !!done[ak] || held.has(t.id) || aside.has(t.id));
    // Оставлен в списке после отметки, хотя под фильтр уже не подходит — приглушаем
    const dim = held.has(t.id) && ((hideDone && !!done[t.id]) || (onlyOpen && avail[t.id]?.state !== 'open') || (togetherOn && !together.has(t.id)) || (friendsOn && !byFriends.has(t.id)));
    const st = avail[t.id];
    const note = nq && !done[t.id] ? statusNote(t, st, faction) : ''; // у выполненного — штамп «выполнен»
    // Справка по цепочке у открытых и выполненных — одной строкой; у закрытых всё это — в «Что мешает»
    const info = [
      t.experience ? `${num(t.experience)} опыта` : '',
      t.requires.length ? `сначала: ${t.requires.join(', ')}` : '',
      t.loyalty > 1 ? `нужна лояльность ${t.loyalty} у торговца ${t.trader}` : '',
      t.traderReqs.length ? `ещё: ${t.traderReqs.join(', ')}` : '',
    ].filter(Boolean);
    const wiki = wikiUrl(t.name, t.wikiLink);
    return (
    <div key={t.id} className={`card quest ${done[t.id] ? 'done' : ''} ${dim ? 'q-held' : ''}`}>
      <div className="row-main" onClick={() => setOpen(open === t.id ? null : t.id)}>
        {/* Зона касания галочки 44×44: label вокруг, клик по нему не раскрывает карточку */}
        <label className="q-check" onClick={(e) => e.stopPropagation()} title={readOnly ? 'Только просмотр' : 'Отметить выполненным'}>
          <input type="checkbox" className="pg-check" checked={!!done[t.id]} onChange={() => { if (!readOnly) { hold(t.id); toggleQuest(t); } }} aria-label={`Выполнен: ${t.name}`} disabled={!progress.canEdit || readOnly} />
        </label>
        <div className="grow">
          <div className="title">
            {t.name} {t.kappaRequired && <span className="badge">Каппа</span>}
            {!inStep && t.loyalty > 1 && <span className="badge ll">лояльность {t.loyalty}</span>}
            {pairs[t.id] && <span className="badge" title={factionNote(pairs[t.id])}>{pairs[t.id].faction}</span>}
            {t.id in unsaved && <span className="badge bad">не сохранено</span>}
            {done[t.id] && <span className="badge ok" aria-hidden="true"><CheckIcon /> выполнен</span>}
            {avail[t.id]?.active && <span className="badge open">взят</span>}
            {(!onlyOpen || nq) && avail[t.id]?.state === 'open' && !avail[t.id]?.active && <span className="badge open">открыт</span>}
            {note && <span className="badge lock" title={st?.why.join('; ')}><LockIcon /> {note}</span>}
            {!onlyOpen && !nq && avail[t.id]?.state === 'locked' && <span className="badge lock" title={avail[t.id].why.join('; ')}><LockIcon /> закрыт</span>}
            {/* Кто из команды уже выполнил — плашкой в шапке, цветом «выполнено»; полный список имён — в раскрытой карточке */}
            {finishers.length > 0 && (
              <span className="fd-pill" title={`Уже выполнил(и): ${finishers.map((o) => o.name).join(', ')}`}>
                <span className="fd-faces" aria-hidden="true">{finishers.slice(0, 3).map((o) => <Avatar key={o.userId} p={o} small />)}</span>
                <span className="fd-text"><CheckIcon /> {friendsDoneText(finishers.map((o) => o.name))}</span>
              </span>
            )}
          </div>
          {takers.length > 0 && (
            <div className="also">
              {takers.map((o) => <Avatar key={o.userId} p={o} small />)}
              <span className="muted small">Взял(и): {takers.map((o) => o.name).join(', ')}</span>
            </div>
          )}
          <div className="muted small ux-quests-facts">
            {!inStep && <span>{t.trader}</span>}
            <span>{t.map || questMaps(t).join(', ') || 'любая карта'}</span>
            <span>с {t.minPlayerLevel} уровня</span>
            {!done[t.id] && objDone(t) > 0 && t.objectives.length > 1 && <span className="obj-count">целей {objDone(t)} из {t.objectives.length}</span>}
          </div>
        </div>
      </div>
      {open === t.id && (
        <div className="details">
          {(t.map || wiki) && (
            <div className="q-acts">
              {t.map && <MapLink name={t.map} task={t.id} />}
              {wiki && <a className="btn ghost small q-act" href={wiki} target="_blank" rel="noreferrer">Wiki ↗</a>}
            </div>
          )}
          {pairs[t.id] && <div className="small ux-quests-fac">{factionNote(pairs[t.id])}</div>}
          {finishers.length > 1 && (
            <div className="also fd-all">
              {finishers.map((o) => <Avatar key={o.userId} p={o} small />)}
              <span className="small">Уже выполнили: {finishers.map((o) => o.name).join(', ')}</span>
            </div>
          )}
          {st?.state === 'locked' && (
            <div className="q-why" role="note">
              <b><LockIcon /> Что мешает{st.estimated ? ' (оценка)' : ''}</b>
              <ul>
                {st.why.map((w) => <li key={w}>{w}</li>)}
                {t.traderReqs.length > 0 && <li>ещё нужно: {t.traderReqs.join(', ')}</li>}
              </ul>
            </div>
          )}
          {canTake && (
            <label className="q-taken">
              <input type="checkbox" checked={!!done[ak]} disabled={!progress.canEdit} onChange={() => { hold(t.id); toggle(ak); }} />
              <span>Квест взят в игре <span className="muted small">(друзья увидят)</span>{ak in unsaved && <span className="badge bad">не сохранено</span>}</span>
            </label>
          )}
          <ul className="objs">
            {t.objectives.map((o) => {
              const k = 'o:' + o.id;
              const on = !!done[t.id] || !!done[k];
              return (
                <li key={o.id} className={on ? 'on' : ''}>
                  <label>
                    <input type="checkbox" checked={on} disabled={!progress.canEdit || readOnly || !!done[t.id]} onChange={() => toggle(k)} />
                    <span>{o.description}{o.optional ? ' (необязательно)' : ''}{o.give?.fir ? <span className="badge fir" title="Купленный предмет не засчитают">найдено в рейде</span> : null}</span>
                  </label>
                  {k in unsaved && <span className="badge bad">не сохранено</span>}
                </li>
              );
            })}
          </ul>
          {!done[t.id] && !readOnly && t.objectives.length > 1 && <div className="muted small">Отмечайте цели по мере выполнения — квест целиком отмечается галочкой в заголовке.</div>}
          {st?.state === 'locked'
            ? (t.experience ? <div className="muted small q-info">{num(t.experience)} опыта</div> : null)
            : info.length > 0 && <div className="muted small q-info ux-quests-facts">{info.map((x) => <span key={x}>{x}</span>)}</div>}
          {st?.estimated && st.state === 'open' && <div className="small lock-why">Открытие по пачкам квестов (с патча 1.1.0) — сайт оценивает его по выполненным квестам торговца.</div>}
        </div>
      )}
    </div>
    );
  };

  // Заголовок ступени: номер уровня лояльности, дошёл ли до него игрок и сколько квестов сделано
  const stepHead = (key: string, n: number) => {
    if (key === TAKEN) return <div className="ux-quests-head"><span className="ux-quests-node" aria-hidden="true"><CheckIcon /></span><h3>Взяты сейчас</h3><span className="ux-quests-num">{n}</span></div>;
    const at = key.lastIndexOf('|');
    const tr = key.slice(0, at), ll = Number(key.slice(at + 1));
    const have = llOf(tr);
    const lvl = traderInfo.find((t) => t.name === tr)?.levels.find((l) => l.level === ll);
    const c = tally.get(key);
    return (
      <div className="ux-quests-head">
        <span className="ux-quests-node" aria-hidden="true">{ll}</span>
        <h3><span className="k-sr">{tr}, </span>Лояльность {ll}</h3>
        {ll === have ? <span className="ux-quests-here">{readOnly ? 'игрок здесь' : 'вы здесь'}</span>
          : ll < have ? <Status kind="open">открыта</Status>
          : <Status kind="locked">{lvl ? `нужен ${lvl.playerLevel} уровень${lvl.reputation ? ` и репутация ${fmt(lvl.reputation)}` : ''}` : 'закрыта'}</Status>}
        {c && <span className="ux-quests-num">{c.done} из {c.total}</span>}
      </div>
    );
  };
  const stepClass = (key: string) => {
    if (key === TAKEN) return 'now';
    const at = key.lastIndexOf('|');
    const have = llOf(key.slice(0, at)), ll = Number(key.slice(at + 1));
    return ll === have ? 'now' : ll < have ? 'past' : 'next';
  };

  return (
    <section className="qs ux-quests">
      <PageHeader route="quests" sub="Что выполнено и что брать дальше." meta={[tasks.length > 0 && (
        <>{readOnly ? `${viewed!.name}, ` : ''}{modeLabel}: выполнено <b>{doneCount}</b> из {tasks.length}
          <span className="ux-quests-bar" aria-hidden="true"><i style={{ transform: `scaleX(${doneCount / tasks.length})` }} /></span></>
      )]} />
      <ProgressPanel progress={progress} />
      {team.error && <div className="alert">Не удалось загрузить прогресс команды: {team.error} <button className="btn small" onClick={team.reload}>Повторить</button></div>}
      {readOnly && (
        <div className="alert info">Вы смотрите прогресс игрока <b>{viewed!.name}</b>, менять отметки нельзя.{' '}
          <button className="btn small" onClick={() => setViewing('')}>Вернуться к своему</button></div>
      )}

      <div className="ux-quests-bar1">
        <Search value={q} onChange={setQ} placeholder="Квест или предмет…" />
        <Seg label="Какие квесты показать" value={onlyOpen ? 'open' : 'all'} onChange={(v) => setScope(v)}
          items={[['open', <>Открытые <b>{openTotal}</b></>], ['all', <>Все <b>{tasks.length}</b></>]]} />
      </div>
      <div className="ux-quests-bar2">
        <select value={activeTrader} onChange={(e) => setTrader(e.target.value)} aria-label="Торговец">
          <option value="">Все торговцы ({count('')})</option>
          {traders.map((t) => <option key={t} value={t}>{t} ({count(t)})</option>)}
        </select>
        {/* Квест считается на каждой карте, где у него есть цели */}
        <select value={activeMap} onChange={(e) => setMapF(e.target.value)} aria-label="Карта">
          <option value="">Все карты ({mapRow.all})</option>
          {mapRow.chips.map((c) => <option key={c.value} value={c.value}>{c.label} ({c.count})</option>)}
        </select>
        <button className="btn ghost ux-quests-btn" aria-expanded={meOpen} aria-controls="q-me" onClick={() => setMeOpen(!meOpen)}>
          <span>уровень <b>{level}</b></span><span>{faction || 'обе фракции'}</span><Chev />
        </button>
        <button className="btn ghost ux-quests-btn" aria-expanded={filtersOpen} aria-controls="q-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
          <span>{team.team.length > 1 ? 'Фильтры и друзья' : 'Фильтры'}{panelActive.length > 0 && <b className="ux-quests-cnt" aria-label={`включено: ${panelActive.length}`}>{panelActive.length}</b>}</span><Chev />
        </button>
      </div>

      {/* Панели в разметке всегда: aria-controls должен указывать на существующий id */}
      <div className="ux-quests-panel" id="q-me" ref={meRef} hidden={!meOpen}>
        <div className="me-stats">
          <label>Уровень ЧВК
            <input type="number" min={1} max={79} disabled={readOnly || !progress.canEdit} {...levelInput} />
          </label>
          <span className="ll-pick pg-faction">Фракция
            {[['', 'обе'], ['BEAR', 'BEAR'], ['USEC', 'USEC']].map(([v, l]) => <button key={v} className={faction === v ? 'on wide' : 'wide'} aria-pressed={faction === v} onClick={() => setFaction(v)}>{l}</button>)}
          </span>
          {activeTrader && (
            <span className="ll-pick pg-ll">Лояльность у торговца {activeTrader}
              {[1, 2, 3, 4].map((n) => <button key={n} disabled={readOnly || !progress.canEdit} className={llOf(activeTrader) === n ? 'on' : ''} aria-pressed={llOf(activeTrader) === n} aria-label={`Лояльность ${n} у торговца ${activeTrader}`} onClick={() => setLL(activeTrader, n)}>{n}</button>)}
            </span>
          )}
        </div>
        {!activeTrader && <div className="muted small">Чтобы поправить лояльность, выберите торговца в списке выше.</div>}
        {!readOnly && !setByUser && <div className="muted small">Уровень подобран по вашим квестам. Поправьте, если в игре он выше.</div>}
      </div>

      <div className="ux-quests-panel" id="q-filters" hidden={!filtersOpen}>
        <div className="chips pg-wrap">
          <button className={kappa ? 'chip on' : 'chip'} aria-pressed={kappa} onClick={() => setKappa(!kappa)} title="«Каппа» — самый большой защищённый контейнер, его дают за квест «Коллекционер». Цель на поздний вайп.">Нужны для Каппы</button>
          {!onlyOpen && <button className={hideDone ? 'chip on' : 'chip'} aria-pressed={hideDone} onClick={() => setHideDone(!hideDone)}>Скрыть выполненные</button>}
          {hasFriends && (
            <button className={friendsOn ? 'chip fd-chip on' : 'chip fd-chip'} aria-pressed={friendsOn} onClick={() => setFriendsF(!friendsF)}
              title={readOnly ? `Не выполнены у игрока ${viewed!.name}, но выполнены у кого-то из команды` : 'Не выполнены у вас, но выполнены у кого-то из команды — можно спросить, как делал'}>
              Выполнили друзья <b>{friendsCount}</b>
            </button>
          )}
        </div>
        <Seg label="Вид списка" value={view === 'list' ? 'list' : 'loyalty'} onChange={(v) => setView(v)} items={[['loyalty', 'По торговцам'], ['list', 'Одним списком']]} />
        {!readOnly && mates.length > 0 && (
          <div className="chips pg-wrap pg-together" role="group" aria-label="Квесты, взятые вместе с тиммейтами">
            <span className="small muted">Взяты вместе с</span>
            {mates.map((m) => {
              const on = pickedMates.includes(m);
              return (
                <button key={m.userId} className={on ? 'chip on' : 'chip'} aria-pressed={on} onClick={() => setTogetherRaw(togglePicked(togetherRaw, m.userId, mateIds))}
                  title={`Квесты, которые сейчас взяты и у вас, и у игрока ${m.name}`}>
                  <Avatar p={m} small /> {m.name} <b>{togetherCount(m)}</b>
                </button>
              );
            })}
          </div>
        )}
        {team.team.length > 1 && (
          <TeamBar team={team.team} tasks={tasks.map((t) => t.id)} viewing={viewed?.userId || a.userId || ''} onPick={(id) => setViewing(id === a.userId ? '' : id)} onRefresh={team.reload} loading={team.loading}
            allTogether={!readOnly && mates.length > 1 ? { on: pickedMates.length === mates.length, toggle: pickAllMates } : undefined} />
        )}
        {progress.source === 'account' && !team.loading && !team.error && !team.missingTable && team.team.length <= 1 && (
          <div className="small muted">Друзья появятся здесь, когда войдут через Discord: будет видно, кто что уже сделал.</div>
        )}
      </div>

      {!readOnly && data && <LogImport progress={progress} tasks={data.tasks} mode={mode} />}
      {!readOnly && data && <LogQuests tasks={data.tasks} mode={mode} />}

      {/* При пустом списке сброс — только в q-empty, чтобы не было двух одинаковых кнопок */}
      {panelActive.length > 0 && !(data && nothing) && (
        <div className="chips pg-wrap q-active" role="group" aria-label="Включённые фильтры">
          {panelActive.map((f) => (
            <button key={f.id} className="chip on" onClick={() => clearFilter(f.id)} aria-label={`Снять фильтр: ${f.label}`}>{f.label} <CrossIcon /></button>
          ))}
          <button className="chip" onClick={resetFilters}>Сбросить фильтры</button>
        </div>
      )}
      {togetherOn && together.size > 0 && <div className="small muted pg-note" title="«Взят» сайт узнаёт из импорта логов игры или из отметки «Квест взят в игре» в карточке">Взяты и у вас, и у {pickedNames}: можно делать в одном рейде.</div>}
      {onlyOpen && !readOnly && data && progress.canEdit && a.status !== 'loading' && listInexact(data.tasks, done) && (
        <div className="alert warn ux-quests-inexact" role="note"><span>Список неточный: укажите уровень или подключите логи.</span>
          <button className="btn small" onClick={editLevel}>Указать уровень</button>
          <button className="btn ghost small" onClick={() => { const el = document.querySelector('.log-import'); if (el instanceof HTMLDetailsElement) el.open = true; el?.scrollIntoView({ block: 'center' }); }}>К импорту логов</button>
        </div>
      )}
      <State loading={loading} error={error} />
      {data && nothing && (
        <div className="q-empty">
          {nq ? <RefEmpty text={`По запросу «${q.trim()}» квестов нет`} hint="Искали по всем квестам: названия и цели." />
            : togetherOn && together.size === 0
            ? <RefEmpty text={`Общих взятых квестов с ${pickedNames} нет`} hint="«Взят» сайт узнаёт из импорта логов игры или из отметки «Квест взят в игре» в карточке квеста." />
            : anyFilter ? <RefEmpty text="Под выбранные фильтры квестов нет" hint={`Включено: ${active.map((f) => f.id === 'trader' ? `торговец ${f.label}` : f.label).join(', ')}.`} />
            : onlyOpen ? <RefEmpty text="Открытых квестов нет" hint="Проверьте уровень ЧВК и лояльность — или откройте все квесты." />
            : <RefEmpty text="Ничего не найдено" />}
          {(onlyOpen || anyFilter) && (
            <div className="q-empty-acts">
              {onlyOpen && !nq && <button className="btn small" onClick={() => setScope('all')}>Показать все квесты</button>}
              {anyFilter && <button className="btn ghost small" onClick={resetFilters}>Сбросить фильтры</button>}
            </div>
          )}
        </div>
      )}
      {path && !onlyOpen && activeTrader && steps.length > 1 && (
        <div className="ux-quests-route" role="group" aria-label={`Путь торговца ${activeTrader}: перейти к уровню лояльности`}>
          {steps.map((s) => {
            const c = tally.get(s.key);
            const ll = s.items[0].loyalty;
            return (
              <button type="button" key={s.key} className={stepClass(s.key)} aria-label={`Лояльность ${ll}, выполнено ${c?.done} из ${c?.total}`} onClick={() => document.getElementById(`q-ll${ll}`)?.scrollIntoView({ block: 'start' })}>
                <span className="ux-quests-node" aria-hidden="true">{ll}</span>
                <span aria-hidden="true">{c?.done} из {c?.total}</span>
              </button>
            );
          })}
        </div>
      )}
      {path ? (
        steps.map((s, i) => {
          const tr = s.key === TAKEN ? '' : s.items[0].trader;
          const newTrader = !activeTrader && !!tr && (i === 0 || steps[i - 1].items[0].trader !== tr);
          return (
            <div key={s.key}>
              {newTrader && <h2 className="ux-quests-trader">{tr}<span className="ux-quests-num">{tally.get(tr)?.done} из {tally.get(tr)?.total}</span></h2>}
              <div className={`ux-quests-step ${stepClass(s.key)}`} id={activeTrader && tr ? `q-ll${s.items[0].loyalty}` : undefined}>
                {stepHead(s.key, s.items.length)}
                <div className="list">{s.items.map((t) => card(t, s.key !== TAKEN))}</div>
              </div>
            </div>
          );
        })
      ) : (
        <div className="list">{shown.map((t) => card(t))}</div>
      )}
      {shown.length < list.length && (
        <button className="btn ghost ux-quests-more" onClick={() => setMore({ ...pages, list: pages.list + 1 })}>Показать ещё {Math.min(PAGE, list.length - shown.length)} <span className="muted">из {list.length - shown.length}</span></button>
      )}
      {outside.length > 0 && (
        <div className="ux-quests-aside">
          <div className="ux-quests-head">
            <h3>{list.length > 0 ? 'Ещё нашлось среди всех квестов' : active.some((f) => f.id !== 'q') || !onlyOpen ? 'Под фильтры не подходит, но есть среди всех квестов' : 'Среди открытых нет, но есть среди всех квестов'}</h3>
            <span className="ux-quests-num">{outside.length}</span>
          </div>
          <div className="list">{shownAside.map((t) => card(t))}</div>
          {shownAside.length < outside.length && (
            <button className="btn ghost ux-quests-more" onClick={() => setMore({ ...pages, aside: pages.aside + 1 })}>Показать ещё {Math.min(PAGE, outside.length - shownAside.length)} <span className="muted">из {outside.length - shownAside.length}</span></button>
          )}
        </div>
      )}

      {data && (
        <div className="ux-quests-foot">
          <GunsmithBlock open={tasks.filter((t) => avail[t.id]?.state === 'open')} />
          <details className="ux-quests-fold">
            <summary><b>Как пользоваться</b></summary>
            <ol className="ux-quests-fold-body">
              <li><b>Отметьте выполненные квесты</b> галочкой слева. Нажмите на квест — откроются цели, их можно отмечать по одной.</li>
              <li><b>«Открытые»</b> — квесты, которые торговцы дают прямо сейчас, как вкладка «Задания» в игре. Укажите уровень ЧВК, и список станет точнее. <b>«Все»</b> — полный список: по торговцам и уровням их лояльности к вам.</li>
              <li><b>На ПК быстрее импорт из логов</b>: сайт сам отметит выполненные квесты по файлам игры.</li>
              <li><b>Играете с друзьями?</b> Все входят через Discord{a.status === 'signedOut' ? <> (<button className="linkbtn" onClick={() => { signIn().catch((e) => console.warn('signIn:', e)); }}>войти</button>)</> : ''}. Тогда у квеста видно, кто его уже сделал, а в «Фильтрах» появится команда: нажмите на друга, чтобы посмотреть его прогресс. «Взяты вместе с» оставит квесты, взятые и у вас, и у друга. Взятый квест отметьте в его карточке: «Квест взят в игре».</li>
              <li>Новичку: начните с первых квестов Прапора и Терапевта — они простые и открывают следующие. Фильтр «Нужны для Каппы» пока можно не трогать.</li>
            </ol>
          </details>
        </div>
      )}
    </section>
  );
}

function Chev() {
  return <svg className="ux-quests-chev" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M3 6L8 11L13 6" /></svg>;
}

function CrossIcon() {
  return <svg className="q-lock" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 3L13 13M13 3L3 13" /></svg>;
}

const TAKEN = 'взяты';

type Progress = ReturnType<typeof useProgress>;

/** Импорт выполненных квестов из папки Logs игры. В Chrome/Edge на ПК — слежение за папкой (logwatch.ts),
 *  иначе — разовый выбор папки через <input webkitdirectory>. */
function LogImport({ progress, tasks, mode }: { progress: Progress; tasks: Task[]; mode: GameMode }) {
  const w = useLogWatch();
  const watch = w.status !== 'unsupported' && watchSupported();
  const [localRes, setLocalRes] = useState<LogResult[] | null>(null);
  const [localBusy, setLocalBusy] = useState(false);
  const [picked, setPicked] = useState<LogFiles | null>(null); // выбранная папка — для поиска квестов без сообщений
  const res = watch ? w.review : localRes;
  const busy = watch ? w.busy || localBusy : localBusy;
  const setBusy = setLocalBusy;
  const [msg, setMsg] = useState<string | null>(null);
  const names = useMemo(() => Object.fromEntries(tasks.map((t) => [t.id, t.name])), [tasks]);
  const date = (s: number) => new Date(s * 1000).toLocaleDateString('ru-RU');
  // Свёрнут в строку; раскрываем сами, только когда нужен ответ: пришёл разбор логов, ошибка или папка пуста
  const box = useRef<HTMLDetailsElement>(null);
  const needsLook = !!res?.length || !!msg || (watch && (!!w.error || w.empty));
  useEffect(() => { if (needsLook && box.current) box.current.open = true; }, [needsLook]);

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setBusy(true); setMsg(null); setLocalRes(null);
    setPicked(files.map((file) => ({ file, path: file.webkitRelativePath || file.name })));
    try {
      const r = await parseLogs(files);
      if (!r.length) setMsg('В выбранной папке не нашлось сообщений о квестах. Выберите саму папку Logs в папке Escape from Tarkov (пути — в «Где папка Logs» ниже кнопки).');
      setLocalRes(r);
    } catch (err: any) { setMsg('Не удалось прочитать логи: ' + (err?.message || err)); } finally { setBusy(false); }
  };
  const choose = () => { setMsg(null); pickFolder(); };
  // who не задан («Отмена») — окно закрывается за того, чьим оно было показано
  const closeRes = (r: LogResult, who?: string) => (watch ? closeReview(r, who) : setLocalRes(null));

  // Применяем всё, что есть в логах, к текущему режиму: выполненные (+ предыдущие по цепочкам),
  // взятые сейчас («a:»), проваленные («f:»), а историю рейдов — на это устройство
  const apply = async (r: LogResult, fresh: number) => {
    const who = ownerOf(progress.auth); // пока сохраняем, вход может смениться
    if (!who || !canAutoApply(progress)) return;
    setBusy(true); setMsg(null);
    try {
      // История рейдов — только на это устройство, от связи не зависит
      const raids = r.raids.length ? saveRaids(r.mode, r.raids) : 0;
      // В аккаунте — пакетная запись; «Готово» пишем только после ответа сервера
      const notAccepted = await progress.setMarks(importChanges(r, tasks).all);
      // Квесты, которых ещё нет в справочнике, отметятся, когда он обновится
      keepUnknown(r.mode, r, (id) => !!names[id], who);
      try { localStorage.setItem('logImported', '1'); } catch { /* ignore */ }
      setMsg(`${notAccepted ? 'Сохранено не всё' : 'Готово'} (${MODE_NAME[r.mode]}): выполнено ${fresh}, взято ${r.started.filter((id) => names[id]).length}, провалено ${r.failed.filter((id) => names[id]).length}` +
        (raids ? `, рейдов в истории: ${raids} («Статистика рейдов» на Главной)` : '') + '.' +
        (notAccepted ? ` Сервер не принял отметок: ${notAccepted} — подробности в панели прогресса.` : '') +
        (watch ? ' Дальше новые квесты из логов отметятся сами, пока сайт открыт.' : ''));
      closeRes(r, who);
    } catch (err: any) {
      setMsg(saveFailText(who, failText(err)));
    } finally { setBusy(false); }
  };

  const help = (
    <details className="pg-logs-help">
      <summary>Где папка Logs и что импортируется</summary>
      <div className="small">
        <div>Нажмите кнопку и выберите папку <b>Logs</b> целиком:</div>
        <ul className="pg-paths">
          <li>лаунчер BSG: <code>…\Battlestate Games\Escape from Tarkov\Logs</code></li>
          <li>Steam: <code>…\steamapps\common\Escape from Tarkov\build\Logs</code></li>
        </ul>
        <div><b>Импортируется:</b> выполненные квесты (и предыдущие по цепочкам), взятые и проваленные, история рейдов. Сначала покажем список — сохранится только после «Применить».</div>
        {watch && <div><b>Слежение:</b> пока сайт открыт и вкладка видна, примерно раз в минуту смотрим, не появилось ли в логах нового, и сразу отмечаем — с кнопкой «Отменить». Браузер помнит папку; после его перезапуска нажмите «Продолжить следить».</div>}
        <div><b>Не импортируется:</b> уровень ЧВК, лояльность, убежище и главы сюжета — игра не пишет их в логи. Уровень задайте здесь же, в строке «уровень», убежище — на вкладке <a className="link" href="#/hideout">«Убежище»</a>, главы — в «Где я сейчас» на вкладке <a className="link" href="#/terminal">«Терминал»</a>.</div>
        <div className="muted">В логах только то, что было за их даты, — более ранние квесты отметьте вручную.</div>
      </div>
    </details>
  );

  const review = res?.map((r) => {
    const m = marksFromLogs(r, tasks);
    const fresh = [...m.fromLog, ...m.inferred].filter((id) => !(r.mode === mode && progress.done[id]));
    return (
      <div key={r.mode} className="alert info">
        <b>{MODE_NAME[r.mode]}</b>: логи с {date(r.from)} по {date(r.to)}, игровых сессий: {r.sessions}.
        Выполнено по логам: <b>{m.fromLog.length}</b>, взято сейчас: {r.started.filter((id) => names[id]).length}{r.failed.length > 0 && <>, провалено: {r.failed.filter((id) => names[id]).length}</>}, рейдов: {r.raids.length}
        {m.inferred.length > 0 && <>, предыдущих квестов по цепочкам: <b>{m.inferred.length}</b></>}.
        {m.unknown > 0 && <span className="muted"> Сообщений не из справочника (ежедневные задания, выдачи торговцев, ивенты): {m.unknown}. Если среди них есть квесты, они в блоке «Квесты из логов вне справочника».</span>}
        <details>
          <summary>Что будет отмечено ({fresh.length})</summary>
          <ul className="plain small">
            {m.fromLog.map((id) => <li key={id}>{names[id]}</li>)}
            {m.inferred.map((id) => <li key={id} className="muted">{names[id]} (нужен для следующих)</li>)}
          </ul>
          {r.started.length > 0 && <div className="small muted">Взяты, но не выполнены: {r.started.map((id) => names[id]).filter(Boolean).join(', ')}</div>}
        </details>
        <div className="muted small">Будет обновлено: выполненные квесты (с предыдущими по цепочкам), взятые и проваленные квесты, история рейдов. В логах есть только то, что было за эти даты — более ранние квесты отметьте вручную. Уровень ЧВК, лояльность и убежище игра в логи не пишет — их задайте сами.</div>
        <div>
          {r.mode !== mode ? (
            <span className="small"><b>Переключите режим на {MODE_NAME[r.mode]}</b> вверху страницы и {watch ? 'примените там — итог останется здесь.' : 'выберите папку ещё раз.'}</span>
          ) : (
            <button className="btn small" disabled={busy || !canAutoApply(progress)} onClick={() => apply(r, fresh.length)}>Применить к {MODE_NAME[r.mode]}</button>
          )}
          <button className="btn ghost small" disabled={busy} onClick={() => closeRes(r)}>Отмена</button>
        </div>
      </div>
    );
  });

  if (watch) {
    const time = w.checkedAt ? new Date(w.checkedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '';
    const folder = w.folder ? <> «{w.folder}»</> : null;
    const on = w.status === 'watching' || w.status === 'paused';
    const state: ReactNode = w.status === 'watching' ? <Status kind="done">следим</Status>
      : w.status === 'paused' ? <Status kind="unsure">пауза</Status>
      : w.status === 'prompt' ? <Status kind="unsure">нужно разрешение</Status>
      : w.status === 'lost' ? <Status kind="unsure">нет доступа к папке</Status>
      : w.status === 'init' ? <span className="muted">проверяю папку…</span>
      : <span className="ux-quests-go">подключить</span>;
    return (
      <details className="log-import ux-quests-fold" ref={box}>
        <summary><span>Логи игры</span>{state}</summary>
        <div className="lw ux-quests-fold-body">
        {w.status === 'init' && <div className="lw-row"><span className="lw-text muted">Логи: проверяю папку…</span></div>}
        {w.status === 'off' && (
          <div className="lw-row">
            <button className="btn lw-btn" onClick={choose}>Следить за папкой Logs</button>
            <span className="lw-text muted">Укажите папку игры один раз — дальше сайт сам отметит квесты по логам, пока открыт. Файлы никуда не отправляются.</span>
          </div>
        )}
        {on && (
          <div className="lw-row">
            <span className={`lw-dot${w.status === 'paused' ? ' paused' : ''}`} aria-hidden />
            <span className="lw-text">
              Логи: {w.status === 'paused' ? 'пауза' : busy ? 'читаю…' : 'слежу за папкой'}{folder}
              {time && <span className="muted"> · проверено {time}</span>}
            </span>
            <span className="lw-acts">
              {w.status === 'paused'
                ? <button className="btn ghost lw-btn" onClick={() => resumeWatch()}>Продолжить</button>
                : <button className="btn ghost lw-btn" onClick={pauseWatch}>Пауза</button>}
              <button className="btn ghost lw-btn" disabled={busy} onClick={choose}>Сменить папку</button>
              <button className="btn ghost lw-btn" onClick={() => disconnectWatch()}>Отключить</button>
            </span>
          </div>
        )}
        {w.status === 'prompt' && (
          <div className="lw-row">
            <span className="lw-dot paused" aria-hidden />
            <span className="lw-text">Логи: браузер просит снова разрешить чтение папки{folder}.</span>
            <span className="lw-acts">
              <button className="btn lw-btn" onClick={() => resumeWatch()}>Продолжить следить</button>
              <button className="btn ghost lw-btn" onClick={() => disconnectWatch()}>Отключить</button>
            </span>
          </div>
        )}
        {w.status === 'lost' && (
          <div className="lw-row">
            <span className="lw-dot off" aria-hidden />
            <span className="lw-text">Логи: нет доступа к папке{folder} — выберите её заново.</span>
            <span className="lw-acts">
              <button className="btn lw-btn" onClick={choose}>Выбрать папку</button>
              <button className="btn ghost lw-btn" onClick={() => disconnectWatch()}>Отключить</button>
            </span>
          </div>
        )}
        {w.error && <div className="alert">{w.error}</div>}
        {w.empty && <div className="alert info">В выбранной папке пока нет логов с квестами или рейдами. Если это не папка Logs игры — нажмите «Сменить папку» (пути — в «Где папка Logs»). Если папка верная — новое подхвачу, когда сыграете.</div>}
        {(w.status === 'off' || w.status === 'lost') && help}
        {msg && <div className="alert info">{msg}</div>}
        {review}
        {on && <MissedQuests progress={progress} tasks={tasks} mode={mode} files={folderFiles} />}
        </div>
      </details>
    );
  }

  return (
    <details className="log-import ux-quests-fold" ref={box}>
      <summary><span>Логи игры</span><span className="ux-quests-go">импорт с ПК</span></summary>
      <div className="lw ux-quests-fold-body">
      <label className="btn small ux-quests-file">
        {busy ? 'Читаю логи…' : 'Выбрать папку Logs'}
        <input type="file" multiple hidden disabled={busy} onChange={pick} {...({ webkitdirectory: '', directory: '' } as any)} />
      </label>
      <span className="muted small"> Отметит выполненные квесты по логам игры. Логи лежат на компьютере с игрой, файлы никуда не отправляются.</span>
      {w.status === 'unsupported' && <div className="muted lw-hint">Автослежение работает в Chrome и Edge на ПК.</div>}
      {help}
      {msg && <div className="alert info">{msg}</div>}
      {review}
      {picked && <MissedQuests progress={progress} tasks={tasks} mode={mode} files={async () => picked} />}
      </div>
    </details>
  );
}

/** Неполадки входа и сохранения, перенос старых отметок. Всё в порядке — ничего не рисует. */
function ProgressPanel({ progress }: { progress: Progress }) {
  const { auth, source } = progress;
  const [legacy, setLegacy] = useState(() => readLegacy());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const syncedKey = auth.userId ? `synced:${auth.userId}` : '';
  const [synced, setSynced] = useState(() => { try { return !!syncedKey && !!localStorage.getItem(syncedKey); } catch { return false; } });
  useEffect(() => { try { setSynced(!!syncedKey && !!localStorage.getItem(syncedKey)); } catch { /* ignore */ } }, [syncedKey]);

  const local = { regular: Object.keys(readLocal('regular')), season: Object.keys(readLocal('pvp-season')), pve: Object.keys(readLocal('pve')) };
  const offerSync = source === 'account' && !synced && legacy.length === 0 && (local.regular.length + local.season.length + local.pve.length) > 0;

  // Старые общие отметки → выбранный режим
  const moveLegacy = async (target: GameMode | null) => {
    setBusy(true); setMsg(null);
    try {
      if (target) {
        if (source === 'account' && auth.userId) await uploadMarks(target, auth.userId, legacy);
        else addLocal(target, legacy);
      }
      archiveLegacy();
      setLegacy([]);
      if (target) setMsg(`Перенесено отметок: ${legacy.length} (${MODE_NAME[target]}).`);
      progress.reload();
    } catch (e: any) {
      setMsg('Не удалось перенести: ' + (e?.message || e) + '. Попробуйте ещё раз.');
    } finally { setBusy(false); }
  };

  // Отметки с этого устройства → аккаунт
  const syncDevice = async (yes: boolean) => {
    setBusy(true); setMsg(null);
    try {
      if (yes && auth.userId) {
        await uploadMarks('regular', auth.userId, local.regular);
        await uploadMarks('pvp-season', auth.userId, local.season);
        await uploadMarks('pve', auth.userId, local.pve);
        setMsg('Отметки с этого устройства перенесены в аккаунт.');
      }
      try { localStorage.setItem(syncedKey, '1'); } catch { /* ignore */ }
      setSynced(true);
      progress.reload();
    } catch (e: any) {
      setMsg('Не удалось перенести: ' + (e?.message || e) + '. Попробуйте ещё раз.');
    } finally { setBusy(false); }
  };

  const lock = ownerLock(auth);
  return (
    <div className="progress-panel ux-quests-sync">
      {source === 'local' && auth.status === 'denied' && <div className="small">У <b>{auth.name}</b> нет доступа: вход по списку игроков.</div>}
      {lock && <div className="small">{lock}.</div>}
      {source === 'local' && auth.status === 'error' && !auth.userId && <div className="small">Вход не удался: {auth.error}.</div>}

      {progress.loading && <div className="state small"><span className="spinner" /> Загружаю прогресс из аккаунта…</div>}
      {progress.loadError && (
        <div className="alert">Не удалось загрузить прогресс из аккаунта: {progress.loadError}. Пока он не загружен, отметки менять нельзя.
          <button className="btn small" onClick={progress.reload}>Повторить</button></div>
      )}
      {progress.rejected > 0 && (
        <div className="alert">Не удалось сохранить отметок: {progress.rejected} — сервер их не принимает ({progress.rejectError}). Повтор не поможет; если повторяется — сообщите администратору.</div>
      )}

      {legacy.length > 0 && !progress.loading && !ownerLock(auth) && (
        <div className="alert info">
          Найдено отметок из прошлой версии сайта: <b>{legacy.length}</b>. Тогда они были общими для PvP и PvE.
          К какому режиму их отнести{source === 'account' ? ' (они сохранятся в аккаунт)' : ''}?
          <div>
            <button className="btn small" disabled={busy} onClick={() => moveLegacy('regular')}>PvP</button>
            <button className="btn small" disabled={busy} onClick={() => moveLegacy('pve')}>PvE</button>
            <button className="btn ghost small" disabled={busy} onClick={() => moveLegacy(null)}>Не переносить</button>
          </div>
        </div>
      )}

      {offerSync && !progress.loading && (
        <div className="alert info">
          На этом устройстве есть отметки: PvP — {local.regular.length}, Сезон — {local.season.length}, PvE — {local.pve.length}. Перенести их в аккаунт?
          Уже отмеченные в аккаунте квесты не задвоятся.
          <div>
            <button className="btn small" disabled={busy} onClick={() => syncDevice(true)}>Перенести</button>
            <button className="btn ghost small" disabled={busy} onClick={() => syncDevice(false)}>Не переносить</button>
          </div>
        </div>
      )}
      {msg && <div className="small">{msg}</div>}
    </div>
  );
}

/** «На карте →»: вкладка «Карты» сама найдёт карту по названию и выделит квест */
function MapLink({ name, task }: { name: string; task: string }) {
  const go = () => { try { localStorage.setItem('mapByName', name); localStorage.setItem('mapTask', task); } catch { /* ignore */ } };
  return <a className="btn ghost small q-act" href="#/maps" onClick={go}>На карте →</a>;
}

/** Оружейник: справочник сборок грузим, только когда блок раскрыли. openIds — открытые сейчас квесты, как в «Обзоре» */
function GunsmithBlock({ open }: { open: Task[] }) {
  const [on, setOn] = useState(false);
  const parts = open.filter((t) => t.name.startsWith('Оружейник'));
  return (
    <details className="ux-quests-fold" onToggle={(e) => { if (e.currentTarget.open) setOn(true); }}>
      <summary><b>Оружейник</b><span className="muted">{parts.length ? `сейчас: ${parts.map((t) => t.name.replace(/^Оружейник\.?\s*/, '')).join(', ')}` : 'сборки по частям'}</span></summary>
      {on && <GunsmithBody ids={new Set(open.map((t) => t.id))} />}
    </details>
  );
}

function GunsmithBody({ ids }: { ids: Set<string> }) {
  const { data, error, loading } = useData(loadQuestData);
  return (
    <div className="ux-quests-fold-body">
      <State loading={loading} error={error} />
      {data && <Gunsmiths bare data={data} current={data.tasks.filter((t) => ids.has(t.id))} />}
    </div>
  );
}

function CheckIcon() {
  return <svg className="q-lock" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 8.5L6.5 12L13 4.5" /></svg>;
}

function LockIcon() {
  return (
    <svg className="q-lock" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function Avatar({ p, small }: { p: Teammate; small?: boolean }) {
  const size = small ? 18 : 24;
  // Картинка не загрузилась (Discord сменил аватар, нет сети) — инициал, как без аватара
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [p.avatar]);
  return p.avatar && !broken
    ? <img className="avatar" src={p.avatar} alt="" width={size} height={size} title={p.name} onError={() => setBroken(true)} />
    : <span className="avatar ph" style={{ width: size, height: size }} title={p.name}>{p.name.slice(0, 1).toUpperCase()}</span>;
}

/** Команда: кто сколько выполнил в этом режиме; нажатие открывает его список квестов. */
function TeamBar({ team, tasks, viewing, onPick, onRefresh, loading, allTogether }: {
  team: Teammate[]; tasks: string[]; viewing: string; onPick: (id: string) => void; onRefresh: () => void; loading: boolean;
  allTogether?: { on: boolean; toggle: () => void };
}) {
  const ids = new Set(tasks);
  return (
    <div className="teambar" role="group" aria-label="Команда">
      <span className="small muted" title="Число — выполнено квестов; нажмите на игрока, чтобы посмотреть его прогресс">Команда, выполнено:</span>
      {team.map((t) => {
        const n = [...t.done].filter((id) => ids.has(id)).length;
        return (
          <button key={t.userId} className={`team-chip ${t.userId === viewing ? 'on' : ''}`} onClick={() => onPick(t.userId)} title={t.me ? 'Мой прогресс' : `Посмотреть прогресс: ${t.name}`}>
            <Avatar p={t} />
            <span>{t.me ? 'Я' : t.name}</span>
            <b>{n}</b>
          </button>
        );
      })}
      {allTogether && (
        <button className={`chip fb-all-mates${allTogether.on ? ' on' : ''}`} aria-pressed={allTogether.on} onClick={allTogether.toggle}
          title="Оставить квесты, взятые и у вас, и у всех тиммейтов">Идём вместе со всеми</button>
      )}
      <button className="linkbtn small" onClick={onRefresh} disabled={loading}>{loading ? 'Обновляю…' : 'Обновить'}</button>
    </div>
  );
}
