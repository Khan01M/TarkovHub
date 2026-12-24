import { useMemo, useRef, useState } from 'react';
import { Img } from '../../ui';
import { rub } from '../../api';
import type { QuestData, QuestTask } from '../../questdata';
import { useChipInView } from '../../currentMap';
import { canonMap, questMaps } from '../../mapQuests';
import type { CurTask } from './shared';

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

export default function RaidItems({ data, current, done, chosen, pick, bare }: {
  data: QuestData; current: CurTask[]; done: Record<string, boolean>; chosen: string; pick: (map: string) => void;
  /** Заголовок уже есть снаружи (свёрнутая строка «Рейда») */
  bare?: boolean;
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
        {!bare && <h3>Что взять в рейд</h3>}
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
