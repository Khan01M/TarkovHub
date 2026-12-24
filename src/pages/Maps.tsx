import { useEffect, useMemo, useRef, useState } from 'react';
import { useData, State } from '../ui';
import { wikiUrl } from '../wiki';
import { loadMaps, loadTasks, getGameMode } from '../api';
import { useProgress } from '../progress';
import { loadQuestData, useOpenTaskIds, QuestTask } from '../questdata';
import { Img } from '../ui';
import { rub } from '../api';
import { desktop, parseScreenshotName, Pos } from '../position';
import { loadPois, POI_META, POI_KINDS, type Poi, type PoiKind } from '../mapLayers';
import { connectLive, msgToPos, newCode, normCode, CODE_RE, type LiveConn, type LiveMsg } from '../livePos';
import MapView, { hasMapImage, type MapMark } from '../components/MapView';
import { loadLoot, LootPoint } from '../loot';
import { loadTerminalTransits } from '../terminal';
import { PinMark, QuestPin } from '../components/Pin';
import { ObjIcon } from '../icons';
import PageHeader from '../components/PageHeader';
import { extractGroups } from '../raid';
import { takeMapLink, useChipInView, useCurrentMap } from '../currentMap';
import { canonMap, pointsOn, questMaps, questsOnMap } from '../mapQuests';
import { floorOf, floorName, floorSpread, floorsOf } from '../mapFloors';
import { useShared } from '../storage';
import SharedAlert from '../components/SharedAlert';

const NO_MARKS = {};

const FACTION: Record<string, { label: string; color: string; hint: string }> = {
  pmc: { label: 'ЧВК', color: '#5fbf6a', hint: 'Только для ЧВК. Какие из них открыты, зависит от точки появления' },
  scav: { label: 'Дикий', color: '#d9b84a', hint: 'Только для Дикого' },
  shared: { label: 'Общий', color: '#4fa3d9', hint: 'Для ЧВК и Дикого. Часто с условием: заплатить, снять рюкзак, включить рубильник' },
};

// Та же ширина, что в styles.css (@media max-width: 860px): там карта и список — в одну колонку
const ONE_COLUMN = '(max-width: 860px)';
const PHONE = '(max-width: 640px)';
const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

type View = { rot: number; flip: boolean };
const loadView = (id: string): View => { try { return JSON.parse(localStorage.getItem('view:' + id) || '') || { rot: 0, flip: false }; } catch { return { rot: 0, flip: false }; } };

