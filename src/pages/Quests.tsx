import { ownerLock, saveFailText } from '../account';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useData, State, Search } from '../ui';
import { wikiUrl } from '../wiki';
import { num, loadTasks, getGameMode, GameMode } from '../api';
import { useProgress, useTeam, Teammate, readLegacy, archiveLegacy, addLocal, readLocal, uploadMarks, useLazyNumber } from '../progress';
import { signIn } from '../auth';
import { forFaction, playerLevel, playerLL, availabilityFor, storedLevel, levelChanges, llChanges } from '../questAvail';
import { parseLogs, marksFromLogs, LogResult, saveRaids } from '../logimport';
import { canAutoApply, closeReview, disconnectWatch, importChanges, keepUnknown, ownerOf, pauseWatch, pickFolder, resumeWatch, useLogWatch, watchSupported } from '../logwatch';
import { isTaken, parsePicked, takenByAll, togglePicked } from '../together';
import { holdId, listInexact, matchQuest, NO_HELD, outsideFilters, questNorm, statusNote, syncHeld } from '../questsView';
import { desktop } from '../position';
import type { Task } from '../api';
import PageHeader from '../components/PageHeader';
import RefEmpty from '../components/RefEmpty';
import { useStored, useSession, flag, K } from '../storage';
import { activeFilters, allMaps, ANY_MAP, countByMap, doneByFriends, friendsDoneText, mapChips, onMap, questMaps, validMap } from '../questFilters';
import { toast } from '../components/Toast';

const fmt = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n);

