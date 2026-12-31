// «Рейд» — план на рейд по одной карте: мои квесты, что взяли тиммейты, шаги сюжета, что взять с собой,
// боссы и выходы; ниже свёрнуто — сюжет, команда и «что взять по всем квестам». Логика отбора — в raidPlan.ts (с тестами), здесь только отрисовка.
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useData, State, Img } from '../ui';
import { wikiUrl } from '../wiki';
import { loadMaps, loadTasks, type Task } from '../api';
import { useTeam } from '../progress';
import { availabilityFor, forFaction } from '../questAvail';
import { canonMap, questMaps } from '../mapQuests';
import { ANY_MAP } from '../questFilters';
import { locName } from '../logimport';
import { extractGroups, type ExtractFaction } from '../raid';
import { K, useStored } from '../storage';
import {
  bossRows, giveList, mapChoices, myQuests, pct, raidKit, splitObjectives, storySteps, teamQuests,
} from '../raidPlan';
import PageHeader, { plural } from '../components/PageHeader';
import { toast } from '../components/Toast';
import MapPicker from '../components/MapPicker';
import TeamPlan from '../components/TeamPlan';
import RaidItems from '../components/now/RaidItems';
import { useNow } from '../components/now/useNow';
import { Fold, Section, Tabs } from '../components/kit';

const FACTION: Record<ExtractFaction, string> = { pmc: 'ЧВК', shared: 'Общие', scav: 'Дикий' };

const ANCHORS = [
  { id: 'raid-take', label: 'Взять' },
  { id: 'raid-quests', label: 'Квесты' },
  { id: 'raid-bosses', label: 'Боссы' },
  { id: 'raid-exits', label: 'Выходы' },
] as const;
const VIEWS = [{ id: 'plan', label: 'План', href: '#/raid' }, { id: 'map', label: 'Схема', href: '#/maps' }];

