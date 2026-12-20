// «Рейд» — план на рейд по одной карте: мои квесты, что взяли тиммейты, шаги сюжета, что взять с собой,
// боссы и выходы. Логика отбора — в raidPlan.ts (с тестами), здесь только отрисовка.
import { useMemo, useState, type ReactNode } from 'react';
import { useData, State, Img } from '../ui';
import { wikiUrl } from '../wiki';
import { getGameMode, loadMaps, loadTasks, type Task } from '../api';
import { useProgress, useTeam } from '../progress';
import { availabilityFor, forFaction } from '../questAvail';
import { readRaids, locName } from '../logimport';
import { loadQuestData } from '../questdata';
import { extractGroups, type ExtractFaction } from '../raid';
import { useSession, useStored } from '../storage';
import {
  RAID_MAP_KEY, bossRows, canonMap, decodePick, defaultMap, encodePick, giveList, lastRaid, mapChoices,
  myQuests, pct, raidKit, splitObjectives, storySteps, teamQuests,
} from '../raidPlan';
import PageHeader, { plural } from '../components/PageHeader';
import RefEmpty from '../components/RefEmpty';
import { toast } from '../components/Toast';
import { CheckIcon } from '../icons';

const FACTION: Record<ExtractFaction, string> = { pmc: 'ЧВК', shared: 'Общие', scav: 'Дикий' };