export default function Quests() {
  const { data, error, loading } = useData(loadTasks);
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
  const [howtoSeen, setHowtoSeen] = useStored(K.quests.howtoSeen, false, flag);
  const [open, setOpen] = useState<string | null>(null);
  const mode = getGameMode();
  const progress = useProgress(mode);
  const { unsaved } = progress;
  // Первая отметка — инструкция больше не нужна (сейчас не схлопываем, свернётся при следующем заходе)
  const toggle = (k: string) => { progress.toggle(k); if (!howtoSeen) setHowtoSeen(true); };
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

  // В режиме «по лояльности» всегда выбран один торговец
  // В режиме «по лояльности» всегда выбран один торговец; в «открытых» можно выбрать и «все»
  const byLoyalty = !onlyOpen && view === 'loyalty';
  const activeTrader = byLoyalty ? (traders.includes(trader) ? trader : traders[0] || '') : (traders.includes(trader) ? trader : '');
  const isOpen = (t: Task) => avail[t.id]?.state === 'open';
  // Счётчики согласованы: у торговцев — с учётом выбранной карты, у карт — с учётом выбранного торговца
  const openCount = (tr: string, map = activeMap) => tasks.filter((t) => (!tr || t.trader === tr) && onMap(t, map) && isOpen(t)).length;
  const mapRow = useMemo(() => {
    const open = tasks.filter((t) => (!activeTrader || t.trader === activeTrader) && avail[t.id]?.state === 'open');
    return { all: open.length, chips: mapChips(countByMap(open), maps, activeMap) };
  }, [tasks, activeTrader, avail, maps, activeMap]);

  const active = activeFilters({ q, map: activeMap, kappa, hideDone, trader: activeTrader, together: togetherOn, onlyOpen, byLoyalty, friendsDone: friendsOn });
  const panelActive = active.filter((f) => f.panel);
  const anyFilter = active.length > 0;
  const listTrader = !byLoyalty && !onlyOpen; // торговец выбирается в блоке «Фильтры»
  const clearFilter = (id: string) => {
    if (id === 'trader') setTrader('');
    if (id === 'map') setMapF('');
    if (id === 'kappa') setKappa(false);
    if (id === 'hideDone') setHideDone(false);
    if (id === 'friendsDone') setFriendsF(false);
  };
  // «По лояльности» торговец — вкладка, а не фильтр: его не сбрасываем
  const resetFilters = () => { if (!byLoyalty) setTrader(''); setMapF(''); setKappa(false); setHideDone(false); setFriendsF(false); setQ(''); setTogetherRaw(''); };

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
  const list = useMemo(() => baseList
    .filter((t) => !friendsOn || byFriends.has(t.id) || held.has(t.id))
    .sort((a, b) => (onlyOpen ? Number(activeNow(b.id)) - Number(activeNow(a.id)) : 0) || a.loyalty - b.loyalty || a.minPlayerLevel - b.minPlayerLevel || a.name.localeCompare(b.name, 'ru')),
  // activeNow читает held и avail — они в зависимостях
  [baseList, friendsOn, byFriends, held, onlyOpen, avail]);

  // Поиск идёт по всем квестам: что не прошло фильтры (выполнен, закрыт, другой торговец или фракция) — отдельным блоком ниже
  const outside = useMemo(() => outsideFilters(data?.tasks || [], list, nq), [data, list, nq]);
  const nothing = list.length === 0 && outside.length === 0;

  const groups = useMemo(() => {
    if (!byLoyalty) return [];
    const info = traderInfo.find((t) => t.name === activeTrader);
    const levels = new Set<number>(list.map((t) => t.loyalty));
    return [...levels].sort((a, b) => a - b).map((ll) => {
      const lvl = info?.levels.find((l) => l.level === ll);
      const all = tasks.filter((t) => t.trader === activeTrader && t.loyalty === ll);
      return {
        ll, items: list.filter((t) => t.loyalty === ll),
        req: ll > 1 && lvl ? `нужен ${lvl.playerLevel} уровень${lvl.reputation ? ` и репутация ${fmt(lvl.reputation)}` : ''}` : 'доступно сразу',
        doneCount: all.filter((t) => done[t.id]).length, total: all.length,
      };
    });
  }, [byLoyalty, list, traderInfo, activeTrader, tasks, done]);

  const meRef = useRef<HTMLDetailsElement>(null); // блок «уровень, ЛЛ, фракция» — его открывает плашка «Список неточный»
  const doneCount = tasks.filter((t) => done[t.id]).length;
  // Инструкция открыта, пока её не закрывали и не отмечено ни одного квеста (флаг howtoSeen на устройстве).
  // Решаем один раз, когда загрузились квесты и прогресс, — чтобы блок не схлопывался под пальцем.
  // Уровень/ЛЛ/фракция всегда свёрнуты в сводку: в ней уже видно «ур. N · авто».
  const howtoOpen = useRef<boolean | null>(null);
  // auth 'loading': useProgress пока читает локальные отметки — ждём, иначе у вошедшего она останется открытой
  if (howtoOpen.current === null && data && !progress.loading && a.status !== 'loading') howtoOpen.current = !readOnly && !howtoSeen && doneCount === 0;
  // Есть отметки (с другого устройства, из логов) — инструкцию больше не раскрываем
  useEffect(() => { if (howtoOpen.current !== null && doneCount > 0 && !readOnly && !howtoSeen) setHowtoSeen(true); }, [doneCount, readOnly, howtoSeen, setHowtoSeen]);
  const onHowtoToggle = (e: React.SyntheticEvent<HTMLDetailsElement>) => { if (!e.currentTarget.open && !howtoSeen) setHowtoSeen(true); };
  const modeLabel = mode === 'pve' ? 'PvE' : 'PvP';

  const objDone = (t: (typeof tasks)[number]) => t.objectives.filter((o) => done['o:' + o.id]).length;

  const card = (t: (typeof tasks)[number]) => {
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
      t.loyalty > 1 ? `нужен ЛЛ${t.loyalty} у ${t.trader}` : '',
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
            {!byLoyalty && t.loyalty > 1 && <span className="badge ll">ЛЛ{t.loyalty}</span>}
            {t.id in unsaved && <span className="badge bad">не сохранено</span>}
            {avail[t.id]?.active && <span className="badge open">взят</span>}
            {(!onlyOpen || nq) && avail[t.id]?.state === 'open' && !avail[t.id]?.active && <span className="badge open">открыт</span>}
            {note && <span className="badge lock" title={st?.why.join('; ')}>🔒 {note}</span>}
            {!onlyOpen && !nq && avail[t.id]?.state === 'locked' && <span className="badge lock" title={avail[t.id].why.join('; ')}>🔒 закрыт</span>}
            {/* Кто из команды уже выполнил — плашкой в шапке, цветом «выполнено»; полный список имён — в раскрытой карточке */}
            {finishers.length > 0 && (
              <span className="fd-pill" title={`Уже выполнил(и): ${finishers.map((o) => o.name).join(', ')}`}>
                <span className="fd-faces" aria-hidden="true">{finishers.slice(0, 3).map((o) => <Avatar key={o.userId} p={o} small />)}</span>
                <span className="fd-text"><span aria-hidden="true">✓ </span>{friendsDoneText(finishers.map((o) => o.name))}</span>
              </span>
            )}
          </div>
          {takers.length > 0 && (
            <div className="also">
              {takers.map((o) => <Avatar key={o.userId} p={o} small />)}
              <span className="muted small">Взял(и): {takers.map((o) => o.name).join(', ')}</span>
            </div>
          )}
          <div className="muted small">
            {!done[t.id] && objDone(t) > 0 && t.objectives.length > 1 && <span className="obj-count">целей {objDone(t)}/{t.objectives.length} · </span>}
            {byLoyalty ? '' : `${t.trader} · `}{t.map || questMaps(t).join(', ') || 'любая карта'} · ур. {t.minPlayerLevel}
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
              <span>Квест взят в игре <span className="muted small">— друзья увидят</span>{ak in unsaved && <span className="badge bad">не сохранено</span>}</span>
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
                    <span>{o.description}{o.optional ? ' (необязательно)' : ''}{o.give?.fir ? <span className="badge fir" title="Только найденное в рейде">FiR</span> : null}</span>
                  </label>
                  {k in unsaved && <span className="badge bad">не сохранено</span>}
                </li>
              );
            })}
          </ul>
          {!done[t.id] && !readOnly && t.objectives.length > 1 && <div className="muted small">Отмечайте цели по мере выполнения — квест целиком отмечается галочкой в заголовке.</div>}
          {st?.state === 'locked'
            ? (t.experience ? <div className="muted small q-info">{num(t.experience)} опыта</div> : null)
            : info.length > 0 && <div className="muted small q-info">{info.join(' · ')}</div>}
          {st?.estimated && st.state === 'open' && <div className="small lock-why">Открытие по пачкам квестов (с патча 1.1.0) — сайт оценивает его по выполненным квестам торговца.</div>}
        </div>
      )}
    </div>
    );
  };

  return (
    <section className="qs">
      <PageHeader route="quests" sub="Что выполнено и что брать дальше." />
      <details className="card howto pg-howto q-howto" open={howtoOpen.current || undefined} onToggle={onHowtoToggle}>
        <summary><b>Как пользоваться</b></summary>
        <ol className="small">
          <li><b>Отметьте выполненные квесты</b> галочкой слева. Нажмите на квест — откроются цели, их можно отмечать по одной.</li>
          <li><b>«Открытые сейчас»</b> — квесты, которые торговцы дают вам прямо сейчас (как вкладка «Задания» в игре). Укажите уровень ЧВК — список станет точнее. <b>«Все квесты»</b> — полный список, по торговцам и уровням лояльности (ЛЛ).</li>
          <li><b>На ПК быстрее импорт из логов</b>: сайт сам отметит выполненные квесты по файлам игры.</li>
          <li><b>Играете с друзьями?</b> Все входят через Discord — тогда у квеста видно, кто его уже сделал, а над списком появится команда: нажмите на друга, чтобы посмотреть его прогресс. Кнопка «Взяты вместе с» оставит квесты, взятые и у вас, и у друга. Взятый квест отметьте в его карточке — «Квест взят в игре».</li>
          <li>Новичку: начните с первых квестов Прапора и Терапевта — они простые и открывают следующие. Фильтр «Нужны для Каппы» пока можно не трогать.</li>
        </ol>
      </details>
      <ProgressPanel progress={progress} mode={mode} />
      {!readOnly && data && <LogImport progress={progress} tasks={data.tasks} mode={mode} />}
      {team.team.length > 1 && (
        <TeamBar team={team.team} tasks={tasks.map((t) => t.id)} viewing={viewed?.userId || a.userId || ''} onPick={(id) => setViewing(id === a.userId ? '' : id)} onRefresh={team.reload} loading={team.loading}
          allTogether={!readOnly && mates.length > 1 ? { on: pickedMates.length === mates.length, toggle: pickAllMates } : undefined} />
      )}
      {progress.source === 'account' && !team.loading && !team.error && !team.missingTable && team.team.length <= 1 && (
        <div className="small muted pg-note" title="Тогда у квестов будет видно, кто что уже сделал">Друзья появятся здесь, когда войдут через Discord.</div>
      )}
      {team.error && <div className="alert">Не удалось загрузить прогресс команды: {team.error} <button className="btn small" onClick={team.reload}>Повторить</button></div>}
      {readOnly && (
        <div className="alert info">Вы смотрите прогресс игрока <b>{viewed!.name}</b> — только просмотр.{' '}
          <button className="btn small" onClick={() => setViewing('')}>Вернуться к своему</button></div>
      )}
      {tasks.length > 0 && (
        <div className="progress"><div className="bar"><i style={{ width: `${(doneCount / tasks.length) * 100}%` }} /></div><span className="small">{readOnly ? `${viewed!.name}, ` : ''}{modeLabel}: выполнено {doneCount} из {tasks.length}</span></div>
      )}
      <div className="seg scope">
        <button className={onlyOpen ? 'on' : ''} onClick={() => setScope('open')}>Открытые сейчас <b>{openCount('', '')}</b></button>
        <button className={!onlyOpen ? 'on' : ''} onClick={() => setScope('all')}>Все квесты <b>{tasks.length}</b></button>
      </div>
      {onlyOpen && !readOnly && data && progress.canEdit && a.status !== 'loading' && listInexact(data.tasks, done) && (
        <div className="alert warn pg-note" role="note">Список неточный: укажите уровень или подключите логи.
          <div>
            <button className="btn small" onClick={() => { const d = meRef.current; if (d) { d.open = true; setTimeout(() => d.querySelector('input')?.focus(), 60); } }}>Указать уровень</button>
            <button className="btn ghost small" onClick={() => { const el = document.querySelector('.log-import'); if (el instanceof HTMLDetailsElement) el.open = true; el?.scrollIntoView({ block: 'center' }); }}>К импорту логов</button>
          </div>
        </div>
      )}
      {onlyOpen ? (
        <>
          {/* Уровень, ЛЛ и фракция — одной строкой-сводкой; раскрывает сам пользователь */}
          <details className="q-me" ref={meRef}>
            <summary>
              <span>ур. {level}{activeTrader ? ` · ЛЛ${llOf(activeTrader)} у ${activeTrader}` : ''} · {faction || 'обе фракции'}</span>
              {!readOnly && !setByUser && <span className="muted q-me-auto">авто</span>}
            </summary>
            <div className="me-stats">
              <label>Уровень ЧВК
                <input type="number" min={1} max={79} disabled={readOnly || !progress.canEdit} {...levelInput} />
              </label>
              {activeTrader && (
                <span className="ll-pick pg-ll">ЛЛ у {activeTrader}:
                  {[1, 2, 3, 4].map((n) => <button key={n} disabled={readOnly || !progress.canEdit} className={llOf(activeTrader) === n ? 'on' : ''} aria-pressed={llOf(activeTrader) === n} aria-label={`Лояльность ${n} у торговца ${activeTrader}`} onClick={() => setLL(activeTrader, n)}>{n}</button>)}
                </span>
              )}
            </div>
            <div className="me-stats">
              <span className="ll-pick pg-faction">Фракция:
                {[['', 'обе'], ['BEAR', 'BEAR'], ['USEC', 'USEC']].map(([v, l]) => <button key={v} className={faction === v ? 'on wide' : 'wide'} aria-pressed={faction === v} onClick={() => setFaction(v)}>{l}</button>)}
              </span>
            </div>
            {!readOnly && !setByUser && <div className="muted small">«Авто» — подобрано по вашим квестам; поправьте, если в игре выше.</div>}
          </details>
          <div className="chips">
            <button className={!activeTrader ? 'chip on' : 'chip'} onClick={() => setTrader('')}>Все <b>{openCount('')}</b></button>
            {traders.map((t) => <button key={t} className={t === activeTrader ? 'chip on' : 'chip'} onClick={() => setTrader(t)}>{t} <b>{openCount(t)}</b></button>)}
          </div>
          {/* Второй ряд — локации: квест считается на каждой карте, где у него есть цели */}
          {maps.length > 0 && (
            <div className="chips q-maps" role="group" aria-label="Карта">
              <button className={!activeMap ? 'chip on' : 'chip'} aria-pressed={!activeMap} onClick={() => setMapF('')}>Все карты <b>{mapRow.all}</b></button>
              {mapRow.chips.map((c) => <button key={c.value} className={c.value === activeMap ? 'chip on' : 'chip'} aria-pressed={c.value === activeMap} onClick={() => setMapF(c.value)}>{c.label} <b>{c.count}</b></button>)}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="tabs">
            <button className={byLoyalty ? 'on' : ''} onClick={() => setView('loyalty')}>По уровням лояльности</button>
            <button className={!byLoyalty ? 'on' : ''} onClick={() => setView('list')}>Списком</button>
          </div>
          {byLoyalty && traders.length > 0 && (
            <div className="chips">
              {traders.map((t) => <button key={t} className={t === activeTrader ? 'chip on' : 'chip'} onClick={() => setTrader(t)}>{t}</button>)}
            </div>
          )}
        </>
      )}
      <div className="toolbar q-toolbar">
        <Search value={q} onChange={setQ} placeholder="Квест или предмет…" />
        <button className={`btn ghost q-fbtn${filtersOpen ? ' on' : ''}`} aria-expanded={filtersOpen} aria-controls="q-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
          Фильтры{panelActive.length > 0 && <b> · {panelActive.length}</b>}
        </button>
      </div>
      {/* Панель в разметке всегда — aria-controls должен указывать на существующий id */}
      <div className="q-fpanel" id="q-filters" hidden={!filtersOpen}>
        {listTrader && (
          <select value={activeTrader} onChange={(e) => setTrader(e.target.value)} aria-label="Торговец"><option value="">Все торговцы</option>{traders.map((t) => <option key={t}>{t}</option>)}</select>
        )}
        {!onlyOpen && (
          <select value={activeMap} onChange={(e) => setMapF(e.target.value)} aria-label="Карта"><option value="">Все карты</option>{maps.map((m) => <option key={m}>{m}</option>)}<option value={ANY_MAP}>Любая карта</option></select>
        )}
        <div className="chips pg-wrap">
          <button className={kappa ? 'chip on' : 'chip'} aria-pressed={kappa} onClick={() => setKappa(!kappa)} title="«Каппа» — самый большой защищённый контейнер, его дают за квест «Коллекционер». Цель на поздний вайп.">Нужны для Каппы</button>
          {!onlyOpen && <button className={hideDone ? 'chip on' : 'chip'} aria-pressed={hideDone} onClick={() => setHideDone(!hideDone)}>Скрыть выполненные</button>}
          {hasFriends && (
            <button className={friendsOn ? 'chip fd-chip on' : 'chip fd-chip'} aria-pressed={friendsOn} onClick={() => setFriendsF(!friendsF)}
              title={readOnly ? `Не выполнены у игрока ${viewed!.name}, но выполнены у кого-то из команды` : 'Не выполнены у вас, но выполнены у кого-то из команды — можно спросить, как делал'}>
              <span aria-hidden="true">✓ </span>Выполнили друзья <b>{friendsCount}</b>
            </button>
          )}
        </div>
      </div>
      {/* При пустом списке сброс — только в q-empty, чтобы не было двух одинаковых кнопок */}
      {panelActive.length > 0 && !(data && nothing) && (
        <div className="chips pg-wrap q-active" role="group" aria-label="Включённые фильтры">
          {panelActive.map((f) => (
            <button key={f.id} className="chip on" onClick={() => clearFilter(f.id)} aria-label={`Снять фильтр: ${f.label}`}>{f.label} ✕</button>
          ))}
          <button className="chip" onClick={resetFilters}>Сбросить фильтры</button>
        </div>
      )}
      {!readOnly && mates.length > 0 && (
        <div className="chips pg-wrap pg-together" role="group" aria-label="Квесты, взятые вместе с тиммейтами">
          <span className="small muted">Взяты вместе с:</span>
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
      {togetherOn && together.size > 0 && <div className="small muted pg-note" title="«Взят» сайт узнаёт из импорта логов игры или из отметки «Квест взят в игре» в карточке">Взяты и у вас, и у {pickedNames} — можно делать в одном рейде.</div>}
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
      {byLoyalty ? (
        groups.map((g) => (
          <div key={g.ll} className="ll-group">
            <div className="ll-head">
              <span className="ll-num">ЛЛ{g.ll}</span>
              <span className="muted small grow">{g.req}</span>
              <span className="small">{g.doneCount} / {g.total}</span>
            </div>
            <div className="list">{g.items.map(card)}</div>
          </div>
        ))
      ) : (
        <div className="list">{list.map(card)}</div>
      )}
      {outside.length > 0 && (
        <div className="ll-group">
          <div className="ll-head">
            <span className="grow">{list.length > 0 ? 'Ещё нашлось среди всех квестов' : active.some((f) => f.id !== 'q') || !onlyOpen ? 'Под фильтры не подходит, но есть среди всех квестов' : 'Среди открытых нет, но есть среди всех квестов'}</span>
            <span className="small">{outside.length}</span>
          </div>
          <div className="list">{outside.map(card)}</div>
        </div>
      )}
    </section>
  );
}

type Progress = ReturnType<typeof useProgress>;

/** Импорт выполненных квестов из папки Logs игры. В Chrome/Edge на ПК — слежение за папкой (logwatch.ts),
 *  иначе — разовый выбор папки через <input webkitdirectory>. */
function LogImport({ progress, tasks, mode }: { progress: Progress; tasks: Task[]; mode: GameMode }) {
  const w = useLogWatch();
  const watch = w.status !== 'unsupported' && watchSupported();
  const [localRes, setLocalRes] = useState<LogResult[] | null>(null);
  const [localBusy, setLocalBusy] = useState(false);
  const res = watch ? w.review : localRes;
  const busy = watch ? w.busy || localBusy : localBusy;
  const setBusy = setLocalBusy;
  const [msg, setMsg] = useState<string | null>(null);
  const names = useMemo(() => Object.fromEntries(tasks.map((t) => [t.id, t.name])), [tasks]);
  const date = (s: number) => new Date(s * 1000).toLocaleDateString('ru-RU');
  // Блок открыт только на ПК и пока на этом устройстве импорта ещё не было; на телефоне свёрнут.
  // Решаем один раз — не схлопывается под пальцем.
  const [startOpen] = useState(() => {
    try {
      const pc = !!desktop || window.matchMedia('(min-width: 861px)').matches;
      return pc && !localStorage.getItem('logImported') && !localStorage.getItem('raids:regular') && !localStorage.getItem('raids:pve');
    } catch { return false; }
  });

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setBusy(true); setMsg(null); setLocalRes(null);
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
      setMsg(`${notAccepted ? 'Сохранено не всё' : 'Готово'} (${r.mode === 'pve' ? 'PvE' : 'PvP'}): выполнено ${fresh}, взято ${r.started.filter((id) => names[id]).length}, провалено ${r.failed.filter((id) => names[id]).length}` +
        (raids ? `, рейдов в истории: ${raids} (см. Обзор)` : '') + '.' +
        (notAccepted ? ` Сервер не принял отметок: ${notAccepted} — подробности в панели прогресса.` : '') +
        (watch ? ' Дальше новые квесты из логов отметятся сами, пока сайт открыт.' : ''));
      closeRes(r, who);
    } catch (err: any) {
      setMsg(saveFailText(who, err?.message || String(err)));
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
        <div><b>Не импортируется:</b> уровень ЧВК, лояльность, убежище и главы сюжета — игра не пишет их в логи. Уровень задайте ниже, убежище — на вкладке <a className="link" href="#/hideout">«Убежище»</a>, главы — в «Где я сейчас» на вкладке <a className="link" href="#/terminal">«Терминал»</a>.</div>
        <div className="muted">В логах только то, что было за их даты, — более ранние квесты отметьте вручную.</div>
      </div>
    </details>
  );

  const review = res?.map((r) => {
    const m = marksFromLogs(r, tasks);
    const fresh = [...m.fromLog, ...m.inferred].filter((id) => !(r.mode === mode && progress.done[id]));
    return (
      <div key={r.mode} className="alert info">
        <b>{r.mode === 'pve' ? 'PvE' : 'PvP'}</b>: логи с {date(r.from)} по {date(r.to)}, игровых сессий: {r.sessions}.
        Выполнено по логам: <b>{m.fromLog.length}</b>, взято сейчас: {r.started.filter((id) => names[id]).length}{r.failed.length > 0 && <>, провалено: {r.failed.filter((id) => names[id]).length}</>}, рейдов: {r.raids.length}
        {m.inferred.length > 0 && <>, предыдущих квестов по цепочкам: <b>{m.inferred.length}</b></>}.
        {m.unknown > 0 && <span className="muted"> Ивентовых и сюжетных сообщений без квеста в справочнике: {m.unknown}.</span>}
        <details>
          <summary>Что будет отмечено ({fresh.length})</summary>
          <ul className="plain small">
            {m.fromLog.map((id) => <li key={id}>✓ {names[id]}</li>)}
            {m.inferred.map((id) => <li key={id} className="muted">↳ {names[id]} (нужен для следующих)</li>)}
          </ul>
          {r.started.length > 0 && <div className="small muted">Взяты, но не выполнены: {r.started.map((id) => names[id]).filter(Boolean).join(', ')}</div>}
        </details>
        <div className="muted small">Будет обновлено: выполненные квесты (с предыдущими по цепочкам), взятые и проваленные квесты, история рейдов. В логах есть только то, что было за эти даты — более ранние квесты отметьте вручную. Уровень ЧВК, лояльность и убежище игра в логи не пишет — их задайте сами.</div>
        <div>
          {r.mode !== mode ? (
            <span className="small"><b>Переключите режим на {r.mode === 'pve' ? 'PvE' : 'PvP'}</b> вверху страницы и {watch ? 'примените там — итог останется здесь.' : 'выберите папку ещё раз.'}</span>
          ) : (
            <button className="btn small" disabled={busy || !canAutoApply(progress)} onClick={() => apply(r, fresh.length)}>Применить к {r.mode === 'pve' ? 'PvE' : 'PvP'}</button>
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
    return (
      <div className="log-import lw" role="group" aria-label="Импорт из логов игры">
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
      </div>
    );
  }

  return (
    <details className="log-import" open={startOpen || undefined}>
      <summary>Импорт из логов игры (ПК)</summary>
      <label className="btn small">
        {busy ? 'Читаю логи…' : 'Выбрать папку Logs'}
        <input type="file" multiple hidden disabled={busy} onChange={pick} {...({ webkitdirectory: '', directory: '' } as any)} />
      </label>
      <span className="muted small"> Отметит выполненные квесты по логам игры. Логи лежат на компьютере с игрой, файлы никуда не отправляются.</span>
      {w.status === 'unsupported' && <div className="muted lw-hint">Автослежение работает в Chrome и Edge на ПК.</div>}
      {help}
      {msg && <div className="alert info">{msg}</div>}
      {review}
    </details>
  );
}

/** Где хранится прогресс, перенос старых отметок и ошибки сохранения. */
function ProgressPanel({ progress, mode }: { progress: Progress; mode: GameMode }) {
  const { auth, source } = progress;
  const [legacy, setLegacy] = useState(() => readLegacy());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const syncedKey = auth.userId ? `synced:${auth.userId}` : '';
  const [synced, setSynced] = useState(() => { try { return !!syncedKey && !!localStorage.getItem(syncedKey); } catch { return false; } });
  useEffect(() => { try { setSynced(!!syncedKey && !!localStorage.getItem(syncedKey)); } catch { /* ignore */ } }, [syncedKey]);

  const local = { regular: Object.keys(readLocal('regular')), pve: Object.keys(readLocal('pve')) };
  const offerSync = source === 'account' && !synced && legacy.length === 0 && (local.regular.length + local.pve.length) > 0;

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
      if (target) setMsg(`Перенесено отметок: ${legacy.length} (${target === 'pve' ? 'PvE' : 'PvP'}).`);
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

  return (
    <div className="progress-panel">
      {/* Одной строкой: где хранится прогресс; подробности — во всплывающей подсказке */}
      <div className="small muted q-where">
        {source === 'account' && <span title="Прогресс виден на всех ваших устройствах и друзьям по команде">Прогресс — в аккаунте <b>{auth.name}</b></span>}
        {source === 'local' && auth.status === 'signedOut' && <>Прогресс — только на этом устройстве. <button className="linkbtn" onClick={signIn} title="Прогресс будет и на телефоне, и на компьютере, а друзья увидят, что вы уже сделали">Войти через Discord</button></>}
        {source === 'local' && auth.status === 'denied' && <>У <b>{auth.name}</b> нет доступа (вход по списку игроков). Прогресс — на этом устройстве.</>}
        {source === 'local' && auth.status === 'app' && <>Прогресс — на этом устройстве. Вход — на сайте khan01m.github.io/TarkovHub.</>}
        {source === 'local' && auth.status === 'off' && <>Прогресс — на этом устройстве.</>}
        {ownerLock(auth) && <>{ownerLock(auth)}.</>}
        {source === 'local' && auth.status === 'error' && !auth.userId && <>Вход не удался: {auth.error}. Прогресс — на этом устройстве.</>}
      </div>

      {progress.loading && <div className="state small"><span className="spinner" /> Загружаю прогресс из аккаунта…</div>}
      {progress.loadError && (
        <div className="alert">Не удалось загрузить прогресс из аккаунта: {progress.loadError}. Пока он не загружен, отметки менять нельзя.
          <button className="btn small" onClick={progress.reload}>Повторить</button></div>
      )}
      {source === 'account' && progress.saveError && (
        <div className="alert">Не удалось сохранить отметок: {Object.keys(progress.unsaved).length}. Они остались на экране, но в аккаунт не попали. ({progress.saveError})
          <button className="btn small" onClick={progress.retry}>Повторить</button></div>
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
          На этом устройстве есть отметки: PvP — {local.regular.length}, PvE — {local.pve.length}. Перенести их в аккаунт?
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