export default function Raid() {
  // Данные, отметки и выбранная карта — те же, что у блоков «что сейчас»: числа по картам считаются одним правилом
  const { mode, data: qd, loading: qdLoading, error: qdError, progress, open, openIds, current, cur, mapRows } = useNow();
  const tasksD = useData(loadTasks);
  const mapsD = useData(loadMaps);
  const done = progress.done;
  const a = progress.auth;
  const team = useTeam(mode, progress.source === 'account', a.userId, a.name, a.avatar, done);
  // Фракция — общая с «Квестами»: квесты другой фракции не показываем
  const [faction] = useStored('questsFaction', '');

  const maps = mapsD.data?.maps || [];
  const choices = useMemo(() => mapChoices(maps.map((m) => m.name)), [maps]);
  // Вариант карты (ночной Завод) здесь — основная карта
  const map = cur.name;
  const counts = useMemo(() => (openIds && tasksD.data && !progress.loadError
    ? Object.fromEntries([...choices.map((m) => [m, 0]), ...mapRows.map((r) => [r.name, r.tasks])]) as Record<string, number>
    : undefined), [openIds, tasksD.data, choices, mapRows, progress.loadError]);

  // Карта и её варианты (ночной Завод, Эпицентр 21+): id — для целей из questdata, основная — для боссов и выходов
  const variants = useMemo(() => maps.filter((m) => canonMap(m.name) === map), [maps, map]);
  const base = variants.find((m) => m.name === map) || variants[0];
  const mapIds = useMemo(() => new Set(variants.map((m) => m.id)), [variants]);

  const all = tasksD.data?.tasks || [];
  const tasks = useMemo(() => forFaction(all, faction), [all, faction]);
  const avail = useMemo(() => availabilityFor(tasks, done), [tasks, done]);
  const mine = useMemo(() => myQuests(tasks, avail, map), [tasks, avail, map]);

  // Открытые квесты без привязки к карте: в числа карт не входят, но делать их можно в любом рейде
  const anyCount = useMemo(() => tasks.filter((t) => avail[t.id]?.state === 'open' && !questMaps(t).length).length, [tasks, avail]);

  const meMarks = useMemo(() => new Set(Object.keys(done).filter((k) => done[k])), [done]);
  const mates = team.team.filter((t) => !t.me);
  const teamOn = progress.source === 'account' && mates.length > 0 && !progress.loading && !progress.loadError;
  const shared = useMemo(() => (teamOn ? teamQuests(all, map, meMarks, team.team) : []), [teamOn, all, map, meMarks, team.team]);

  const story = useMemo(() => storySteps(done, map), [done, map]);

  const mineTasks = useMemo(() => mine.map((q) => q.task), [mine]);
  const kit = useMemo(() => {
    if (!qd) return null;
    const ids = new Set(mineTasks.map((t) => t.id));
    return raidKit(qd.tasks.filter((t) => ids.has(t.id)), mapIds, done);
  }, [qd, mineTasks, mapIds, done]);
  const give = useMemo(() => giveList(mineTasks, done), [mineTasks, done]);

  const bosses = useMemo(() => bossRows(base?.bosses || []), [base]);
  const bossPages = useMemo(() => new Set((mapsD.data?.bosses || []).map((b) => b.normalizedName)), [mapsD.data]);
  const extracts = useMemo(() => extractGroups(base?.extracts, false), [base]);
  const exitCount = extracts.reduce((n, g) => n + g.list.length, 0);

  // id цели → id карт (из questdata), чтобы показывать только цели этой карты
  const objMaps = useMemo(() => {
    if (!qd) return null;
    const m: Record<string, string[]> = {};
    for (const t of qd.tasks) for (const o of t.objectives) m[o.id] = o.maps;
    return m;
  }, [qd]);
  const kitCount = (kit ? kit.keys.length + kit.items.length : 0) + give.length;
  const fromLogs = !!cur.raid && canonMap(locName(cur.raid.map)) === map;

  const markDone = (t: Task) => {
    const { undo } = progress.setMarksUndoable({ [t.id]: true });
    toast(`Выполнен: ${t.name}`, undo ? { undo } : {});
  };

  const loading = (!tasksD.data && tasksD.loading) || (!mapsD.data && mapsD.loading);
  const error = tasksD.error || mapsD.error;
  // Карта не выбрана — ждём подсчёта квестов, чтобы страница не перескакивала с карты на карту
  const settled = cur.chosen || !!progress.loadError || !!open.error || (!progress.loading && !!openIds);
  const ready = !!tasksD.data && !!mapsD.data && !!map && settled;
  // Без прогресса план вышел бы как для новичка: оставляем только то, что от него не зависит
  const plan = !progress.loadError;
  // Куда идти, если здесь пусто: карта с наибольшим числом открытых квестов
  const best = mapRows.find((r) => r.name !== map);
  const anchorCounts = [!qd && qdLoading && mine.length > 0 ? '…' : kitCount, mine.length, bosses.length, exitCount];

  return (
    <section className="rp ux-raid">
      <PageHeader route="raid" sub="План на одну карту: что взять и что сделать." />

      <Tabs items={VIEWS} value="plan" label="Вид карты" />
      <MapPicker className="rp-maps" maps={choices} selected={settled ? map : ''} counts={counts} onPick={cur.pick} />
      {ready && !cur.chosen && (
        <p className="ux-raid-hint">{counts?.[map] ? 'Показана карта, где у вас больше всего открытых квестов. Другую выберите на ленте: число — квесты на ней.' : 'Карта ещё не выбрана. Нажмите нужную на ленте: число — открытые квесты на ней.'}</p>
      )}
      {ready && fromLogs && <p className="ux-raid-hint">«{map}» — карта вашего последнего рейда по логам игры.</p>}

      {progress.loadError && (
        <div className="alert">Не удалось загрузить прогресс из аккаунта: {progress.loadError}. Без него план был бы неверным, поэтому ниже только боссы и выходы.
          <button className="btn small" onClick={progress.reload}>Повторить</button></div>
      )}
      <State loading={loading} error={error} />

      {ready && (
        <>
          <Anchors key={String(plan)} counts={anchorCounts} skip={plan ? 0 : 2} />
          <div className="rp-grid">
            {plan && <div className="rp-main">
              <div id="raid-take" className="ux-raid-block" tabIndex={-1}>
                <Kit key={map} kit={kit} give={give} items={qd?.items} busy={qdLoading} failed={!!qdError} empty={!mine.length} />
              </div>

              <div id="raid-quests" className="ux-raid-block" tabIndex={-1}>
                <Section title={`Квесты: ${map}`} aside={mine.length ? `взято ${mine.filter((q) => q.taken).length} из ${mine.length}` : undefined}>
                  {mine.length > 0 ? (
                    <>
                      <ul className="rp-list rp-quests r6-reveal">
                        {mine.map(({ task: t, taken }) => (
                          <QuestRow key={t.id} t={t} taken={taken} done={done} canEdit={progress.canEdit} onDone={() => markDone(t)}
                            onToggle={progress.toggle} split={splitObjectives(t.objectives, objMaps, mapIds)} mapName={base?.name || map} />
                        ))}
                      </ul>
                      <p className="muted small rp-note">Раскройте квест, чтобы отметить цели этой карты. «Взят в игре» — в карточке квеста на странице <a className="link" href="#/quests">Квесты</a>.</p>
                    </>
                  ) : (
                    <div className="ux-raid-empty">
                      <p>Открытых квестов на этой карте нет.</p>
                      <div className="ux-raid-acts">
                        {best && <button type="button" className="btn small" onClick={() => cur.pick(best.name)}>Показать «{best.name}»: {best.tasks} {plural(best.tasks, ['квест', 'квеста', 'квестов'])}</button>}
                        <a className="btn ghost small" href="#/quests">Отметить сделанное в «Квестах»</a>
                      </div>
                    </div>
                  )}
                  {anyCount > 0 && (
                    <p className="small rp-note"><a className="link" href="#/quests" onClick={showAnyMap}>Ещё {anyCount} {plural(anyCount, ['открытый квест', 'открытых квеста', 'открытых квестов'])} на любой карте →</a></p>
                  )}
                </Section>
              </div>
            </div>}

            <div className="rp-side">
              <div id="raid-bosses" className="ux-raid-block" tabIndex={-1}>
                <Section title="Боссы">
                  {bosses.length === 0 && <p className="muted small">На этой карте боссов нет.</p>}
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
              </div>

              <div id="raid-exits" className="ux-raid-block" tabIndex={-1}>
                <Section title="Выходы">
                  {exitCount === 0 && <p className="muted small">Данных о выходах для этой карты нет.</p>}
                  {extracts.map((g) => (
                    <div key={g.faction} className={`rp-ex rp-ex-${g.faction}`}>
                      <div className="small rp-ex-title"><b>{FACTION[g.faction]}</b> <span className="muted">{g.list.length}</span></div>
                      <ul className="ux-raid-exits">{g.list.map((e) => <li key={e.name}>{e.name}</li>)}</ul>
                    </div>
                  ))}
                  <MapLink name={base?.name || map} label="Выходы на схеме" />
                </Section>
              </div>
            </div>
          </div>

          {plan && <div className="ux-raid-folds">
            {story.length > 0 && (
              <Fold head={<span className="ux-raid-head"><b>Сюжет на этой карте</b><span className="muted small">{story.length} {plural(story.length, ['шаг', 'шага', 'шагов'])}</span></span>}>
                <ul className="rp-list rp-steps">
                  {story.map((s) => (
                    <li key={s.key} className="rp-step">
                      <div className="muted small">{s.chapter}, шаг {s.index + 1}</div>
                      <div>{s.text}</div>
                    </li>
                  ))}
                </ul>
                <a className="link small" href="#/story">Все главы и отметки — в «Сюжете» →</a>
              </Fold>
            )}

            {teamOn && (
              <Fold head={<span className="ux-raid-head">
                <b>Команда: {mates.length}</b>
                <span className="muted small ux-raid-names">{mates.map((m) => m.name).join(', ')}</span>
                {shared.length > 0 && <span className="small">на этой карте взяли {shared.length} {plural(shared.length, ['квест', 'квеста', 'квестов'])}</span>}
              </span>}>
                {shared.length === 0 && <p className="muted small">Тиммейты не взяли квестов на этой карте (или ещё не импортировали логи).</p>}
                <ul className="rp-list">
                  {shared.map((q) => (
                    <li key={q.task.id} className={q.withMe ? 'rp-team rp-with' : 'rp-team'}>
                      <div><b>{q.task.name}</b> <span className="muted small">{q.task.trader}</span>
                        {q.withMe && <span className="badge ok rp-together">можно вместе</span>}</div>
                      <div className="muted small">Взяли: {q.mates.join(', ')}{q.withMe ? ' и вы' : ''}</div>
                    </li>
                  ))}
                </ul>
                {qd && <TeamPlan mode={mode} progress={progress} data={qd} openIds={openIds} goMap={cur.pick} />}
              </Fold>
            )}

            {qd && openIds && (
              <Fold head={<span className="ux-raid-head"><b>Что взять по всем квестам</b><span className="muted small">ключи, маркеры и закладки по всем картам</span></span>}>
                <RaidItems bare data={qd} current={current} done={done} chosen={cur.chosen ? cur.name : ''} pick={cur.pick} />
              </Fold>
            )}
          </div>}
        </>
      )}
    </section>
  );
}

