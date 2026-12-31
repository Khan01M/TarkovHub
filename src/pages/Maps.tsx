import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useData, State } from '../ui';
import { wikiUrl } from '../wiki';
import { loadMaps, loadTasks, getGameMode } from '../api';
import { useProgress } from '../progress';
import { loadQuestData, useOpenTaskIds, QuestTask } from '../questdata';
import { Img } from '../ui';
import { rub } from '../api';
import { parseScreenshotName, Pos } from '../position';
import { initShotWatch, onShot, pickShots, resumeShots, stopShots, useShotWatch, type ShotState } from '../shotwatch';
import { raidLocation, useLogWatch } from '../logwatch';
import { isUnTroop, loadPois, poiEnabled, POI_META, POI_KINDS, type Poi, type PoiKind } from '../mapLayers';
import { connectLive, msgToPos, newCode, normCode, CODE_RE, type LiveConn, type LiveMsg } from '../livePos';
import MapView, { hasMapImage, type MapMark } from '../components/MapView';
import { loadLoot, LootPoint } from '../loot';
import { LOOT_CAT_IDS, type LootCat } from '../lootCat';
import LootLegend from '../components/LootLegend';
import { loadTerminalTransits } from '../terminal';
import { PinMark, QuestPin } from '../components/Pin';
import { ObjIcon } from '../icons';
import PageHeader from '../components/PageHeader';
import { extractGroups } from '../raid';
import { findMap, takeMapLink, useCurrentMap } from '../currentMap';
import { canonMap, pointsOn, questMaps, questsByMap, questsOnMap } from '../mapQuests';
import { extraLayersOn, FACTIONS, mapHash, mapSlug, pickerCounts, toggleExtracts, type Faction, type Show } from '../mapsView';
import { floorList, floorOf, floorName, floorSpread, floorsOf } from '../mapFloors';
import { useShared } from '../storage';
import SharedAlert from '../components/SharedAlert';
import MapPicker from '../components/MapPicker';
import MapLayers, { FACTION } from '../components/MapLayers';
import MapLegend from '../components/MapLegend';
import { inMapArea } from '../mapImages';
import { Section, Seg, Tabs } from '../components/kit';
import { showQuest } from '../components/hideout/data';

const Map3D = lazy(() => import('../components/Map3D'));

/** Файл 3D не загрузился или упал — страница остаётся, можно вернуться к 2D */
class Guard3D extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.warn('3D-карта:', e); }
  render() { return this.state.failed ? <div className="map-empty">{navigator.onLine === false ? '3D-карта недоступна без сети.' : '3D-карта не загрузилась. Обновите страницу.'} Вид «2D» работает.</div> : this.props.children; }
}

const NO_MARKS = {};
const NO_LIST: never[] = [];

// Та же ширина, что в ux-maps.css: там карта и списки — в одну колонку
const ONE_COLUMN = '(max-width: 999px)';
const PHONE = '(max-width: 640px)';
const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

type View = { rot: number; flip: boolean };
const loadView = (id: string): View => { try { return JSON.parse(localStorage.getItem('view:' + id) || '') || { rot: 0, flip: false }; } catch { return { rot: 0, flip: false }; } };