export default function Raid() {
  const mode = getGameMode();
  const tasksD = useData(loadTasks);
  const mapsD = useData(loadMaps);
  // Ключи, маркеры и закладки — из данных «Обзора»; грузятся дольше, секция появится, когда будут готовы
  const qd = useData(loadQuestData);
  const progress = useProgress(mode);
  const done = progress.done;
  const a = progress.auth;
  const team = useTeam(mode, progress.source === 'account', a.userId, a.name, a.avatar, done);
  // Фракция — общая с «Квестами»: квесты другой фракции не показываем
  const [faction] = useStored('questsFaction', '');
  const [rawPick, setRawPick] = useSession(RAID_MAP_KEY, '');

  const maps = mapsD.data?.maps || [];
  const choices = useMemo(() => mapChoices(maps.map((m) => m.name)), [maps]);
  const last = useMemo(() => {
    const r = lastRaid(readRaids(mode));
    return r ? { map: locName(r.map), t: r.t } : null;
  }, [mode]);
  const map = defaultMap(choices, last, decodePick(rawPick));
  const pick = (m: string) => setRawPick(encodePick({ map: m, at: Date.now() }));

  // Карта и её варианты (ночной Завод, Эпицентр 21+): id — для целей из questdata, основная — для боссов и выходов
  const variants = useMemo(() => maps.filter((m) => canonMap(m.name) === map), [maps, map]);
  const base = variants.find((m) => m.name === map) || variants[0];
  const mapIds = useMemo(() => new Set(variants.map((m) => m.id)), [variants]);

  const all = tasksD.data?.tasks || [];
  const tasks = useMemo(() => forFaction(all, faction), [all, faction]);
  const avail = useMemo(() => availabilityFor(tasks, done), [tasks, done]);
  const mine = useMemo(() => myQuests(tasks, avail, map), [tasks, avail, map]);

  const meMarks = useMemo(() => new Set(Object.keys(done).filter((k) => done[k])), [done]);
  const mates = team.team.filter((t) => !t.me);
  const teamOn = progress.source === 'account' && mates.length > 0;
  const shared = useMemo(() => (teamOn ? teamQuests(all, map, meMarks, team.team) : []), [teamOn, all, map, meMarks, team.team]);

  const story = useMemo(() => storySteps(done, map), [done, map]);

  const mineTasks = useMemo(() => mine.map((q) => q.task), [mine]);
  const kit = useMemo(() => {
    if (!qd.data) return null;
    const ids = new Set(mineTasks.map((t) => t.id));
    return raidKit(qd.data.tasks.filter((t) => ids.has(t.id)), mapIds, done);
  }, [qd.data, mineTasks, mapIds, done]);
  const give = useMemo(() => giveList(mineTasks, done), [mineTasks, done]);

  const bosses = useMemo(() => bossRows(base?.bosses || []), [base]);
  const bossPages = useMemo(() => new Set((mapsD.data?.bosses || []).map((b) => b.normalizedName)), [mapsD.data]);
  const extracts = useMemo(() => extractGroups(base?.extracts, false), [base]);

  // id цели → id карт (из questdata), чтобы показывать только цели этой карты
  const objMaps = useMemo(() => {
    if (!qd.data) return null;
    const m: Record<string, string[]> = {};
    for (const t of qd.data.tasks) for (const o of t.objectives) m[o.id] = o.maps;
    return m;
  }, [qd.data]);
  const kitCount = (kit ? kit.keys.length + kit.items.length : 0) + give.length;
  // Сводка по карте: число и подпись; «взять» считается, когда загрузились данные «Обзора»
  const kitBusy = !qd.data && qd.loading && mine.length > 0;
  const brief: { n: number | string; label: string }[] = [
    { n: mine.length, label: plural(mine.length, ['квест', 'квеста', 'квестов']) },
    { n: kitBusy ? '…' : kitCount, label: 'взять с собой' },
    { n: story.length, label: plural(story.length, ['шаг сюжета', 'шага сюжета', 'шагов сюжета']) },
    { n: bosses.length, label: plural(bosses.length, ['босс', 'босса', 'боссов']) },
  ];
  const fromLogs = !!last && canonMap(last.map) === map;

  const markDone = (t: Task) => {
    const { undo } = progress.setMarksUndoable({ [t.id]: true });
    toast(`Выполнен: ${t.name}`, undo ? { undo } : {});
  };

  const loading = (!tasksD.data && tasksD.loading) || (!mapsD.data && mapsD.loading);
  const error = tasksD.error || mapsD.error;
  const ready = !!tasksD.data && !!mapsD.data && !!map;
  const nothingToDo = ready && !mine.length && !story.length && !shared.length;

  return (
    <section className="rp">
      <PageHeader route="raid" sub="Выберите карту — всё, что нужно на ней: квесты, команда, сюжет, снаряжение, боссы и выходы." />

      {choices.length > 0 && (
        <div className="chips rp-maps" role="group" aria-label="Карта рейда">
          {choices.map((m) => (
            <button key={m} className={m === map ? 'chip on' : 'chip'} aria-pressed={m === map} onClick={() => pick(m)}>{m}</button>
          ))}
        </div>
      )}
      {ready && (
        <div className="card rp-brief" key={map} aria-label="Сводка по карте">
          <div className="rp-brief-head">
            <span className="small muted">План на рейд</span>
            <h2 className="rp-brief-map">{map}</h2>
            {fromLogs && <span className="r6-stamp rp-brief-stamp" title="Карта последнего рейда по логам игры">из логов игры</span>}
          </div>
          <dl className="rp-brief-cells">
            {brief.map((c) => (
              <div key={c.label} className={c.n === 0 ? 'rp-cell rp-cell-zero' : 'rp-cell'}>
                <dt>{c.label}</dt><dd className="r6-num">{c.n}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {progress.loadError && (
        <div className="alert">Не удалось загрузить прогресс из аккаунта: {progress.loadError}. Список квестов может быть неточным.
          <button className="btn small" onClick={progress.reload}>Повторить</button></div>
      )}
      <State loading={loading} error={error} />

      {ready && (
        <div className="rp-grid">
          <div className="rp-main">
          {nothingToDo && (
            <div className="card rp-empty">
              <RefEmpty icon={<CheckIcon />} text={`На карте «${map}» у вас сейчас нет открытых квестов и шагов сюжета`}
                hint="Можно спокойно лутаться или помочь друзьям. Ниже — боссы и выходы этой карты; другие задания — на странице «Квесты»." />
            </div>
          )}

          {mine.length > 0 && (
            <Kit key={map} kit={kit} give={give} items={qd.data?.items} busy={qd.loading} failed={!!qd.error} />
          )}

          {mine.length > 0 && (
            <Section title="Мои квесты здесь" count={mine.length} extra={
              <span className="muted small">взято {mine.filter((q) => q.taken).length}</span>
            }>
              <ul className="rp-list rp-quests r6-reveal">
                {mine.map(({ task: t, taken }) => (
                  <QuestRow key={t.id} t={t} taken={taken} done={done} canEdit={progress.canEdit} onDone={() => markDone(t)}
                    onToggle={progress.toggle} split={splitObjectives(t.objectives, objMaps, mapIds)} mapName={base?.name || map} />
                ))}
              </ul>
              <p className="muted small rp-note">Раскройте квест, чтобы отметить цели этой карты. «Взят в игре» — в карточке квеста на странице <a className="link" href="#/quests">Квесты</a>.</p>
            </Section>
          )}

          {teamOn && (
            <Section title="Команда" count={shared.length} empty="Тиммейты не взяли квестов на этой карте (или ещё не импортировали логи).">
              <ul className="rp-list">
                {shared.map((q) => (
                  <li key={q.task.id} className={q.withMe ? 'rp-team rp-with' : 'rp-team'}>
                    <div><b>{q.task.name}</b> <span className="muted small">· {q.task.trader}</span>
                      {q.withMe && <span className="badge ok rp-together">можно вместе</span>}</div>
                    <div className="muted small">Взял(и): {q.mates.join(', ')}{q.withMe ? ' и вы' : ''}</div>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {story.length > 0 && (
            <Section title="Сюжет" count={story.length}>
              <ul className="rp-list rp-steps">
                {story.map((s) => (
                  <li key={s.key} className="rp-step">
                    <div className="muted small">{s.chapter} · шаг {s.index + 1}</div>
                    <div>{s.text}</div>
                  </li>
                ))}
              </ul>
              <a className="link small" href="#/story">Все главы и отметки — в «Сюжете» →</a>
            </Section>
          )}
          </div>
          <div className="rp-side">
          <Section title="Боссы" count={bosses.length} empty="На этой карте боссов нет.">
            <ul className="rp-list rp-bosses">
              {bosses.map((b) => (
                <li key={b.name} className="rp-boss">
                  <div className="rp-row">
                    <span className="grow">{bossPages.has(b.slug) ? <a href={`#/bosses/${encodeURIComponent(b.slug)}`}>{b.name}</a> : b.name}</span>
                    <b className="r6-num" title="Шанс появления в рейде">{pct(b.chance)}</b>
                  </div>
                  <span className="rp-meter" aria-hidden="true"><i style={{ width: pct(b.chance) }} /></span>
                  {b.places.length > 0 && <div className="muted small">Где: {b.places.map((p) => `${p.name}${p.chance > 0 && p.chance < 1 ? ` (${pct(p.chance)})` : ''}`).join(', ')}</div>}
                  {b.escorts.length > 0 && <div className="muted small">Охрана: {b.escorts.map((e) => `${e.name}${e.count > 1 ? ` ×${e.count}` : ''}`).join(', ')}</div>}
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Выходы" count={extracts.reduce((n, g) => n + g.list.length, 0)} empty="Данных о выходах для этой карты нет.">
            {extracts.map((g) => (
              <div key={g.faction} className={`rp-ex rp-ex-${g.faction}`}>
                <div className="small rp-ex-title"><b>{FACTION[g.faction]}</b> <span className="muted">{g.list.length}</span></div>
                <div className="chips rp-ex-chips">{g.list.map((e) => <span key={e.name} className="chip rp-ex-chip"><i aria-hidden="true" />{e.name}</span>)}</div>
              </div>
            ))}
            <MapLink name={base?.name || map} label="Схема карты →" />
          </Section>
          </div>
        </div>
      )}
    </section>
  );
}

/** Квест одной строкой (галочка, название, торговец, «N целей здесь»); по клику — цели этой карты и ссылки */
function QuestRow({ t, taken, done, canEdit, onDone, onToggle, split, mapName }: {
  t: Task; taken: boolean; done: Record<string, boolean | undefined>; canEdit: boolean; onDone: () => void; onToggle: (key: string) => void;
  split: { here: Task['objectives']; other: number }; mapName: string;
}) {
  const [open, setOpen] = useState(false);
  const qDone = !!done[t.id];
  // Цель отмечена своей галочкой или квестом целиком (как на «Квестах»: у выполненного квеста цели неактивны)
  const objOn = (id: string) => qDone || !!done['o:' + id];
  const left = split.here.filter((o) => !objOn(o.id)).length;
  const wiki = wikiUrl(t.name, t.wikiLink);
  return (
    <li className={open ? 'rp-quest open' : 'rp-quest'}>
      <div className="rp-qhead">
        <label className="rp-check" title="Отметить выполненным">
          <input type="checkbox" className="pg-check" checked={qDone} disabled={!canEdit || qDone} onChange={onDone} aria-label={`Выполнен: ${t.name}`} />
        </label>
        <button className="rp-qbtn" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span className="rp-qname" data-meta={`${t.trader} · ${left} ${plural(left, ['цель', 'цели', 'целей'])} здесь`}>{t.name}</span>
          {taken && <span className="badge open">взят</span>}
          {t.kappaRequired && <span className="badge">Каппа</span>}
          <span className="muted small rp-qmeta">{t.trader} · {left} {plural(left, ['цель', 'цели', 'целей'])} здесь</span>
          <span className="rp-qarrow" aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div className="rp-qbody">
          <ul className="small rp-objs">
            {split.here.map((o) => (
              <li key={o.id} className={objOn(o.id) ? 'rp-obj rp-done' : 'rp-obj'}>
                <label className="rp-item">
                  <input type="checkbox" className="rp-pack" checked={objOn(o.id)} disabled={!canEdit || qDone}
                    onChange={() => onToggle('o:' + o.id)} aria-label={`Цель выполнена: ${o.description}`} />
                  <span className="grow">{o.description}{o.optional ? <span className="muted"> (необязательно)</span> : null}
                    {o.give?.fir ? <span className="badge fir" title="Только найденное в рейде">FiR</span> : null}</span>
                </label>
              </li>
            ))}
            {split.other > 0 && <li className="muted">+ ещё {split.other} {plural(split.other, ['цель', 'цели', 'целей'])} на других картах</li>}
          </ul>
          <div className="rp-acts">
            <MapLink name={mapName} task={t.id} />
            {wiki && <a className="btn ghost small" href={wiki} target="_blank" rel="noreferrer">Wiki ↗</a>}
          </div>
        </div>
      )}
    </li>
  );
}

/** Сворачиваемая секция; пустая — одной строкой */
function Section({ title, count, extra, empty, children }: { title: string; count: number; extra?: ReactNode; empty?: string; children: ReactNode }) {
  if (!count) return empty ? <div className="card rp-sec rp-sec-empty small"><b>{title}</b> <span className="muted">· {empty}</span></div> : null;
  return (
    <details className="card rp-sec" open>
      <summary><b>{title}</b> <span className="muted small">· {count}</span>{extra ? <> · {extra}</> : null}</summary>
      {children}
    </details>
  );
}

type ItemRef = { name: string; icon?: string };
function Kit({ kit, give, items, busy, failed }: {
  kit: ReturnType<typeof raidKit> | null; give: ReturnType<typeof giveList>; items?: Record<string, ItemRef>; busy: boolean; failed: boolean;
}) {
  const name = (id: string) => items?.[id]?.name || id;
  const count = (kit ? kit.keys.length + kit.items.length : 0) + give.length;
  // Галочки «уже в рюкзаке» — только на время сборки: не сохраняются, сбрасываются при смене карты (key у Kit)
  const [packed, setPacked] = useState<Set<string>>(() => new Set());
  const toggle = (k: string) => setPacked((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const pack = (k: string, label: string) => (
    <input type="checkbox" className="rp-pack" checked={packed.has(k)} onChange={() => toggle(k)} aria-label={`Взял: ${label}`} />
  );
  if (!kit && busy) return <div className="card rp-sec rp-sec-empty small"><b>Взять с собой</b> <span className="muted">· считаем…</span></div>;
  if (!count) return <div className="card rp-sec rp-sec-empty small"><b>Взять с собой</b> <span className="muted">· {failed ? 'данные о предметах не загрузились' : 'для этих квестов ничего особенного не нужно'}</span></div>;
  return (
    <Section title="Взять с собой" count={count} extra={<span className="muted small">в рюкзаке <b className="r6-num">{packed.size}</b> из {count}</span>}>
      {kit && kit.keys.length > 0 && (
        <>
          <h4 className="rp-h">Ключи</h4>
          {kit.keys.map((k) => (
            <label key={k.id} className={packed.has('k' + k.id) ? 'rp-item rp-packed' : 'rp-item'}>
              {pack('k' + k.id, name(k.id))}
              <Img src={items?.[k.id]?.icon} alt="" size={32} />
              <div className="grow">
                <div>{name(k.id)}</div>
                {k.alts.length > 0 && <div className="muted small">или: {k.alts.map(name).join(', ')}</div>}
                <div className="muted small">{k.tasks.join(', ')}</div>
              </div>
            </label>
          ))}
        </>
      )}
      {kit && kit.items.length > 0 && (
        <>
          <h4 className="rp-h">Заложить и отметить</h4>
          {kit.items.map((x) => (
            <label key={x.kind + x.id} className={packed.has(x.kind + x.id) ? 'rp-item rp-packed' : 'rp-item'}>
              {pack(x.kind + x.id, name(x.id))}
              <Img src={items?.[x.id]?.icon} alt="" size={32} />
              <div className="grow">
                <div>{name(x.id)}{x.n > 1 ? <b> ×{x.n}</b> : null} <span className="muted small">· {x.kind === 'marker' ? 'маркер' : 'заложить'}</span></div>
                <div className="muted small">{x.tasks.join(', ')}</div>
              </div>
            </label>
          ))}
        </>
      )}
      {give.length > 0 && (
        <>
          <h4 className="rp-h">Сдать торговцу</h4>
          <ul className="small rp-objs rp-give">
            {give.map((g) => (
              <li key={g.key}>
                <label className={packed.has('g' + g.key) ? 'rp-item rp-packed' : 'rp-item'}>
                {pack('g' + g.key, g.text)}
                <span className="grow">{g.text}{g.fir ? <span className="badge fir" title="Только найденное в рейде — ищите в этом рейде">FiR</span> : null}
                <span className="muted"> · {g.task}</span></span>
                </label>
              </li>
            ))}
          </ul>
          <p className="muted small rp-note">FiR — только найденное в рейде: купленное не подойдёт, ищите на карте.</p>
        </>
      )}
      <p className="muted small rp-note">Галочки — чтобы собраться перед рейдом, они не сохраняются.</p>
    </Section>
  );
}

/** «На карте →»: вкладка «Карты» найдёт карту по названию и выделит квест (как ссылка на «Квестах») */
function MapLink({ name, task, label = 'На карте →' }: { name: string; task?: string; label?: string }) {
  const go = () => {
    try {
      localStorage.setItem('mapByName', name);
      if (task) localStorage.setItem('mapTask', task); else localStorage.removeItem('mapTask');
    } catch { /* ignore */ }
  };
  return <a className="btn ghost small" href="#/maps" onClick={go}>{label}</a>;
}