/** Липкие якоря под шапкой. Кнопки, а не ссылки: адрес после # занят разделом. skip — сколько первых блоков сейчас не показано */
function Anchors({ counts, skip }: { counts: (number | string)[]; skip: number }) {
  const [on, setOn] = useState<string>(ANCHORS[skip].id);
  const bar = useRef<HTMLElement>(null);
  useSpy(bar, setOn);
  const go = (id: string) => {
    setOn(id);
    const el = document.getElementById(id);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  return (
    <nav className="ux-raid-anchors" aria-label="Разделы плана" ref={bar}>
      {ANCHORS.map((x, i) => i >= skip && (
        <button type="button" key={x.id} aria-current={x.id === on ? 'location' : undefined} onClick={() => go(x.id)}>
          {x.label} <span className="k-num">{counts[i]}</span>
        </button>
      ))}
    </nav>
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
          <span className="rp-qname" data-meta={`${t.trader}, ${left} ${plural(left, ['цель', 'цели', 'целей'])} здесь`}>{t.name}</span>
          {taken && <span className="badge open">взят</span>}
          {t.kappaRequired && <span className="badge">Каппа</span>}
          <span className="muted small rp-qmeta">{t.trader}, {left} {plural(left, ['цель', 'цели', 'целей'])} здесь</span>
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
                    {o.give?.fir ? <span className="badge fir" title="Только найденное в рейде">найдено в рейде</span> : null}</span>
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

/** «Квесты» с фильтром «Любая карта»: открытые сейчас у всех торговцев, без прочих фильтров */
function showAnyMap() {
  try {
    sessionStorage.setItem(K.quests.map, ANY_MAP);
    for (const k of [K.quests.q, K.quests.kappa, K.quests.hideDone, K.quests.friendsDone]) sessionStorage.removeItem(k);
    localStorage.setItem('questsScope', 'open');
    localStorage.setItem('questsTrader', '');
  } catch { /* хранилище недоступно — просто откроем «Квесты» */ }
}

type ItemRef = { name: string; icon?: string };
function Kit({ kit, give, items, busy, failed, empty }: {
  kit: ReturnType<typeof raidKit> | null; give: ReturnType<typeof giveList>; items?: Record<string, ItemRef>; busy: boolean; failed: boolean;
  /** На карте нет квестов — брать под них нечего */
  empty: boolean;
}) {
  const name = (id: string) => items?.[id]?.name || id;
  const count = (kit ? kit.keys.length + kit.items.length : 0) + give.length;
  // Галочки «уже в рюкзаке» — только на время сборки: не сохраняются, сбрасываются при смене карты (key у Kit)
  const [packed, setPacked] = useState<Set<string>>(() => new Set());
  const toggle = (k: string) => setPacked((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const pack = (k: string, label: string) => (
    <input type="checkbox" className="rp-pack" checked={packed.has(k)} onChange={() => toggle(k)} aria-label={`Взял: ${label}`} />
  );
  const note = empty ? 'Под квесты брать нечего: на этой карте их нет.'
    : !kit && busy ? 'Считаем…'
      : !count ? (failed ? 'Данные о предметах не загрузились. Обновите страницу, когда появится сеть.' : 'Для этих квестов ничего особенного не нужно.')
        : '';
  if (note) return <Section title="Взять с собой"><p className="muted small">{note}</p></Section>;
  return (
    <Section title="Взять с собой" aside={<>в рюкзаке <b className="r6-num">{packed.size}</b> из {count}</>}>
      {!kit && failed && <p className="small rp-note" role="status">Ключи и метки не загрузились, список неполный. Обновите страницу, когда появится сеть.</p>}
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
                <div>{name(x.id)}{x.n > 1 ? <b> ×{x.n}</b> : null} <span className="muted small">{x.kind === 'marker' ? 'маркер' : 'заложить'}</span></div>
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
                <span className="grow">{g.text}{g.fir ? <span className="badge fir" title="Только найденное в рейде — ищите в этом рейде">найдено в рейде</span> : null}
                <span className="muted"> ({g.task})</span></span>
                </label>
              </li>
            ))}
          </ul>
          <p className="muted small rp-note">«Найдено в рейде»: купленное не подойдёт, ищите на карте.</p>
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

/** Активный раздел: последний, чей верх уже дошёл до полосы якорей */
function useSpy(bar: RefObject<HTMLElement>, set: (id: string) => void) {
  useEffect(() => {
    let locked = false;
    const lock = (e: Event) => { locked = !!(e.target as Element).closest?.('.ux-raid-anchors'); };
    const free = () => { locked = false; };
    const spy = () => {
      if (locked || !bar.current) return;
      const line = bar.current.getBoundingClientRect().bottom + 24;
      let best: string = ANCHORS[0].id, top = -Infinity;
      for (const x of ANCHORS) {
        const t = document.getElementById(x.id)?.getBoundingClientRect().top;
        // Колонки на ПК начинаются на одной высоте — тогда первый по порядку
        if (t !== undefined && t <= line && t > top + 1) { best = x.id; top = t; }
      }
      set(best);
    };
    const own = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;
    window.addEventListener('click', lock, true);
    own.forEach((e) => window.addEventListener(e, free, { passive: true }));
    window.addEventListener('scroll', spy, { passive: true });
    return () => {
      window.removeEventListener('click', lock, true);
      own.forEach((e) => window.removeEventListener(e, free));
      window.removeEventListener('scroll', spy);
    };
  }, [bar, set]);
}