export default function Maps() {
  const { data, error, loading, reload } = useData(loadMaps);
  const mapRef = useRef<HTMLDivElement>(null);
  const maps = useMemo(() => (data?.maps || []).filter((m: any) => m.name)
    // В данных бывают выходы чужой карты (у Эпицентра — «Южный пост ООН» из Леса): их координаты далеко за схемой
    .map((m) => ({ ...m, extracts: m.extracts.filter((e) => !e.position || inMapArea(m.normalizedName, e.position)) }))
    .sort((a: any, b: any) => a.name.localeCompare(b.name, 'ru')), [data]);
  // Карта общая с «Рейдом» и Главной
  const progress = useProgress(getGameMode());
  // Текущие — те же «открытые сейчас», что на странице «Квесты»
  const open = useOpenTaskIds(progress.done);
  const openIds = progress.loadError ? null : open.ids; // без прогресса числа были бы как у новичка
  const tasksD = useData(loadTasks);
  // Числа квестов готовы, когда загружены и отметки: раньше они были бы как у новичка
  const counted = !!tasksD.data && !!openIds && !progress.loading;
  const byMap = useMemo(() => (tasksD.data && openIds ? questsByMap(tasksD.data.tasks, openIds).maps : null), [tasksD.data, openIds]);
  const cur = useCurrentMap<any>(maps, getGameMode(), counted ? byMap?.[0]?.map : '');
  // Карта не выбрана — ждём подсчёта, чтобы схема не перескакивала с карты на карту
  const map = cur.chosen || counted || progress.loadError || open.error || tasksD.error ? cur.map : undefined;
  // Переход по ссылке «На карте →»: карта и квест, который выделить
  const pendingTask = useRef<{ map: string; task: string } | null>(null);
  // Карта из адреса «#/maps/woods»: пока она не открылась, адрес не трогаем
  const wanted = useRef('');
  const seenHash = useRef(location.hash);
  const openFromLink = () => {
    const link = takeMapLink<any>(maps);
    if (link) { pick(link.map.normalizedName); pendingTask.current = link.task ? { map: link.map.id, task: link.task } : null; return; }
    const m = findMap<any>(maps, mapSlug(location.hash));
    if (m && m.normalizedName !== map?.normalizedName) { pick(m.normalizedName); wanted.current = m.normalizedName; }
  };
  /** Адрес — от открытой карты. Запись истории заменяем, а не добавляем: «Назад» уходит со страницы, а не листает карты */
  const syncHash = () => {
    if (!map || (wanted.current && wanted.current !== map.normalizedName)) return;
    wanted.current = '';
    // Открыто окно — в истории лежит его запись; адрес поправим, когда её снимут (popstate)
    if (history.state?.thModal && document.querySelector('[aria-modal="true"]')) return;
    const to = mapHash(location.hash, map.normalizedName);
    if (to) history.replaceState(history.state, '', to);
    seenHash.current = location.hash;
  };
  const nav = useRef({ openFromLink, syncHash });
  nav.current = { openFromLink, syncHash };
  useEffect(() => { nav.current.openFromLink(); }, [maps]);
  useEffect(() => { nav.current.syncHash(); }, [map?.normalizedName]);
  useEffect(() => {
    // Другая карта в адресе: ссылка, поиск, правка руками, «Назад»
    const onHash = () => { nav.current.openFromLink(); nav.current.syncHash(); };
    // Адрес тот же — значит, закрылось окно
    const onPop = () => { if (location.hash === seenHash.current) nav.current.syncHash(); };
    addEventListener('hashchange', onHash);
    addEventListener('popstate', onPop);
    return () => { removeEventListener('hashchange', onHash); removeEventListener('popstate', onPop); };
  }, []);
  // Боссы, у которых есть страница в «Боссах» (там тот же список data.bosses) — только на них ставим ссылку
  const bossPages = useMemo(() => new Set((data?.bosses || []).map((b) => b.normalizedName)), [data]);

  // Слой квестов: точки текущих заданий на этой карте
  const qd = useData(loadQuestData);
  // Какие квесты показывать: текущие (по прогрессу) или все квесты этой карты
  const [questScope, setQuestScope] = useState<'current' | 'all'>(() => { try { return (localStorage.getItem('mapQuestScope') as any) || 'current'; } catch { return 'current'; } });
  const setScope = (v: 'current' | 'all') => { setQuestScope(v); try { localStorage.setItem('mapQuestScope', v); } catch { /* ignore */ } };
  const [selTask, setSelTask] = useState<string | null>(null);
  // Карта открыта на весь экран (MapView сообщает сам)
  const [mapFs, setMapFs] = useState(false);
  const [focus, setFocus] = useState<{ n: number; pts: [number, number][] } | null>(null);
  useEffect(() => { setSelTask(null); setFocus(null); }, [map?.id, questScope]);
  // Этаж карты ('' — 1 этаж и улица): выбирают в списке на карте, а при выборе квеста — сами
  const [floor, setFloor] = useState('');
  useEffect(() => setFloor(''), [map?.id]);
  const floorAt = (p: { x: number; y?: number; z: number }) => (map ? floorOf(map.normalizedName, p.x, p.y, p.z) : '');

  // Пока текущие не посчитаны — загрузка или ошибка вместо «текущих квестов нет»
  const openWait = { loading: open.loading || progress.loading, error: open.error, noMarks: !!progress.loadError };
  // Квесты этой карты — то же правило и число, что в «Рейде», «Квестах» и на Главной
  const onMap = useMemo(() => {
    if (!tasksD.data || !map) return null;
    if (questScope === 'all') return tasksD.data.tasks.filter((t) => questMaps(t).includes(canonMap(map.name)));
    return openIds && questsOnMap(tasksD.data.tasks, openIds, map.name);
  }, [tasksD.data, openIds, map, questScope]);
  // Из них — с точками на схеме (у ночного Завода и Эпицентра 21+ схема та же, что у основной карты)
  const mapQuests = useMemo(() => {
    if (!qd.data || !map || !onMap) return [] as { task: QuestTask; objs: QuestTask['objectives'] }[];
    const ids = new Set(onMap.map((t) => t.id));
    const variants = new Set<string>(maps.filter((m: any) => canonMap(m.name) === canonMap(map.name)).map((m: any) => m.id));
    return qd.data.tasks.filter((t) => ids.has(t.id))
      .map((task) => ({ task, objs: task.objectives.map((o) => ({ ...o, points: pointsOn(o.points, map.id, variants) })).filter((o) => o.points.length > 0) }))
      .filter((q) => q.objs.length > 0)
      .sort((a, b) => a.task.trader.localeCompare(b.task.trader, 'ru') || a.task.minPlayerLevel - b.task.minPlayerLevel);
  }, [qd.data, onMap, maps, map]);
  const noPoint = useMemo(() => {
    const has = new Set(mapQuests.map((q) => q.task.id));
    return (onMap || []).filter((t) => !has.has(t.id)).map((t) => ({ id: t.id, name: t.name, trader: t.trader })).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }, [onMap, mapQuests]);
  // Квест из перехода «На карте →» выделяем, когда открыта его карта и список квестов посчитан
  // (эффект стоит после сброса выделения при смене карты — иначе сброс его затрёт)
  useEffect(() => {
    const p = pendingTask.current;
    if (!p || map?.id !== p.map) return;
    if (mapQuests.some((q) => q.task.id === p.task)) { pendingTask.current = null; chooseTask(p.task, true); }
    else if (qd.data && !openWait.loading) pendingTask.current = null; // на этой карте квеста нет — просто карта
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map?.id, mapQuests]);

  const questPoints = useMemo(() => {
    const out: QuestPin[] = [];
    if (!map) return out;
    for (const { task, objs } of mapQuests) for (const o of objs) {
      for (const p of o.points) out.push({ x: p.pos.x, z: p.pos.z, y: p.pos.y, taskId: task.id, name: task.name, label: o.description, type: o.type, done: !!progress.done[task.id] });
    }
    return out;
  }, [mapQuests, map, progress.done]);

  // Переход на Терминал (сейчас только с Берега): грузим, только когда открыта карта с таким переходом
  const term = useData(() => (map?.normalizedName === 'shoreline' ? loadTerminalTransits().catch(() => null) : Promise.resolve(null)), [map?.normalizedName]);
  const marks: MapMark[] = useMemo(() => (term.data || []).filter((t) => t.mapId === map?.id)
    .map((t) => ({ x: t.x, z: t.z, label: t.label, outline: t.outline })), [term.data, map?.id]);

  // В одну колонку карта выше списка: прокручиваем к ней, иначе выбор не виден
  const toMap = () => { if (window.matchMedia?.(ONE_COLUMN).matches) mapRef.current?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }); };
  const chooseTask = (id: string | null, fromList: boolean) => {
    setSelTask(id);
    if (id && fromList) {
      setShow((s) => (s.quests ? s : { ...s, quests: true })); // слой выключен — точек не было бы видно
      const pts = questPoints.filter((p) => p.taskId === id);
      setFocus({ n: Date.now(), pts: pts.map((p) => [p.x, p.z]) });
      // Все точки на одном этаже — показываем этот этаж; на разных — общий вид, этаж каждой точки на её значке
      const fs = new Set(pts.map(floorAt));
      setFloor(fs.size === 1 ? [...fs][0] : '');
    }
    if (id && fromList) toMap();
    // В полноэкранном режиме список под картой не прокручиваем — страница под слоем не должна уезжать
    if (id && !fromList && !mapFs) setTimeout(() => document.getElementById('mq-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  };
  // Чип выхода: включаем его слой (иначе точки не видно) и центрируем карту на нём
  const focusExtract = (f: string, pt: [number, number]) => {
    setShow((s) => (s[f as keyof typeof s] ? s : { ...s, [f]: true }));
    setFocus({ n: Date.now(), pts: [pt] });
    toMap();
  };
  // Плашка выбранного квеста: у SVG-карты рисуется внутри MapView (видна и в полноэкранном режиме)
  const selQuest = selTask ? mapQuests.find((x) => x.task.id === selTask) : undefined;
  const selPts = selQuest ? questPoints.filter((p) => p.taskId === selTask) : [];
  // Где точки по этажам: кнопки переключают карту на этот этаж. Все на земле — строки нет
  const spread = selQuest && map ? floorSpread(map.normalizedName, selPts.map(floorAt)) : [];
  const selBox = selQuest ? (
    <div className="map-sel">
      <b>{selQuest.task.name}</b> <span className="k-sub">{selQuest.task.trader}, точек на карте: {selPts.length}</span>
      {spread.some((f) => f.id) && (
        <div className="map-sel-floors" role="group" aria-label="Этажи точек квеста">
          <span className="muted small">{spread.length === 1 ? 'Точки:' : 'Точки по этажам:'}</span>
          {spread.map((f) => (
            <button key={f.id || 'g'} type="button" className={'chip' + (floor === f.id ? ' on' : '')} aria-pressed={floor === f.id} onClick={() => setFloor(f.id)}
              title={'Показать на карте: ' + f.name}>
              {f.name}{(spread.length > 1 || f.n > 1) && <> <b>{f.n}</b></>}
            </button>
          ))}
        </div>
      )}
      <button className="linkbtn small" onClick={() => chooseTask(null, false)}>Снять выделение</button>
    </div>
  ) : null;
  // Описание локации длинное: на телефоне свёрнуто (значение берём один раз — дальше открывает сам пользователь)
  const [descOpen] = useState(() => !window.matchMedia?.(PHONE).matches);
  const [track, setTrack] = useState<Pos[]>([]);
  const [manual, setManual] = useState('');
  const [hint, setHint] = useState('');
  const [show, setShow] = useState<Show>({ pmc: true, scav: true, shared: true, spawns: false, quests: true, loot: false });
  // Дорогой лут: точки возможного спавна (не текущий рейд). Порог цены и контейнеры
  const [lootMin, setLootMin] = useState(() => { try { return Number(localStorage.getItem('lootMin')) || 0; } catch { return 0; } });
  const setMin = (v: number) => { setLootMin(v); setSelLoot(null); try { localStorage.setItem('lootMin', String(v)); } catch { /* ignore */ } };
  const [lootBoxes, setLootBoxes] = useState(false);
  const [lootAll, setLootAll] = useState<Record<string, LootPoint[]> | null>(null);
  const [lootErr, setLootErr] = useState('');
  const [selLoot, setSelLoot] = useState<number | null>(null);
  useEffect(() => {
    if (!show.loot || lootAll) return;
    let alive = true;
    setLootErr('');
    loadLoot().then((d) => { if (alive) setLootAll(d); }).catch((e) => { if (alive) setLootErr(String(e?.message || e)); });
    return () => { alive = false; };
  }, [show.loot, lootAll]);
  useEffect(() => setSelLoot(null), [map?.id, lootBoxes]);
  // Виды лута, которые спрятали в легенде
  const [catOff, setCatOff] = useState<LootCat[]>([]);
  const flipCat = (c: LootCat) => { setCatOff((o) => (o.includes(c) ? o.filter((x) => x !== c) : [...o, c])); setSelLoot(null); };
  const lootFound = useMemo(() => {
    if (!show.loot || !lootAll || !map) return [];
    return (lootAll[map.normalizedName] || []).filter((p) => (p.kind === 'container' ? lootBoxes : p.value >= lootMin));
  }, [show.loot, lootAll, map, lootMin, lootBoxes]);
  const loot = useMemo(() => (catOff.length ? lootFound.filter((p) => !catOff.includes(p.cat)) : lootFound), [lootFound, catOff]);
  const lootCounts = useMemo(() => LOOT_CAT_IDS.map((c) => [c, lootFound.filter((p) => p.cat === c).length] as [LootCat, number]).filter(([, n]) => n > 0), [lootFound]);
  // Вид карты: схема или объём. Вместе с объёмом включаем лут — ради его точек по высоте 3D и открывают
  const [dim, setDim] = useState<'2d' | '3d'>('2d');
  const pickDim = (d: '2d' | '3d') => { setDim(d); setMarking(false); if (d === '3d') { setShow((s) => ({ ...s, loot: true })); setLootBoxes(true); } };
  const legend = show.loot && lootAll && (lootCounts.length > 0 || lootMin > 0)
    ? <LootLegend counts={lootCounts} off={catOff} toggle={flipCat} min={lootMin} setMin={setMin} /> : null;
  const sl = selLoot != null ? loot[selLoot] : undefined;
  // Этаж выбранной точки — словами (на земле не пишем)
  const floorText = (p?: { x: number; y?: number; z: number }) => {
    if (!p || !map || !floorsOf(map.normalizedName)) return '';
    const id = floorAt(p);
    return id ? ' · ' + floorName(map.normalizedName, id) : '';
  };
  const slFloor = floorText(sl);
  const lootBox = sl ? (
    <div className="map-sel loot-sel">
      {sl.kind === 'container' ? (
        <><b>{sl.label}</b> <span className="muted small">· контейнер, в котором часто бывает ценное{slFloor}</span></>
      ) : (
        <>
          <div><b>Здесь может появиться</b> <span className="muted small">· вариантов: {sl.variants}, показаны самые дорогие{slFloor}</span></div>
          <ul className="loot-items">
            {sl.items.map((it) => <li key={it.id}>{it.icon && <img src={it.icon} alt="" width={28} height={28} loading="lazy" />}<span className="grow">{it.name}</span><b>{rub(it.price)}</b></li>)}
          </ul>
        </>
      )}
      <button className="linkbtn small" onClick={() => setSelLoot(null)}>Закрыть</button>
    </div>
  ) : null;

  // Слои справки: боссы, схроны, ключи, мины… Включённые слои помним между визитами
  const [poiOn, setPoiOn] = useState<Record<PoiKind, boolean>>(() => {
    try { const v = JSON.parse(localStorage.getItem('mapPoi') || 'null'); if (v && typeof v === 'object') return v; } catch { /* ignore */ }
    return {} as Record<PoiKind, boolean>;
  });
  // all и none — для слоёв панели «Слои»; «Боссы» включаются своей кнопкой, их не трогаем
  const togglePoi = (k: PoiKind | 'all' | 'none') => setPoiOn((o) => {
    const n = k === 'all' ? Object.fromEntries(POI_KINDS.map((x) => [x, x === 'boss' ? poiEnabled(o, 'boss') : true])) as Record<PoiKind, boolean>
      : k === 'none' ? { boss: poiEnabled(o, 'boss'), un: false } as Record<PoiKind, boolean> : { ...o, [k]: !poiEnabled(o, k) };
    try { localStorage.setItem('mapPoi', JSON.stringify(n)); } catch { /* ignore */ }
    return n;
  });
  const [poiAll, setPoiAll] = useState<Record<string, Poi[]> | null>(null);
  const [poiErr, setPoiErr] = useState('');
  const [selPoi, setSelPoi] = useState<number | null>(null);
  const [poiTry, setPoiTry] = useState(0);
  useEffect(() => {
    if (poiAll) return;
    let alive = true;
    loadPois().then((d) => { if (alive) setPoiAll(d); }).catch((e) => { if (alive) setPoiErr(String(e?.message || e)); });
    return () => { alive = false; };
  }, [poiAll, poiTry]);
  useEffect(() => setSelPoi(null), [map?.id, poiOn]);
  const mapPois = (poiAll && map && poiAll[map.normalizedName]) || NO_LIST;
  const poiCount = useMemo(() => { const c: Partial<Record<PoiKind, number>> = {}; for (const p of mapPois) c[p.kind] = (c[p.kind] || 0) + 1; return c; }, [mapPois]);
  const pois = useMemo(() => mapPois.filter((p) => poiEnabled(poiOn, p.kind)), [mapPois, poiOn]);
  const sp = selPoi != null ? pois[selPoi] : undefined;
  const poiBox = sp ? (
    <div className="map-sel poi-sel">
      <div className="poi-sel-row">
        {sp.icon ? <img src={sp.icon} alt="" width={32} height={32} loading="lazy" /> : <span className={'poi-chip poi-' + sp.kind}>{POI_META[sp.kind].glyph}</span>}
        <div><b>{sp.label}</b><div className="muted small">{POI_META[sp.kind].label}{sp.sub ? ' · ' + sp.sub : ''}{floorText(sp)}</div></div>
      </div>
      {sp.kind === 'boss' && sp.slug && bossPages.has(sp.slug) && <a className="k-link small" href={`#/bosses/${encodeURIComponent(sp.slug)}`}>О боссе →</a>}
      <button className="linkbtn small" onClick={() => setSelPoi(null)}>Закрыть</button>
    </div>
  ) : null;
  // Свои метки на карте (как флажки на бумажной карте): по одной карте, хранятся на устройстве
  const [myAll, updateMy, myState] = useShared<Record<string, { x: number; z: number; n: number }[]>>('mapMyMarks', NO_MARKS);
  const [marking, setMarking] = useState(false);
  const myMarks = (map && myAll[map.normalizedName]) || NO_LIST;
  const addMy = (x: number, z: number) => {
    if (!map) return;
    updateMy((all) => {
      const cur = all[map.normalizedName] || [];
      return { ...all, [map.normalizedName]: [...cur, { x, z, n: (cur[cur.length - 1]?.n || 0) + 1 }].slice(-30) };
    });
  };
  useEffect(() => setMarking(false), [map?.id]);

  const pick = (n: string) => { wanted.current = ''; cur.pick(n); setTrack([]); };

  // Позиция из папки скриншотов. Вместе с ней смотрим в логах (если папка подключена на «Квестах»), какая карта загружена
  const shots = useShotWatch();
  const sender = shots.status === 'watching'; // этот компьютер знает позицию и может её транслировать
  useEffect(() => { initShotWatch(); }, []);
  const lastLoc = useRef('');
  const onShotRef = useRef<(p: Pos) => void>(() => {});
  onShotRef.current = async (p) => {
    const loc = await raidLocation();
    if (loc && loc !== lastLoc.current) {
      lastLoc.current = loc;
      const m = maps.find((x: any) => x.nameId?.toLowerCase() === loc.toLowerCase());
      if (m && m.normalizedName !== map?.normalizedName) { pick(m.normalizedName); setHint(`Игра загрузила карту: ${m.name}`); }
    }
    setTrack((t) => [...t.slice(-19), p]);
  };
  useEffect(() => onShot((p) => onShotRef.current(p)), []);

  const addManual = () => {
    const p = parseScreenshotName(manual.trim());
    if (!p) { setHint('Не нашёл координаты. Вставьте имя скриншота целиком или «x, y, z».'); return; }
    setTrack((t) => [...t.slice(-19), p]); setManual(''); setHint('Позиция отмечена на карте.');
  };

  // Трансляция «ПК → телефон»: ПК шлёт позицию, телефон/сайт с тем же кодом показывает её
  const [liveCode, setLiveCode] = useState(() => {
    const fromUrl = normCode((location.hash.match(/\/live\/([A-Za-z0-9]+)/) || [])[1] || '');
    if (CODE_RE.test(fromUrl)) return fromUrl;
    try {
      return localStorage.getItem('liveCode') || '';
    } catch { return ''; }
  });
  const [liveOn, setLiveOn] = useState(() => /\/live\//.test(location.hash));
  const [liveState, setLiveState] = useState<'on' | 'off' | 'error'>('off');
  const [liveLast, setLiveLast] = useState<number | null>(null);
  const liveConn = useRef<LiveConn | null>(null);
  const onLiveMsg = useRef<(m: LiveMsg) => void>(() => {});
  onLiveMsg.current = (m: LiveMsg) => {
    setLiveLast(m.t);
    const p = msgToPos(m);
    if (m.map !== map?.normalizedName && maps.some((x: any) => x.normalizedName === m.map)) { pick(m.map); setHint('Карта переключилась по трансляции с ПК'); }
    if (p) setTrack((t) => [...t.slice(-19), p]);
  };
  useEffect(() => {
    if (!liveOn || !CODE_RE.test(liveCode)) return;
    try { localStorage.setItem('liveCode', liveCode); } catch { /* ignore */ }
    let alive = true;
    connectLive(liveCode, (m) => onLiveMsg.current(m), (st) => alive && setLiveState(st))
      .then((c) => { if (alive) liveConn.current = c; else c?.close(); });
    return () => { alive = false; liveConn.current?.close(); liveConn.current = null; setLiveState('off'); };
  }, [liveOn, liveCode]);
  // Своего кода ещё нет — придумываем, когда подключили папку
  useEffect(() => { if (sender && !CODE_RE.test(liveCode)) setLiveCode(newCode()); }, [sender, liveCode]);
  // ПК: отправляем каждую новую точку и смену карты
  const lastPt = track[track.length - 1];
  useEffect(() => {
    if (!sender || !liveOn || liveState !== 'on' || !map) return;
    liveConn.current?.send({ map: map.normalizedName, ...(lastPt ? { x: lastPt.x, y: lastPt.y, z: lastPt.z, yaw: lastPt.yaw } : {}), t: Date.now() });
  }, [sender, liveOn, liveState, map?.normalizedName, lastPt]);

  const hasImage = !!map && hasMapImage(map.normalizedName);
  // Числа в ленте — открытые сейчас квесты, как на «Квестах»; пока не посчитаны, чисел нет
  const counts = useMemo(() => (byMap ? pickerCounts(maps.map((m: any) => m.name), byMap) : undefined), [byMap, maps]);
  const [layersOpen, setLayersOpen] = useState(false);
  const extra = extraLayersOn(show, poiOn, poiCount, hasImage);
  const exOn = FACTIONS.filter((f) => show[f]);
  // Какие группы выходов были включены до выключения всех — их и вернём
  const lastEx = useRef<Faction[]>([]);
  const flipExtracts = () => { if (exOn.length) lastEx.current = exOn; setShow((s) => toggleExtracts(s, lastEx.current)); };
  const noBosses = (!hasImage && dim !== '3d') || (!!poiAll && !poiCount.boss);
  const bossOn = poiEnabled(poiOn, 'boss') && !noBosses;
  // Бойцы ООН бывают только в «Сезоне»
  const bosses = (map?.bosses || []).filter((b: any) => getGameMode() === 'pvp-season' || !isUnTroop(b.mob));
  const layerCls = (on: boolean) => (on ? 'chip r3-layer on' : 'chip r3-layer');

  return (
    <section className="ref-page rr-maps ux-maps">
      <PageHeader route="maps" actions={<Tabs label="Рейд на карте" value="maps" items={[{ id: 'raid', label: 'План', href: '#/raid' }, { id: 'maps', label: 'Схема', href: '#/maps' }]} />} />
      <SharedAlert what="Метки на карте" state={myState} />
      {progress.loadError && (
        <div className="alert">Не удалось загрузить прогресс из аккаунта: {progress.loadError}. Пока его нет, открытые сейчас квесты не посчитать.{' '}
          <button className="btn small" onClick={progress.reload}>Повторить</button></div>
      )}
      <State loading={loading || (!map && !error && maps.length > 0)} error={error} onRetry={reload} />
      {map && (
        <>
          <MapPicker maps={maps.map((m: any) => m.name)} selected={map.name} counts={counts} onPick={pick} className="rr-mapsel ux-maps-pick" label="Выбор карты, число — открытые квесты" />
          <div className="map-layout">
            <div className={['map-main', hasImage && 'r3-map-sticky', mapFs && 'r3-map-fs'].filter(Boolean).join(' ')} ref={mapRef}>
              <div className="ux-maps-layers" role="group" aria-label="Что показать на карте">
                <button type="button" className={layerCls(exOn.length > 0)} aria-pressed={exOn.length > 0} onClick={flipExtracts}
                  title={exOn.length ? `Выходы: ${exOn.map((f) => FACTION[f].label).join(', ')}` : 'Показать выходы'}>
                  <span className="ux-maps-dots" aria-hidden="true">{FACTIONS.map((f) => <i key={f} className={show[f] ? '' : 'off'} style={{ background: FACTION[f].color }} />)}</span>Выходы
                </button>
                <button type="button" className={layerCls(show.quests)} aria-pressed={show.quests} onClick={() => setShow((s) => ({ ...s, quests: !s.quests }))}
                  title="Точки заданий: что найти, отметить или заложить">
                  Квесты <b>{onMap ? onMap.length : progress.loadError ? '—' : '…'}</b>
                </button>
                <button type="button" className={layerCls(bossOn)} aria-pressed={bossOn} disabled={noBosses} onClick={() => togglePoi('boss')}
                  title={noBosses ? 'На этой схеме точек боссов нет' : POI_META.boss.hint}>
                  Боссы
                </button>
                <button type="button" className="chip r3-layer ux-maps-more" aria-haspopup="dialog" aria-expanded={layersOpen} onClick={() => setLayersOpen(true)}
                  title="Схроны, ключи, опасные зоны, дорогой лут, свои метки">
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 2L14 5.5L8 9L2 5.5ZM2.5 8.5L8 11.7L13.5 8.5M2.5 11.3L8 14.5L13.5 11.3" /></svg>
                  Слои{extra > 0 && <b><span className="k-sr">, включено дополнительных: </span>{extra}</b>}
                </button>
                <div className="ux-maps-view"><Seg label="Вид карты" items={[['2d', '2D'], ['3d', '3D']]} value={dim} onChange={pickDim} /></div>
              </div>
              {marking && (
                <div className="ux-maps-strip" role="status">
                  <span className="k-grow">Нажимайте на карту, чтобы поставить метку. Стоит меток: {myMarks.length}</span>
                  <button type="button" className="btn" onClick={() => setMarking(false)}>Готово</button>
                </div>
              )}
              {liveOn && !sender && (
                <div className="ux-maps-strip" role="status">
                  {liveState === 'on' ? (liveLast ? 'Позиция приходит с ПК' : 'Связь с ПК есть, ждём скриншот из игры') : liveState === 'error' ? 'Нет связи с ПК' : 'Подключаемся к ПК…'}
                </div>
              )}
              {dim === '3d' ? (
                <Guard3D><Suspense fallback={<div className="map-empty"><span className="spinner" /> Загружаю 3D…</div>}>
                  <Map3D map={map} track={track} show={show} quests={show.quests ? questPoints : []} selected={selTask} onSelect={(id) => chooseTask(id, false)} focus={focus} marks={marks}
                    below={<>{selBox}{lootBox}{poiBox}</>} legend={legend} onFsChange={setMapFs}
                    loot={loot} selLoot={selLoot} onLoot={setSelLoot} pois={pois} selPoi={selPoi} onPoi={setSelPoi} myMarks={myMarks} />
                </Suspense></Guard3D>
              ) : hasImage
                ? <><MapView map={map} track={track} show={show} quests={show.quests ? questPoints : []} selected={selTask} onSelect={(id) => chooseTask(id, false)} focus={focus} marks={marks} below={<>{selBox}{lootBox}{poiBox}</>} onFsChange={setMapFs}
                    loot={loot} selLoot={selLoot} onLoot={setSelLoot}
                    pois={pois} selPoi={selPoi} onPoi={setSelPoi} myMarks={myMarks} onMapClick={marking ? addMy : undefined}
                    floor={floor} onFloor={setFloor} />
                    <MapLegend extracts={map.extracts || []} pois={pois} show={show} quests={show.quests && questPoints.length > 0} poiOn={poiOn} poiCount={poiCount} transit={marks.length > 0}
                      mine={myMarks.length > 0} me={track.length > 0} floors={floorList(map.normalizedName).length > 0} />{legend}</>
                : <>
                    <MapCanvas map={map} track={track} show={show} quests={show.quests ? questPoints : []} selected={selTask} onSelect={(id) => chooseTask(id, false)} />
                    {selBox}
                  </>}
            </div>
            <div className="side">
              {qd.data
                ? <MapQuestList key={map.id} quests={mapQuests} total={onMap ? onMap.length : null} noPoint={noPoint} data={qd.data} selected={selTask} onSelect={(id) => chooseTask(id, true)}
                    scope={questScope} setScope={setScope} done={progress.done} toggle={progress.toggle} canEdit={progress.canEdit} wait={openWait} />
                : <State loading={qd.loading} error={qd.error} onRetry={qd.reload} />}

              {map.extracts?.length > 0 && (
                <Section title={`Выходы: ${map.extracts.length}`}>
                  {hasImage && <p className="k-note">Нажмите на выход, и схема покажет, где он.</p>}
                  {extractGroups(map.extracts, hasImage).map(({ faction: f, list }) => (
                    <div key={f} className="ux-maps-exits">
                      <h4><i style={{ background: FACTION[f].color }} />{FACTION[f].label}: {list.length}</h4>
                      <p className="k-note">{FACTION[f].hint}.</p>
                      <div className="r3-ex-chips">
                        {list.map((e) => e.pt
                          ? <button key={e.name} type="button" className="chip r3-ex" onClick={() => focusExtract(f, e.pt!)}>{e.name}</button>
                          : <span key={e.name} className="chip r3-ex off">{e.name}</span>)}
                      </div>
                    </div>
                  ))}
                </Section>
              )}

              {bosses.length > 0 && (
                <Section title="Боссы" aside="шанс, что босс будет в рейде">
                  <div>
                    {dedupe(bosses).map((b: any) => (
                      <div key={b.name} className="rr-boss-row">
                        <div className="kv">
                          {b.slug && bossPages.has(b.slug) ? <a className="ref-boss-link" href={`#/bosses/${encodeURIComponent(b.slug)}`}>{b.name}</a> : <span>{b.name}</span>}
                          <b className="rr-num">{Math.round(b.chance * 100)}%</b>
                        </div>
                        <span className="rr-meter" aria-hidden="true"><i style={{ width: `${Math.round(b.chance * 100)}%` }} /></span>
                      </div>
                    ))}
                  </div>
                </Section>
              )}

              <Section title={`О карте «${map.name}»`}>
                <dl className="rr-readout">
                  <div><dt>Рейд</dt><dd><b className="rr-num">{map.raidDuration || '—'}</b>{map.raidDuration ? ' мин' : ''}</dd></div>
                  <div><dt>Игроков</dt><dd><b className="rr-num">{map.players || '—'}</b></dd></div>
                </dl>
                {map.description && (
                  <details className="r3-desc" open={descOpen}>
                    <summary>Описание</summary>
                    <p className="k-note">{map.description}</p>
                  </details>
                )}
                <div className="ux-maps-links">
                  {marks.length > 0 && <a className="k-link" href="#/terminal">Как попасть на Терминал</a>}
                  <a className="k-link" href={`https://tarkov.dev/map/${encodeURIComponent(map.normalizedName)}`} target="_blank" rel="noreferrer">Подробная карта на tarkov.dev ↗</a>
                  {wikiUrl(map.name, map.wiki) && <a className="k-link" href={wikiUrl(map.name, map.wiki)} target="_blank" rel="noreferrer">Карта в Wiki ↗</a>}
                </div>
                <details className="r3-desc">
                  <summary>Как читать схему</summary>
                  <ul className="ux-maps-help">
                    <li>Оранжевые булавки показывают точки квестов. Нажмите на булавку, чтобы увидеть, что там сделать.</li>
                    <li>Цветные кружки показывают выходы. Цвета те же, что в списке «Выходы»; двухцветный кружок — выход и для ЧВК, и для Дикого. Белое кольцо — выход, где теперь ООН.</li>
                    <li>Подпись видна, если ей хватает места. Наведите на метку, нажмите на неё или приблизьте карту — подпись появится.</li>
                    <li>Кружок или булавка с числом — несколько точек рядом. Нажмите, чтобы приблизить.</li>
                    <li>Имя и процент у красной метки — босс и шанс, что он будет в рейде.</li>
                    <li>Условия выходов (оплата, рубильник, без рюкзака) есть на подробной карте tarkov.dev.</li>
                    {marks.length > 0 && <li>Фиолетовый ромб показывает зону, откуда можно перейти на карту «Терминал».</li>}
                    <li>Если у карты есть этажи и подвалы, они переключаются списком на самой схеме.</li>
                    {(sender || track.length > 0) && <li>Красная точка показывает вашу последнюю позицию.</li>}
                  </ul>
                </details>
              </Section>

              <WhereAmI open={sender || shots.status === 'prompt' || track.length > 0}>
                <ShotFolder s={shots} />
                <p className="k-note">Можно и вручную: вставьте имя файла скриншота, в нём записаны координаты.</p>
                <div className="toolbar">
                  <input className="search" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="2025-01-08[20-17]_-198.7, 2.5, -73.9_…png" aria-label="Имя файла скриншота или координаты" onKeyDown={(e) => e.key === 'Enter' && addManual()} />
                  <button className="btn" onClick={addManual}>Отметить</button>
                </div>
                {hint && <div className="k-note" role="status">{hint}</div>}
                {track.length > 0 && (
                  <div className="k-row k-sub">
                    <span>Последняя точка: x {track[track.length - 1].x.toFixed(1)}, z {track[track.length - 1].z.toFixed(1)}, высота {track[track.length - 1].y.toFixed(1)}</span>
                    <button className="btn ghost" onClick={() => setTrack([])}>Очистить</button>
                  </div>
                )}
              </WhereAmI>
              <LiveCard sender={sender} code={liveCode} setCode={setLiveCode} on={liveOn} setOn={setLiveOn} state={liveState} last={liveLast} />
            </div>
          </div>
          {layersOpen && (
            <MapLayers mapName={map.name} hasImage={hasImage || dim === '3d'} onCount={extra} show={show} setShow={(k) => setShow((s) => ({ ...s, [k]: !s[k] }))}
              poi={{ on: poiOn, count: poiCount, loading: !poiAll && !poiErr, error: poiErr, retry: () => { setPoiErr(''); setPoiTry((n) => n + 1); }, toggle: togglePoi }}
              loot={{ min: lootMin, setMin, boxes: lootBoxes, setBoxes: setLootBoxes, count: lootAll ? loot.length : null, error: lootErr }}
              marks={{ count: myMarks.length, start: () => { setDim('2d'); setMarking(true); setLayersOpen(false); toMap(); }, clear: () => updateMy((all) => ({ ...all, [map.normalizedName]: [] })) }}
              onNone={() => { togglePoi('none'); setShow((s) => ({ ...s, spawns: false, loot: false })); }}
              onClose={() => setLayersOpen(false)} />
          )}
        </>
      )}
    </section>
  );
}

function dedupe(bosses: any[]) {
  const m = new Map<string, { chance: number; slug?: string }>();
  for (const b of bosses) {
    const n = b.name; if (!n) continue;
    const prev = m.get(n);
    m.set(n, { chance: Math.max(prev?.chance || 0, b.spawnChance || 0), slug: prev?.slug || b.normalizedName });
  }
  return [...m].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.chance - a.chance);
}

/** «Где я?»: свёрнута, пока не подключена папка скриншотов и нет точек */
function WhereAmI({ open, children }: { open: boolean; children: React.ReactNode }) {
  // open — только чтобы раскрыть карточку, когда появилась точка; сворачивает её лишь сам пользователь
  // (при смене карты точки сбрасываются, но карточка с подсказкой остаётся открытой)
  const [isOpen, setIsOpen] = useState(open);
  useEffect(() => { if (open) setIsOpen(true); }, [open]);
  return (
    <details className="card ref-whereami" open={isOpen} onToggle={(e) => setIsOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary><b>Где я на карте?</b> <span className="muted small">по скриншоту из игры</span></summary>
      {children}
    </details>
  );
}

function MapCanvas({ map, track, show, quests = [], selected, onSelect }: { map: any; track: Pos[]; show: Record<string, boolean>; quests?: QuestPin[]; selected?: string | null; onSelect?: (id: string | null) => void }) {
  const [view, setView] = useState<View>(() => loadView(map.id));
  useEffect(() => setView(loadView(map.id)), [map.id]);
  const save = (v: View) => { setView(v); try { localStorage.setItem('view:' + map.id, JSON.stringify(v)); } catch { /* ignore */ } };

  const extracts = (map.extracts || []).filter((e: any) => e.position && show[e.faction] !== false);
  const spawns = show.spawns ? (map.spawns || []).filter((s: any) => s.position) : [];
  const pts = [...(map.extracts || []), ...(map.spawns || [])].map((p: any) => p.position).filter(Boolean).concat(track).concat(quests.map((q) => ({ x: q.x, y: 0, z: q.z })) as any);

  if (pts.length === 0) {
    return <div className="map-empty">Координаты для этой карты пока недоступны в API. Откройте подробную карту по ссылке в разделе «О карте».</div>;
  }

  // Игровые координаты: x и z — горизонталь, y — высота
  const tr = (x: number, z: number): [number, number] => {
    let u = view.flip ? -x : x, v = -z; // север вверх
    for (let i = 0; i < view.rot / 90; i++) [u, v] = [-v, u];
    return [u, v];
  };
  const proj = pts.map((p: any) => tr(p.x, p.z));
  const minU = Math.min(...proj.map((p) => p[0])), maxU = Math.max(...proj.map((p) => p[0]));
  const minV = Math.min(...proj.map((p) => p[1])), maxV = Math.max(...proj.map((p) => p[1]));
  const pad = 40, W = 800, H = 600;
  const scale = Math.min((W - pad * 2) / Math.max(1, maxU - minU), (H - pad * 2) / Math.max(1, maxV - minV));
  const S = (x: number, z: number) => {
    const [u, v] = tr(x, z);
    return [pad + (u - minU) * scale + ((W - pad * 2) - (maxU - minU) * scale) / 2, pad + (v - minV) * scale + ((H - pad * 2) - (maxV - minV) * scale) / 2];
  };
  const last = track[track.length - 1];

  return (
    <div className="map-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="map-svg" role="img" aria-label={`Схема карты ${map.name}`}>
        <defs>
          <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="rgba(255,255,255,.05)" /></pattern>
        </defs>
        <rect width={W} height={H} fill="url(#grid)" />
        {spawns.map((s: any, i: number) => { const [x, y] = S(s.position.x, s.position.z); return <circle key={'s' + i} cx={x} cy={y} r={3} fill="#888" opacity={0.6} />; })}
        {extracts.map((e: any, i: number) => {
          const [x, y] = S(e.position.x, e.position.z);
          const c = FACTION[e.faction]?.color || '#ccc';
          return (
            <g key={'e' + i}>
              <circle cx={x} cy={y} r={7} fill={c} stroke="#0f1110" strokeWidth={2} />
              <text x={x > W * 0.7 ? x - 10 : x + 10} y={y + 4} textAnchor={x > W * 0.7 ? 'end' : 'start'} className="map-label">{e.name}</text>
            </g>
          );
        })}
        {quests.map((q, i) => { const [x, y] = S(q.x, q.z); return <PinMark key={'q' + i} q={q} x={x} y={y} u={1} selected={selected} onSelect={onSelect} />; })}
        {track.length > 1 && (
          <polyline fill="none" stroke="#d9573b" strokeOpacity={0.5} strokeDasharray="4 4" strokeWidth={2}
            points={track.map((p) => S(p.x, p.z).join(',')).join(' ')} />
        )}
        {last && (() => {
          const [x, y] = S(last.x, last.z);
          let arrow = null;
          if (last.yaw != null) {
            const [ax, ay] = S(last.x + Math.sin(last.yaw) * 30, last.z + Math.cos(last.yaw) * 30);
            const dx = ax - x, dy = ay - y, len = Math.hypot(dx, dy) || 1;
            arrow = <line x1={x} y1={y} x2={x + dx / len * 26} y2={y + dy / len * 26} stroke="#d9573b" strokeWidth={4} strokeLinecap="round" />;
          }
          return <g>{arrow}<circle cx={x} cy={y} r={14} fill="#d9573b" opacity={0.25}><animate attributeName="r" values="10;20;10" dur="2s" repeatCount="indefinite" /></circle><circle cx={x} cy={y} r={7} fill="#d9573b" stroke="#fff" strokeWidth={2} /></g>;
        })()}
      </svg>
      <div className="map-tools">
        <button className="btn ghost small" onClick={() => save({ ...view, rot: (view.rot + 90) % 360 })} title="Повернуть">⟳ 90°</button>
        <button className="btn ghost small" onClick={() => save({ ...view, flip: !view.flip })} title="Отразить">⇋ Отразить</button>
      </div>
      <div className="muted small">Схема построена по игровым координатам. Если ориентация не совпадает с привычной картой — поверните или отразите её, настройка запомнится.</div>
    </div>
  );
}

/** Подключение папки скриншотов: точка на карте ставится сама */
function ShotFolder({ s }: { s: ShotState }) {
  const logs = useLogWatch();
  if (s.status === 'unsupported') return <p className="k-note">Чтобы точка появлялась сама, откройте сайт на компьютере в Chrome или Edge: там можно подключить папку скриншотов.</p>;
  return (
    <>
      {s.status === 'watching' ? (
        <>
          <p className="k-note"><span className="badge ok">подключено</span> Папка «{s.folder}». Нажмите <kbd>PrtSc</kbd> в рейде, и точка появится сама. Не закрывайте эту вкладку.</p>
          {logs.status !== 'watching' && <p className="k-note">Чтобы карта тоже переключалась сама, подключите папку Logs в <a className="link" href="#/quests">«Квестах»</a>.</p>}
        </>
      ) : s.status === 'prompt' ? <p className="k-note">Браузер просит ещё раз разрешить чтение папки «{s.folder}».</p>
        : <p className="k-note">Подключите папку «Документы\Escape from Tarkov\Screenshots», и ваша точка будет появляться на карте сама. Сайт читает только имена файлов.</p>}
      {s.error && <div className="bad small" role="alert">{s.error}</div>}
      <div className="toolbar">
        {s.status === 'prompt' && <button className="btn primary" onClick={resumeShots}>Разрешить</button>}
        <button className={s.status === 'off' || s.status === 'lost' ? 'btn primary' : 'btn ghost'} onClick={pickShots}>{s.status === 'off' ? 'Подключить папку' : 'Сменить папку'}</button>
        {(s.status === 'watching' || s.status === 'prompt') && <button className="btn ghost" onClick={stopShots}>Отключить</button>}
      </div>
    </>
  );
}

/** Сколько квестов списка видно сразу */
const SHORT = 8;

function MapQuestList({ quests, total, noPoint, data, selected, onSelect, scope, setScope, done, toggle, canEdit, wait }: {
  quests: { task: QuestTask; objs: QuestTask['objectives'] }[]; total: number | null; noPoint: { id: string; name: string; trader: string }[]; data: any; selected: string | null; onSelect: (id: string | null) => void;
  scope: 'current' | 'all'; setScope: (v: 'current' | 'all') => void; done: Record<string, boolean>; toggle: (id: string) => void; canEdit: boolean;
  wait: { loading: boolean; error: string | null; noMarks: boolean };
}) {
  const waiting = (scope === 'current' || total === null) && (wait.loading || !!wait.error || wait.noMarks);
  // Длинный список не прокручивается внутри страницы: первые восемь, остальное по кнопке.
  // Квест выбрали булавкой на схеме, а он ниже — раскрываем весь список
  const [all, setAll] = useState(false);
  const cut = !all && quests.length > SHORT + 2 && !quests.slice(SHORT).some((q) => q.task.id === selected);
  return (
    <Section title={`Квесты на карте: ${total ?? '…'}${total ? ` · на схеме ${quests.length}` : ''}`}>
      <Seg label="Какие квесты показать" items={[['current', 'Открытые сейчас'], ['all', 'Все']]} value={scope} onChange={setScope} />
      {waiting && (wait.noMarks && scope === 'current' ? <p className="k-note">Прогресс не загрузился. Все квесты карты покажет кнопка «Все».</p> : <State loading={wait.loading} error={wait.error} />)}
      {quests.length === 0 && !waiting && <p className="k-note">{total ? 'Точек этих квестов на схеме нет.' : scope === 'current' ? 'Открытых сейчас квестов на этой карте нет. Все квесты карты покажет кнопка «Все».' : 'Квестов на этой карте нет.'}</p>}
      {quests.length > 0 && <p className="k-note">Нажмите на квест, и схема покажет его точки.</p>}
      {noPoint.length > 0 && (
        <details className="r3-desc" key={scope} open={noPoint.length <= 3 || quests.length === 0}>
          <summary>Без точки на схеме: {noPoint.length}</summary>
          <div className="ux-maps-nopoint">
            {noPoint.map((t) => <a key={t.id} className="k-link" href="#/quests" onClick={() => showQuest(t.name, t.trader)}>{t.name}</a>)}
          </div>
        </details>
      )}
      <div className="ux-maps-quests">
        {(cut ? quests.slice(0, SHORT) : quests).map(({ task, objs }) => {
          const on = selected === task.id;
          const here = new Set(objs.map((o) => o.id));
          const keys = objs.flatMap((o) => o.keys);
          const plant = objs.flatMap((o) => o.plant);
          const markers = objs.map((o) => o.marker).filter(Boolean) as string[];
          return (
            <div key={task.id} id={'mq-' + task.id} className={`mq ${on ? 'on' : ''} ${done[task.id] ? 'done' : ''}`}>
              <button type="button" className="mq-head" aria-expanded={on} onClick={() => onSelect(on ? null : task.id)}>
                <i className="q-pin" />
                <span className="k-grow"><b>{task.name}</b><small>{task.trader}{task.loyalty > 1 ? `, лояльность ${task.loyalty}` : ''}{task.minPlayerLevel > 1 ? `, с ${task.minPlayerLevel} уровня` : ''}</small></span>
              </button>
              {on && (
                <div className="mq-body">
                  <ol>
                    {task.objectives.filter((o) => !o.optional).map((o) => (
                      <li key={o.id} className={here.has(o.id) ? 'here' : ''}>
                        <span className="obj-ico"><ObjIcon type={o.type} size={14} /></span>{o.description}{o.count && o.count > 1 ? ` (×${o.count})` : ''}
                        {here.has(o.id) && <span className="badge ll">на этой карте</span>}
                      </li>
                    ))}
                  </ol>
                  {(keys.length > 0 || markers.length > 0 || plant.length > 0) && (
                    <div className="mq-items">
                      {keys.map((alts, i) => <Need key={'k' + i} id={alts[0]} data={data} note={alts.length > 1 ? `или ещё ${alts.length - 1} вар.` : 'ключ'} />)}
                      {markers.map((id, i) => <Need key={'m' + i} id={id} data={data} note="маркер" />)}
                      {plant.map((id, i) => <Need key={'p' + i} id={id} data={data} note="заложить" />)}
                    </div>
                  )}
                  <div className="mq-actions">
                    <label><input type="checkbox" checked={!!done[task.id]} disabled={!canEdit} onChange={() => toggle(task.id)} /> Выполнено</label>
                    {wikiUrl(task.name, task.wikiLink) && <a className="k-link" href={wikiUrl(task.name, task.wikiLink)} target="_blank" rel="noreferrer">Гайд в Wiki ↗</a>}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {cut && <button type="button" className="btn ghost" onClick={() => setAll(true)}>Показать ещё {quests.length - SHORT}</button>}
    </Section>
  );
}

function Need({ id, data, note }: { id: string; data: any; note: string }) {
  const it = data.items[id];
  return (
    <div className="need" title={it?.name}>
      <Img src={it?.icon} alt="" size={32} />
      <div className="small"><div>{it?.shortName || it?.name || id}</div><div className="muted">{note}{it?.price ? `, ${rub(it.price)}` : ''}</div></div>
    </div>
  );
}

/** Карточка трансляции: на ПК — «показывать на телефоне», на сайте/телефоне — «смотреть с ПК» */
function LiveCard({ sender, code, setCode, on, setOn, state, last }: {
  sender: boolean; code: string; setCode: (c: string) => void; on: boolean; setOn: (v: boolean) => void; state: 'on' | 'off' | 'error'; last: number | null;
}) {
  const [draft, setDraft] = useState(code);
  const link = `${location.origin}${location.pathname}#/maps/live/${code}`;
  const status = !on ? null
    : state === 'on' ? <span className="badge ok">подключено</span>
    : state === 'error' ? <span className="badge warn">нет связи</span>
    : <span className="badge">подключение…</span>;
  if (sender) return (
    <div className="card live-card">
      <h3>Карта на телефоне {status}</h3>
      <p className="small">Откройте на телефоне сайт → «Карты» → «Смотреть с ПК» и введите код. Точка и карта будут меняться вместе с вашими скриншотами в игре.</p>
      <div className="live-code" aria-label="Код связи">{code}</div>
      <div className="toolbar">
        <button className={on ? 'btn' : 'btn primary'} onClick={() => setOn(!on)}>{on ? 'Остановить' : 'Начать трансляцию'}</button>
        <button className="btn ghost small" onClick={() => navigator.clipboard?.writeText(link)}>Скопировать ссылку</button>
        <button className="btn ghost small" onClick={() => { setOn(false); setCode(newCode()); }}>Новый код</button>
      </div>
      <p className="muted small">Код можно дать тиммейту — он тоже увидит, где вы. Смените код, чтобы закрыть доступ.</p>
    </div>
  );
  const ok = CODE_RE.test(normCode(draft));
  return (
    <details className="card live-card" open={on}>
      <summary><b>Смотреть с ПК</b> <span className="muted small">позиция в реальном времени</span> {status}</summary>
      <p className="small">На компьютере откройте этот сайт в Chrome или Edge → «Карты» → «Где я на карте?», подключите папку скриншотов и нажмите «Начать трансляцию». Введите здесь код с экрана компьютера.</p>
      <div className="toolbar">
        <input className="search live-input" value={draft} maxLength={8} placeholder="Код, например K7MQ2X" aria-label="Код связи"
          onChange={(e) => setDraft(normCode(e.target.value))} onKeyDown={(e) => e.key === 'Enter' && ok && (setCode(normCode(draft)), setOn(true))} />
        {on
          ? <button className="btn" onClick={() => setOn(false)}>Отключиться</button>
          : <button className="btn primary" disabled={!ok} onClick={() => { setCode(normCode(draft)); setOn(true); }}>Подключиться</button>}
      </div>
      {on && <p className="muted small">{last ? `Последняя точка: ${new Date(last).toLocaleTimeString('ru-RU')}` : 'Ждём скриншот из игры — нажмите PrtSc в рейде.'}</p>}
    </details>
  );
}