export default function Maps() {
  const { data, error, loading, reload } = useData(loadMaps);
  const mapRef = useRef<HTMLDivElement>(null);
  const maps = useMemo(() => (data?.maps || []).filter((m: any) => m.name).sort((a: any, b: any) => a.name.localeCompare(b.name, 'ru')), [data]);
  // Карта общая с «Рейдом» и «Обзором»
  const cur = useCurrentMap<any>(maps, getGameMode());
  const map = cur.map;
  const mapsRef = useRef<HTMLDivElement>(null);
  useChipInView(mapsRef, map?.id || '');
  // Переход по ссылке «На карте →»: карта и квест, который выделить
  const pendingTask = useRef<{ map: string; task: string } | null>(null);
  useEffect(() => {
    const link = takeMapLink<any>(maps);
    if (link) { pick(link.map.normalizedName); pendingTask.current = link.task ? { map: link.map.id, task: link.task } : null; }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maps]);
  // Боссы, у которых есть страница в «Боссах» (там тот же список data.bosses) — только на них ставим ссылку
  const bossPages = useMemo(() => new Set((data?.bosses || []).map((b) => b.normalizedName)), [data]);

  // Слой квестов: точки текущих заданий на этой карте
  const qd = useData(loadQuestData);
  const progress = useProgress(getGameMode());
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

  // Текущие — те же «открытые сейчас», что на странице «Квесты»
  const open = useOpenTaskIds(progress.done);
  const openIds = open.ids;
  // Пока текущие не посчитаны — загрузка или ошибка вместо «текущих квестов нет»
  const openWait = { loading: open.loading || progress.loading, error: open.error || (progress.loadError && `прогресс не загрузился: ${progress.loadError}`) || null, retry: progress.loadError ? progress.reload : undefined };
  // Квесты этой карты — то же правило и число, что в «Рейде», «Квестах» и на «Обзоре»
  const tasksD = useData(loadTasks);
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
    return (onMap || []).filter((t) => !has.has(t.id)).map((t) => t.name).sort((a, b) => a.localeCompare(b, 'ru'));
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
      <b>{selQuest.task.name}</b> <span className="muted small">· {selQuest.task.trader} · точек на карте: {selPts.length}</span>
      {spread.some((f) => f.id) && (
        <div className="map-sel-floors" role="group" aria-label="Этажи точек квеста">
          <span className="muted small">{spread.length === 1 ? 'Точки:' : 'Точки по этажам:'}</span>
          {spread.map((f) => (
            <button key={f.id || 'g'} type="button" className={'chip' + (floor === f.id ? ' on' : '')} aria-pressed={floor === f.id} onClick={() => setFloor(f.id)}
              title={'Показать на карте: ' + f.name}>
              {f.name}{spread.length > 1 || f.n > 1 ? ` · ${f.n}` : ''}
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
  const [show, setShow] = useState({ pmc: true, scav: true, shared: true, spawns: false, quests: true, loot: false });
  // Дорогой лут: точки возможного спавна (не текущий рейд). Порог цены и контейнеры
  const [lootMin, setLootMin] = useState(() => { try { return Number(localStorage.getItem('lootMin')) || 300_000; } catch { return 300_000; } });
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
  const loot = useMemo(() => {
    if (!show.loot || !lootAll || !map) return [];
    return (lootAll[map.normalizedName] || []).filter((p) => (p.kind === 'container' ? lootBoxes : p.value >= lootMin));
  }, [show.loot, lootAll, map, lootMin, lootBoxes]);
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
    return { boss: true } as Record<PoiKind, boolean>;
  });
  const togglePoi = (k: PoiKind | 'all' | 'none') => setPoiOn((o) => {
    const n = k === 'all' ? Object.fromEntries(POI_KINDS.map((x) => [x, true])) as Record<PoiKind, boolean>
      : k === 'none' ? {} as Record<PoiKind, boolean> : { ...o, [k]: !o[k] };
    try { localStorage.setItem('mapPoi', JSON.stringify(n)); } catch { /* ignore */ }
    return n;
  });
  const [poiAll, setPoiAll] = useState<Record<string, Poi[]> | null>(null);
  const [poiErr, setPoiErr] = useState('');
  const [selPoi, setSelPoi] = useState<number | null>(null);
  const anyPoi = POI_KINDS.some((k) => poiOn[k]);
  useEffect(() => {
    if (poiAll) return;
    let alive = true;
    loadPois().then((d) => { if (alive) setPoiAll(d); }).catch((e) => { if (alive) setPoiErr(String(e?.message || e)); });
    return () => { alive = false; };
  }, [poiAll]);
  useEffect(() => setSelPoi(null), [map?.id, poiOn]);
  const mapPois = (poiAll && map && poiAll[map.normalizedName]) || [];
  const poiCount = useMemo(() => { const c: Partial<Record<PoiKind, number>> = {}; for (const p of mapPois) c[p.kind] = (c[p.kind] || 0) + 1; return c; }, [mapPois]);
  const pois = useMemo(() => mapPois.filter((p) => poiOn[p.kind]), [mapPois, poiOn]);
  const sp = selPoi != null ? pois[selPoi] : undefined;
  const poiBox = sp ? (
    <div className="map-sel poi-sel">
      <div className="poi-sel-row">
        {sp.icon ? <img src={sp.icon} alt="" width={32} height={32} loading="lazy" /> : <span className={'poi-chip poi-' + sp.kind}>{POI_META[sp.kind].glyph}</span>}
        <div><b>{sp.label}</b><div className="muted small">{POI_META[sp.kind].label}{sp.sub ? ' · ' + sp.sub : ''}{floorText(sp)}</div></div>
      </div>
      <button className="linkbtn small" onClick={() => setSelPoi(null)}>Закрыть</button>
    </div>
  ) : null;
  // Свои метки на карте (как флажки на бумажной карте): по одной карте, хранятся на устройстве
  const [myAll, updateMy, myState] = useShared<Record<string, { x: number; z: number; n: number }[]>>('mapMyMarks', NO_MARKS);
  const [marking, setMarking] = useState(false);
  const myMarks = (map && myAll[map.normalizedName]) || [];
  const addMy = (x: number, z: number) => {
    if (!map) return;
    updateMy((all) => {
      const cur = all[map.normalizedName] || [];
      return { ...all, [map.normalizedName]: [...cur, { x, z, n: (cur[cur.length - 1]?.n || 0) + 1 }].slice(-30) };
    });
  };
  useEffect(() => setMarking(false), [map?.id]);

  const pick = (n: string) => { cur.pick(n); setTrack([]); };

  // Интеграция с игрой (только в версии для ПК)
  useEffect(() => {
    if (!desktop) return;
    const off1 = desktop.onPosition((p) => setTrack((t) => [...t.slice(-19), p]));
    const off2 = desktop.onMapDetected?.((nameId) => {
      const m = maps.find((x: any) => x.nameId?.toLowerCase() === nameId.toLowerCase());
      if (m) { pick(m.normalizedName); setHint(`Игра загрузила карту: ${m.name}`); }
    });
    return () => { off1?.(); off2?.(); };
  }, [maps]);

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
      const c = localStorage.getItem('liveCode') || (desktop ? newCode() : '');
      if (c) localStorage.setItem('liveCode', c);
      return c;
    } catch { return desktop ? newCode() : ''; }
  });
  const [liveOn, setLiveOn] = useState(() => !desktop && /\/live\//.test(location.hash));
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
  // ПК: отправляем каждую новую точку и смену карты
  const lastPt = track[track.length - 1];
  useEffect(() => {
    if (!desktop || !liveOn || liveState !== 'on' || !map) return;
    liveConn.current?.send({ map: map.normalizedName, ...(lastPt ? { x: lastPt.x, y: lastPt.y, z: lastPt.z, yaw: lastPt.yaw } : {}), t: Date.now() });
  }, [liveOn, liveState, map?.normalizedName, lastPt]);

  return (
    <section className="ref-page rr-maps">
      <PageHeader route="maps" title="Карты локаций" sub="Выходы, точки квестов и боссы. Цвет выхода показывает, кому он доступен." />
      <SharedAlert what="Метки на карте" state={myState} />
      <State loading={loading} error={error} onRetry={reload} />
      {map && (
        <>
          <div className="chips rr-mapsel" ref={mapsRef} role="group" aria-label="Выбор карты">
            {maps.map((m: any) => <button key={m.id} className={m.id === map.id ? 'chip on' : 'chip'} aria-pressed={m.id === map.id} onClick={() => pick(m.normalizedName)}>{m.name}</button>)}
          </div>
          <div className="map-layout">
            <div className={['card map-main rr-screen', hasMapImage(map.normalizedName) && 'r3-map-sticky', mapFs && 'r3-map-fs'].filter(Boolean).join(' ')} ref={mapRef}>
              <div className="rr-map-head" key={'head-' + map.id}>
                <h2 className="rr-map-name">{map.name}</h2>
                <dl className="rr-readout">
                  <div><dt>Рейд</dt><dd><b className="rr-num">{map.raidDuration || '—'}</b>{map.raidDuration ? ' мин' : ''}</dd></div>
                  <div><dt>Игроков</dt><dd><b className="rr-num">{map.players || '—'}</b></dd></div>
                  <div><dt>Выходов</dt><dd><b className="rr-num">{(map.extracts || []).length}</b></dd></div>
                </dl>
              </div>
              <div className="legend r3-layers" role="group" aria-label="Что показать на карте">
                <span className="muted small">Слои:</span>
                {(['pmc', 'shared', 'scav'] as const).map((f) => (
                  <button key={f} type="button" className={show[f] ? 'chip r3-layer on' : 'chip r3-layer'} aria-pressed={show[f]} aria-label={`Выходы: ${FACTION[f].label}`}
                    title={`Выходы: ${FACTION[f].label}. ${FACTION[f].hint}`} onClick={() => setShow((s) => ({ ...s, [f]: !s[f] }))}>
                    <i style={{ background: FACTION[f].color }} />{FACTION[f].label}
                  </button>
                ))}
                <button type="button" className={show.spawns ? 'chip r3-layer on' : 'chip r3-layer'} aria-pressed={show.spawns}
                  title="Точки появления: где появляются игроки в начале рейда" onClick={() => setShow((s) => ({ ...s, spawns: !s.spawns }))}>
                  <i style={{ background: '#888' }} />Появление
                </button>
                <button type="button" className={show.quests ? 'chip r3-layer on' : 'chip r3-layer'} aria-pressed={show.quests}
                  title="Точки заданий: что найти, отметить или заложить" onClick={() => setShow((s) => ({ ...s, quests: !s.quests }))}>
                  <i className="q-pin" />Квесты <b>{onMap ? onMap.length : '…'}</b>
                </button>
                {hasMapImage(map.normalizedName) && (
                  <button type="button" className={show.loot ? 'chip r3-layer on' : 'chip r3-layer'} aria-pressed={show.loot}
                    title="Где может появиться дорогой лут (по данным tarkov.dev). Это не текущий рейд" onClick={() => setShow((s) => ({ ...s, loot: !s.loot }))}>
                    <i className="loot-key" />Дорогой лут{show.loot && lootAll ? <b>{loot.length}</b> : null}
                  </button>
                )}
                {POI_KINDS.filter((k) => poiCount[k]).map((k) => (
                  <button key={k} type="button" className={poiOn[k] ? 'chip r3-layer on' : 'chip r3-layer'} aria-pressed={!!poiOn[k]}
                    title={POI_META[k].hint} onClick={() => togglePoi(k)}>
                    <span className={'poi-chip poi-' + k} aria-hidden="true">{POI_META[k].glyph}</span>{POI_META[k].label} <b>{poiCount[k]}</b>
                  </button>
                ))}
                {!poiAll && !poiErr && <span className="muted small"><span className="spinner" /> Слои…</span>}
                {poiErr && <span className="bad small">Слои не загрузились</span>}
                {poiAll && <>
                  <button type="button" className="chip r3-layer ghost" onClick={() => togglePoi('all')} title="Показать все слои справки">Все</button>
                  {anyPoi && <button type="button" className="chip r3-layer ghost" onClick={() => togglePoi('none')} title="Скрыть слои справки">Скрыть</button>}
                </>}
                {hasMapImage(map.normalizedName) && (
                  <button type="button" className={marking ? 'chip r3-layer on' : 'chip r3-layer'} aria-pressed={marking}
                    title="Нажимайте на карту, чтобы ставить свои метки (видны только вам)" onClick={() => setMarking(!marking)}>
                    <span className="poi-chip my" aria-hidden="true">●</span>{marking ? 'Ставлю метки…' : 'Мои метки'}{myMarks.length ? <b>{myMarks.length}</b> : null}
                  </button>
                )}
                {myMarks.length > 0 && <button type="button" className="chip r3-layer ghost" onClick={() => map && updateMy((all) => ({ ...all, [map.normalizedName]: [] }))}>Очистить метки</button>}
                {(desktop || track.length > 0) && <span className="r3-layer-static small" title="Последняя отмеченная позиция"><i className="me" /> Вы</span>}
                {marks.length > 0 && <a className="r3-layer-static small link" href="#/terminal" title="Зона, откуда можно перейти на карту «Терминал»"><i className="tm-mark" /> Терминал</a>}
              </div>
              {show.loot && hasMapImage(map.normalizedName) && (
                <div className="loot-ctl small" role="group" aria-label="Дорогой лут">
                  <span className="muted">Дороже:</span>
                  {[100_000, 300_000, 1_000_000].map((v) => (
                    <button key={v} type="button" className={lootMin === v ? 'chip on' : 'chip'} aria-pressed={lootMin === v} onClick={() => setMin(v)}>{v >= 1e6 ? '1 млн' : v / 1000 + ' тыс.'}</button>
                  ))}
                  <button type="button" className={lootBoxes ? 'chip on' : 'chip'} aria-pressed={lootBoxes} onClick={() => setLootBoxes(!lootBoxes)} title="Сейфы, оружейные ящики, ящики техснабжения, медукладки, системные блоки">
                    <i className="loot-key box" />Сейфы и ящики
                  </button>
                  {!lootAll && !lootErr && <span className="muted"><span className="spinner" /> Загружаю точки…</span>}
                  {lootErr && <span className="bad">Не удалось загрузить: {lootErr}</span>}
                  <span className="muted loot-note">Где лут <b>может</b> появиться по данным tarkov.dev — не то, что лежит в вашем рейде. Высоту (этажи) точки не учитывают.</span>
                </div>
              )}
              {hasMapImage(map.normalizedName)
                ? <MapView map={map} track={track} show={show} quests={show.quests ? questPoints : []} selected={selTask} onSelect={(id) => chooseTask(id, false)} focus={focus} marks={marks} below={<>{selBox}{lootBox}{poiBox}</>} onFsChange={setMapFs}
                    loot={loot} selLoot={selLoot} onLoot={setSelLoot}
                    pois={pois} selPoi={selPoi} onPoi={setSelPoi} myMarks={myMarks} onMapClick={marking ? addMy : undefined}
                    floor={floor} onFloor={setFloor} />
                : <>
                    <MapCanvas map={map} track={track} show={show} quests={show.quests ? questPoints : []} selected={selTask} onSelect={(id) => chooseTask(id, false)} />
                    {selBox}
                  </>}
              <details className="ref-legend ref-map-help">
                <summary>Как читать карту</summary>
                <ul>
                  {(['pmc', 'scav', 'shared'] as const).map((f) => (
                    <li key={f}><i className="ref-dot" style={{ background: FACTION[f].color }} /><b>Выходы: {FACTION[f].label}</b> — {FACTION[f].hint[0].toLowerCase() + FACTION[f].hint.slice(1)}.</li>
                  ))}
                  <li>Условия выходов (оплата, рубильник, без рюкзака) — на <a className="ref-boss-link" href={`https://tarkov.dev/map/${encodeURIComponent(map.normalizedName)}`} target="_blank" rel="noreferrer">подробной карте tarkov.dev ↗</a>.</li>
                  <li><i className="q-pin" /> Булавки — точки квестов. Нажмите на булавку, чтобы увидеть, что там нужно сделать.</li>
                  <li>Если у карты есть этажи и подвалы — они переключаются списком «Уровень земли» у карты.</li>
                </ul>
              </details>
            </div>
            <div className="side">
              {show.quests && qd.data && (
                <MapQuestList quests={mapQuests} total={onMap ? onMap.length : null} noPoint={noPoint} data={qd.data} selected={selTask} onSelect={(id) => chooseTask(id, true)}
                  scope={questScope} setScope={setScope} done={progress.done} toggle={progress.toggle} canEdit={progress.canEdit} wait={openWait} />
              )}
              <div className="card rr-intel" key={'intel-' + map.id}>
                <h3>О локации</h3>
                {map.description && (
                  <details className="r3-desc" open={descOpen}>
                    <summary className="small">Описание локации</summary>
                    <p className="muted small">{map.description}</p>
                  </details>
                )}
                {map.bosses?.length > 0 && (
                  <>
                    <h4>Боссы</h4>
                    <div className="muted small">Процент — шанс, что босс будет в рейде.</div>
                    {dedupe(map.bosses).map((b: any, i: number) => (
                      <div key={b.name} className="rr-boss-row" style={{ '--i': Math.min(i, 8) } as React.CSSProperties}>
                        <div className="kv">
                          {b.slug && bossPages.has(b.slug) ? <a className="ref-boss-link" href={`#/bosses/${encodeURIComponent(b.slug)}`}>{b.name}</a> : <span>{b.name}</span>}
                          <b className="rr-num">{Math.round(b.chance * 100)}%</b>
                        </div>
                        <span className="rr-meter" aria-hidden="true"><i style={{ width: `${Math.round(b.chance * 100)}%` }} /></span>
                      </div>
                    ))}
                  </>
                )}
                <div className="links">
                  <a className="link" href={`https://tarkov.dev/map/${encodeURIComponent(map.normalizedName)}`} target="_blank" rel="noreferrer">Подробная интерактивная карта ↗</a>
                  {wikiUrl(map.name, map.wiki) && <a className="link" href={wikiUrl(map.name, map.wiki)} target="_blank" rel="noreferrer">Wiki ↗</a>}
                </div>
              </div>

              {map.extracts?.length > 0 && (
                <div className="card r3-extracts rr-extracts" key={'ex-' + map.id}>
                  <h3>Выходы</h3>
                  {hasMapImage(map.normalizedName) && <p className="muted small">Нажмите на выход — карта покажет, где он.</p>}
                  {extractGroups(map.extracts, hasMapImage(map.normalizedName)).map(({ faction: f, list }) => (
                    <div key={f} className="r3-ex-group">
                      <h4 style={{ color: FACTION[f].color }} title={FACTION[f].hint}>{FACTION[f].label} ({list.length})</h4>
                      <div className="r3-ex-chips">
                        {list.map((e) => e.pt
                          ? <button key={e.name} type="button" className="chip r3-ex" style={{ '--i': Math.min(list.indexOf(e), 12) } as React.CSSProperties} onClick={() => focusExtract(f, e.pt!)} title="Показать на карте">
                              <i style={{ background: FACTION[f].color }} />{e.name}
                            </button>
                          : <span key={e.name} className="chip r3-ex off"><i style={{ background: FACTION[f].color }} />{e.name}</span>)}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <WhereAmI open={!!desktop || track.length > 0}>
                {desktop ? (
                  <p className="small">Сделайте скриншот в игре (клавиша <kbd>PrtSc</kbd>) — точка появится на карте автоматически. Карта переключается сама при загрузке рейда, если указана папка игры в настройках.</p>
                ) : (
                  <p className="small">В версии для ПК позиция определяется сама по скриншотам. Здесь можно вставить имя файла скриншота из папки «Документы\Escape from Tarkov\Screenshots» — в нём записаны координаты.</p>
                )}
                <div className="toolbar">
                  <input className="search" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="2025-01-08[20-17]_-198.7, 2.5, -73.9_…png" aria-label="Имя файла скриншота или координаты" onKeyDown={(e) => e.key === 'Enter' && addManual()} />
                  <button className="btn" onClick={addManual}>Отметить</button>
                </div>
                {hint && <div className="muted small">{hint}</div>}
                {track.length > 0 && (
                  <div className="small">
                    Последняя точка: x {track[track.length - 1].x.toFixed(1)}, z {track[track.length - 1].z.toFixed(1)}, высота {track[track.length - 1].y.toFixed(1)}
                    <button className="btn ghost small" onClick={() => setTrack([])}>Очистить</button>
                  </div>
                )}
                {desktop && <DesktopSettings />}
              </WhereAmI>
              <LiveCard code={liveCode} setCode={setLiveCode} on={liveOn} setOn={setLiveOn} state={liveState} last={liveLast} />
            </div>
          </div>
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

/** «Где я?»: в ПК-версии — открытая карточка; на сайте и телефоне — свёрнута, это нужно редко */
function WhereAmI({ open, children }: { open: boolean; children: React.ReactNode }) {
  // open — только чтобы раскрыть карточку, когда появилась точка; сворачивает её лишь сам пользователь
  // (при смене карты точки сбрасываются, но карточка с подсказкой остаётся открытой)
  const [isOpen, setIsOpen] = useState(open);
  useEffect(() => { if (open) setIsOpen(true); }, [open]);
  if (desktop) return <div className="card"><h3>Где я? <span className="badge ok">связь с игрой</span></h3>{children}</div>;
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
    return <div className="map-empty">Координаты для этой карты пока недоступны в API. Используйте подробную карту по ссылке справа.</div>;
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

function DesktopSettings() {
  const [dir, setDir] = useState('');
  useEffect(() => { desktop?.getScreenshotsDir().then(setDir); }, []);
  return (
    <div className="small settings">
      <div className="muted">Папка скриншотов: {dir || '—'}</div>
      <button className="btn ghost small" onClick={async () => { const d = await desktop?.chooseScreenshotsDir(); if (d) setDir(d); }}>Изменить папку…</button>
      <GameDirSetting />
    </div>
  );
}

function GameDirSetting() {
  const api: any = desktop;
  const [dir, setDir] = useState('');
  useEffect(() => { api?.getGameDir?.().then((d: string) => setDir(d || '')); }, []);
  if (!api?.getGameDir) return null;
  return (
    <>
      <div className="muted">Папка игры (для автоопределения карты): {dir || 'не найдена'}</div>
      <button className="btn ghost small" onClick={async () => { const d = await api.chooseGameDir(); if (d) setDir(d); }}>Указать папку игры…</button>
    </>
  );
}

function MapQuestList({ quests, total, noPoint, data, selected, onSelect, scope, setScope, done, toggle, canEdit, wait }: {
  quests: { task: QuestTask; objs: QuestTask['objectives'] }[]; total: number | null; noPoint: string[]; data: any; selected: string | null; onSelect: (id: string | null) => void;
  scope: 'current' | 'all'; setScope: (v: 'current' | 'all') => void; done: Record<string, boolean>; toggle: (id: string) => void; canEdit: boolean;
  wait: { loading: boolean; error: string | null; retry?: () => void };
}) {
  const waiting = (scope === 'current' || total === null) && (wait.loading || !!wait.error);
  return (
    <div className="card map-quests">
      <div className="ov-head">
        <h3>Квесты на карте: {total ?? '…'}{total ? ` · на схеме ${quests.length}` : ''}</h3>
        <div className="mode small-mode">
          <button className={scope === 'current' ? 'on' : ''} onClick={() => setScope('current')}>Текущие</button>
          <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>Все</button>
        </div>
      </div>
      <p className="muted small">Нажмите на квест — карта покажет его точки. Нажмите на булавку на карте — откроется квест здесь.</p>
      {waiting && <State loading={wait.loading} error={wait.error} onRetry={wait.retry} />}
      {quests.length === 0 && !waiting && <div className="muted small">{total ? 'Точек этих квестов на схеме нет.' : scope === 'current' ? 'Текущих квестов на этой карте нет. Переключитесь на «Все».' : 'Квестов на этой карте нет.'}</div>}
      {noPoint.length > 0 && (
        <details className="r3-desc small" key={scope} open={noPoint.length <= 8}>
          <summary>Без точки на схеме: {noPoint.length}</summary>
          {noPoint.join(', ')}
        </details>
      )}
      <div className="mq-list">
        {quests.map(({ task, objs }) => {
          const on = selected === task.id;
          const here = new Set(objs.map((o) => o.id));
          const keys = objs.flatMap((o) => o.keys);
          const plant = objs.flatMap((o) => o.plant);
          const markers = objs.map((o) => o.marker).filter(Boolean) as string[];
          return (
            <div key={task.id} id={'mq-' + task.id} className={`mq ${on ? 'on' : ''} ${done[task.id] ? 'done' : ''}`}>
              <button className="mq-head" onClick={() => onSelect(on ? null : task.id)}>
                <i className="q-pin" />
                <span className="grow"><b>{task.name}</b><span className="muted small"> · {task.trader}{task.loyalty > 1 ? ` ЛЛ${task.loyalty}` : ''} · ур. {task.minPlayerLevel}</span></span>
                <span className="muted small">{objs.reduce((n, o) => n + o.points.filter((p) => p.map).length, 0) ? '📍' : ''}</span>
              </button>
              {on && (
                <div className="mq-body">
                  <div className="small muted">Что сделать:</div>
                  <ol className="small">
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
                    <label className="small"><input type="checkbox" checked={!!done[task.id]} disabled={!canEdit} onChange={() => toggle(task.id)} /> Выполнено</label>
                    {wikiUrl(task.name, task.wikiLink) && <a className="link small" href={wikiUrl(task.name, task.wikiLink)} target="_blank" rel="noreferrer">Гайд в Wiki ↗</a>}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Need({ id, data, note }: { id: string; data: any; note: string }) {
  const it = data.items[id];
  return (
    <div className="need" title={it?.name}>
      <Img src={it?.icon} alt="" size={32} />
      <div className="small"><div>{it?.shortName || it?.name || id}</div><div className="muted">{note}{it?.price ? ` · ${rub(it.price)}` : ''}</div></div>
    </div>
  );
}

/** Карточка трансляции: на ПК — «показывать на телефоне», на сайте/телефоне — «смотреть с ПК» */
function LiveCard({ code, setCode, on, setOn, state, last }: {
  code: string; setCode: (c: string) => void; on: boolean; setOn: (v: boolean) => void; state: 'on' | 'off' | 'error'; last: number | null;
}) {
  const [draft, setDraft] = useState(code);
  const link = `${location.origin}${location.pathname}#/maps/live/${code}`;
  const status = !on ? null
    : state === 'on' ? <span className="badge ok">подключено</span>
    : state === 'error' ? <span className="badge warn">нет связи</span>
    : <span className="badge">подключение…</span>;
  if (desktop) return (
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
      <p className="small">Запустите Tarkov Hub для ПК, откройте «Карты» и нажмите «Начать трансляцию». Введите здесь код с экрана ПК.</p>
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
