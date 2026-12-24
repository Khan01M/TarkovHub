// Убежище: построенные уровни модулей и сводка «что нужно» для квестов и убежища.
// Уровни хранятся вместе с прогрессом квестов (ключ «h:<id уровня>»), запас предметов — на устройстве.
import { useCallback, useMemo, useRef, useState } from 'react';
import { useData, State, Search, norm, Img } from '../ui';
import { loadHideout, loadTasks, loadItems, getGameMode, rub, num } from '../api';
import type { Item, Station, HideoutLevel, Task } from '../api';
import { useProgress } from '../progress';
import ItemModal, { useProgressState } from '../components/ItemModal';
import type { NeedsState } from '../components/ItemModal';
import { MONEY, builtLevel, computeNeeds } from '../needs';
import type { Need } from '../needs';
import PageHeader from '../components/PageHeader';
import ResetFilters from '../components/ResetFilters';
import RefEmpty from '../components/RefEmpty';
import MoreButton from '../components/MoreButton';
import { CheckIcon } from '../icons';
import { useSession, useShared, useStored, flag, K } from '../storage';
import { toast } from '../components/Toast';
import SharedAlert from '../components/SharedAlert';
import { ownerLock } from '../account';

const NO_HAVE = {};
/** Сколько предметов уже есть — только на этом устройстве, отдельно для PvP и PvE */
function useHave(mode: string) {
  const [have, update, haveState] = useShared<Record<string, number>>(`have:${mode}`, NO_HAVE);
  const setHave = useCallback((id: string, n: number) => update((h) => {
    const next = { ...h };
    if (n > 0) next[id] = Math.min(99999, Math.floor(n)); else delete next[id];
    return next;
  }), [update]);
  return { have, setHave, haveState };
}

/** Подпись плитки: полное имя, если короткое, иначе игровое сокращение («Строительная измерительная рулетка» → «Рулетка») */
const tileName = (it?: Item) => (!it ? '?' : it.name.length <= 22 ? it.name : it.shortName || it.name);

const hours = (sec: number) => {
  if (!sec) return 'сразу';
  const h = sec / 3600;
  return h >= 24 ? `${num(h / 24, 1)} д.` : h >= 1 ? `${num(h, 1)} ч` : `${Math.round(sec / 60)} мин`;
};

export default function Hideout() {
  const hideout = useData(loadHideout);
  const tasks = useData(loadTasks);
  const items = useData(loadItems);
  const mode = getGameMode();
  const progress = useProgress(mode);
  const { done, setMarksUndoable } = progress;
  const { have, setHave, haveState } = useHave(mode);
  const [tab, setTab] = useStored('hideoutTab', 'stations');
  const [open, setOpen] = useState<Item | null>(null);
  const [faction] = useStored('questsFaction', '');
  // Для окна предмета — все невыполненные квесты и все непостроенные уровни, как на других страницах
  const isOpen = !!open;
  const ps = useProgressState(progress);
  const modalNeeds = useMemo<NeedsState>(() => {
    if (!isOpen) return null;
    if (tasks.error || hideout.error || ps === 'error') return 'error';
    if (!tasks.data || !hideout.data || ps === 'loading') return null;
    return computeNeeds({ tasks: tasks.data.tasks, stations: hideout.data.stations, done, faction, scope: 'all' });
  }, [isOpen, ps, tasks.data, tasks.error, hideout.data, hideout.error, done, faction]);

  const byId = useMemo(() => {
    const m: Record<string, Item> = {};
    for (const it of items.data?.items || []) m[it.id] = it;
    return m;
  }, [items.data]);

  const stations = hideout.data?.stations || [];
  const stationById = useMemo(() => Object.fromEntries(stations.map((s) => [s.id, s])), [stations]);
  /** Построенный уровень: сколько уровней подряд отмечено с первого */
  const built = useCallback((s: Station) => builtLevel(s, done), [done]);
  // Инструкция открыта, если ничего не построено. Решаем один раз, когда загрузились данные и прогресс,
  // чтобы она не схлопывалась под пальцем при первой отметке.
  const howtoOpen = useRef<boolean | null>(null);
  // auth 'loading': useProgress пока читает локальные отметки — ждём, иначе у вошедшего она останется открытой
  if (howtoOpen.current === null && hideout.data && !progress.loading && progress.auth.status !== 'loading') howtoOpen.current = stations.every((s) => built(s) === 0);
  const setBuilt = (s: Station, level: number) => {
    const was = built(s);
    const ch: Record<string, boolean> = {};
    for (const l of s.levels) ch['h:' + l.id] = l.level <= level;
    const { undo } = setMarksUndoable(ch);
    // Снятие уровней стирает старшие — даём вернуть одним нажатием
    if (undo && level < was) toast(`${s.name}: ${level ? `ур. ${level}` : 'не построен'} (было ${was})`, { undo });
  };

  return (
    <section className="rr-hideout">
      <PageHeader route="hideout" sub="Отмечайте построенные уровни — сайт покажет, что нужно для следующих." />
      <SharedAlert what="Счётчики «есть»" state={haveState} />
      <details className="card howto pg-howto" open={howtoOpen.current || undefined}>
        <summary><b>Как пользоваться</b></summary>
        <ol className="small">
          <li><b>Модули:</b> у каждого модуля нажмите номер уровня, который у вас построен в игре («—» — ещё не построен). Ниже видно, что нужно для следующего уровня: другие модули, лояльность торговцев и предметы.</li>
          <li><b>Нужные предметы:</b> общий список, что собрать для следующих уровней убежища и для невыполненных квестов. Кнопками − и + отмечайте, сколько уже лежит в схроне, — сайт посчитает, сколько осталось.</li>
          <li><b>FiR</b> — предмет нужен найденным в рейде, купленный не подойдёт. Такие не продавайте.</li>
        </ol>
      </details>
      <div className="small muted">
        {progress.source === 'account' ? <>Уровни модулей сохраняются в аккаунте <b>{progress.auth.name}</b>. </> : !ownerLock(progress.auth) && <>Уровни модулей сохраняются на этом устройстве. </>}
        Запас предметов («есть») хранится на этом устройстве.
      </div>
      {progress.loadError && (
        <div className="alert">Не удалось загрузить прогресс из аккаунта: {progress.loadError}. Пока он не загружен, отметки менять нельзя.
          <button className="btn small" onClick={progress.reload}>Повторить</button></div>
      )}
      {progress.source === 'account' && progress.saveError && <div className="alert">Не удалось сохранить: {progress.saveError} <button className="btn small" onClick={progress.retry}>Повторить</button></div>}
      <div className="tabs">
        <button className={tab === 'stations' ? 'on' : ''} onClick={() => setTab('stations')}>Модули</button>
        <button className={tab === 'items' ? 'on' : ''} onClick={() => setTab('items')}>Нужные предметы</button>
      </div>
      <State loading={hideout.loading || (tab === 'items' && (tasks.loading || items.loading))} error={hideout.error || tasks.error || items.error} />
      {hideout.data && tab === 'stations' && (
        <Stations stations={stations} stationById={stationById} built={built} setBuilt={setBuilt} byId={byId} have={have} onItem={setOpen} disabled={!progress.canEdit} />
      )}
      {hideout.data && tasks.data && items.data && tab === 'items' && (
        <Needs stations={stations} tasks={tasks.data.tasks} done={done} byId={byId} have={have} setHave={setHave} onItem={setOpen} />
      )}
      {open && <ItemModal item={open} allItems={items.data?.items} needs={modalNeeds} onClose={() => setOpen(null)} onOpen={setOpen} />}
    </section>
  );
}

// ---------- модули ----------
function Stations({ stations, stationById, built, setBuilt, byId, have, onItem, disabled }: {
  stations: Station[]; stationById: Record<string, Station>; built: (s: Station) => number; setBuilt: (s: Station, l: number) => void;
  byId: Record<string, Item>; have: Record<string, number>; onItem: (it: Item) => void; disabled: boolean;
}) {
  const [filter, setFilter] = useState('');
  // Требования следующего уровня: на ПК раскрыты, на телефоне свёрнуты, кроме модулей «Можно строить».
  // Ширина — только начальное состояние (без подписки на её смену) — дальше игрок сам открывает и закрывает, так и задумано
  const [wide] = useState(() => typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(min-width: 641px)').matches);
  const levelOf = (id: string) => (stationById[id] ? built(stationById[id]) : 0);
  const canBuild = (l?: HideoutLevel) => !!l && l.stations.every((r) => levelOf(r.id) >= r.level);
  const list = stations.filter((s) => {
    const b = built(s), next = s.levels.find((l) => l.level === b + 1);
    if (filter === 'can') return canBuild(next);
    if (filter === 'todo') return !!next;
    return true;
  });
  const total = stations.reduce((a, s) => a + s.levels.length, 0);
  const doneLv = stations.reduce((a, s) => a + built(s), 0);
  const canCount = stations.filter((s) => canBuild(s.levels.find((l) => l.level === built(s) + 1))).length;
  const share = total ? doneLv / total : 0;

  return (
    <>
      <div className="card rr-hd-status">
        <div className="rr-hd-count">
          <b className="rr-num rr-hd-big">{doneLv}</b>
          <span className="rr-num rr-hd-of">из {total}</span>
          <span className="small rr-hd-cap">уровней построено</span>
        </div>
        <div className="rr-gauge" role="progressbar" aria-label="Построено уровней" aria-valuemin={0} aria-valuemax={total} aria-valuenow={doneLv}>
          <i style={{ transform: `scaleX(${share})` }} />
        </div>
        {canCount > 0
          ? <button type="button" className="btn rr-hd-can" onClick={() => setFilter('can')} aria-pressed={filter === 'can'}>Можно строить сейчас: <b className="rr-num">{canCount}</b></button>
          : <span className="small muted rr-hd-can-none">{doneLv === total && total > 0 ? 'Убежище построено полностью' : 'Сейчас строить нечего — не хватает других модулей'}</span>}
      </div>
      <div className="chips rr-hd-filter">
        {[['', 'Все'], ['can', 'Можно строить'], ['todo', 'Не достроены']].map(([v, l]) => (
          <button key={v} className={filter === v ? 'chip on' : 'chip'} onClick={() => setFilter(v)}>{l}</button>
        ))}
      </div>
      {list.length === 0 && (filter === 'todo'
        ? <RefEmpty icon={<CheckIcon />} text="Все модули достроены" hint="Отмеченные уровни — во вкладке «Все»." onReset={() => setFilter('')} resetLabel="Показать все модули" />
        : filter === 'can'
          ? <RefEmpty text="Сейчас строить нечего" hint="Для следующих уровней не хватает других модулей — смотрите «Не достроены»." onReset={() => setFilter('todo')} resetLabel="Показать недостроенные" />
          : <RefEmpty text="Модулей нет" hint="Данные убежища не пришли — обновите страницу." />)}
      <div className="hd-grid">
        {list.map((s) => {
          const b = built(s);
          const next = s.levels.find((l) => l.level === b + 1);
          const ok = canBuild(next);
          const st = !next ? 'max' : ok ? 'can' : 'need';
          const reqs = next ? next.items.length + next.stations.length + next.traders.length + next.skills.length : 0;
          return (
            <div key={s.id} className={`card hd-card rr-station hd-st-${st} ${!next ? 'max' : ''}`}>
              <div className="hd-head">
                <Img src={s.image} alt="" size={44} />
                <div className="grow">
                  <div className="title">{s.name}</div>
                  <div className="muted small">{b === 0 ? 'Не построен' : `Уровень ${b} из ${s.levels.length}`}</div>
                </div>
                <span className="hd-status rr-stamp">{st === 'max' ? 'Построен' : st === 'can' ? 'Можно строить' : 'Нужны модули'}</span>
              </div>
              <div className="hd-levels pg-levels rr-levels" role="group" aria-label={`${s.name}: построенный уровень`}>
                {[0, ...s.levels.map((l) => l.level)].map((lv) => (
                  <button key={lv} disabled={disabled} className={lv === b ? 'on' : lv < b ? 'past' : ''} onClick={() => setBuilt(s, lv)} aria-pressed={lv === b}
                    title={lv === 0 ? 'Не построен' : `Построен уровень ${lv}`} aria-label={lv === 0 ? `${s.name}: не построен` : `${s.name}: построен уровень ${lv}`}>{lv === 0 ? '—' : lv}</button>
                ))}
              </div>
              {next && (
                <details className="hd-next" open={wide || st === 'can'}>
                  <summary className="small"><b>Что нужно для ур. {next.level}</b> <span className="muted">· {reqs} треб. · строится {hours(next.time)}</span></summary>
                  {(next.stations.length > 0 || next.traders.length > 0 || next.skills.length > 0) && (
                    <div className="hd-reqs">
                      {next.stations.map((r) => {
                        const met = levelOf(r.id) >= r.level;
                        return <span key={r.id} className={`tag ${met ? 'ok' : 'no'}`}>{met ? '✓' : '✗'} {stationById[r.id]?.name || '?'} {r.level}</span>;
                      })}
                      {next.traders.map((r, i) => <span key={'t' + i} className="tag">{r.name} ЛЛ{r.level}</span>)}
                      {next.skills.map((r, i) => <span key={'s' + i} className="tag">{r.name} {r.level}</span>)}
                    </div>
                  )}
                  <div className="hd-items">
                    {next.items.map((r) => {
                      const it = byId[r.id];
                      const money = MONEY[r.id];
                      const got = have[r.id] || 0;
                      return (
                        <button key={r.id} className={`hd-item rr-tile ${!money && got >= r.count ? 'got' : ''} ${money ? 'rr-tile-money' : ''}`} onClick={() => it && onItem(it)} title={it?.name || ''}>
                          <Img src={it?.iconLink} alt="" size={36} />
                          {/* Короткое полное имя целиком (до 2 строк, r6-page-raidref.css), длинное — игровым сокращением; полное всегда в title */}
                          <span className="grow">{money ? `${num(r.count)} ${money}` : tileName(it)}</span>
                          {!money && <b>{got > 0 ? `${Math.min(got, r.count)}/` : '×'}{r.count}</b>}
                          {r.fir && <span className="badge fir" title="Только найденное в рейде">FiR</span>}
                        </button>
                      );
                    })}
                  </div>
                </details>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

// ---------- сводка нужных предметов ----------
function Needs({ stations, tasks, done, byId, have, setHave, onItem }: {
  stations: Station[]; tasks: Task[]; done: Record<string, true>;
  byId: Record<string, Item>; have: Record<string, number>; setHave: (id: string, n: number) => void; onItem: (it: Item) => void;
}) {
  const [src, setSrc] = useStored('needsSrc', 'all');          // all | quests | hideout
  const [scope, setScope] = useStored('needsScope', 'next');    // next — только следующий уровень модулей, all — все
  const [firOnly, setFirOnly] = useSession(K.hideout.firOnly, false, flag);
  const [hideGot, setHideGot] = useSession(K.hideout.hideGot, false, flag);
  const [q, setQ] = useSession(K.hideout.q, '');
  const [sort, setSort] = useStored('needsSort', 'uses');
  const [openId, setOpenId] = useState<string | null>(null);
  const [faction] = useStored('questsFaction', '');             // фракция выбирается во вкладке «Квесты»
  const [limit, setLimit] = useState(PAGE);                     // длинный список — порциями; при поиске и фильтрах — весь

  const { needs, choices, money } = useMemo(() => {
    const r = computeNeeds({ tasks, stations, done, faction, src, scope });
    return { ...r, needs: Object.values(r.needs) };
  }, [src, scope, faction, tasks, done, stations]);

  const nq = norm(q);
  const list = needs
    .filter((n) => !firOnly || n.fir > 0)
    .filter((n) => !hideGot || (have[n.id] || 0) < n.total)
    .filter((n) => !nq || norm(byId[n.id]?.name || '').includes(nq) || norm(byId[n.id]?.shortName || '').includes(nq) || n.uses.some((u) => norm(u.label).includes(nq)))
    .sort((a, b) => {
      const ra = Math.max(0, a.total - (have[a.id] || 0)), rb = Math.max(0, b.total - (have[b.id] || 0));
      if ((ra === 0) !== (rb === 0)) return ra === 0 ? 1 : -1; // собранное — в конец
      const price = (n: Need) => (byId[n.id]?.avg24hPrice || 0) * Math.max(0, n.total - (have[n.id] || 0));
      const d = sort === 'count' ? rb - ra : sort === 'price' ? price(b) - price(a) : sort === 'name' ? 0 : b.uses.length - a.uses.length || rb - ra;
      return d || (byId[a.id]?.name || '').localeCompare(byId[b.id]?.name || '', 'ru');
    });
  const filtered = !!q || firOnly || hideGot;
  const reset = () => { setQ(''); setFirOnly(false); setHideGot(false); };
  const left = needs.reduce((a, n) => a + Math.max(0, n.total - (have[n.id] || 0)), 0);
  // Весь список — только при поиске и FiR; «Скрыть собранное» список не сужает настолько, чтобы снимать лимит
  const shown = q || firOnly ? list : list.slice(0, limit);
  const gotAll = (n: Need, name: string) => {
    const was = have[n.id] || 0;
    setHave(n.id, n.total);
    toast(`Собрано: ${name}`, { undo: () => setHave(n.id, was) });
  };

  return (
    <>
      <div className="small muted pg-note">Что собрать для убежища и невыполненных квестов. Отмечайте, сколько уже есть, кнопками − и + — число хранится на этом устройстве. Нажмите на предмет, чтобы увидеть, где он нужен.</div>
      <div className="chips">
        {[['all', 'Квесты и убежище'], ['quests', 'Только квесты'], ['hideout', 'Только убежище']].map(([v, l]) => (
          <button key={v} className={src === v ? 'chip on' : 'chip'} onClick={() => setSrc(v)}>{l}</button>
        ))}
      </div>
      <div className="chips">
        {src !== 'quests' && <button className={scope === 'next' ? 'chip on' : 'chip'} onClick={() => setScope(scope === 'next' ? 'all' : 'next')} title="Для убежища: считать только ближайший уровень каждого модуля">Только следующий уровень модулей</button>}
        <button className={firOnly ? 'chip on' : 'chip'} onClick={() => setFirOnly(!firOnly)}>Найденное в рейде (FiR)</button>
        <button className={hideGot ? 'chip on' : 'chip'} onClick={() => setHideGot(!hideGot)}>Скрыть собранное</button>
      </div>
      <div className="toolbar">
        <Search value={q} onChange={setQ} placeholder="Предмет, квест или модуль…" />
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Сортировка">
          <option value="uses">Нужны в большем числе мест</option>
          <option value="count">Больше осталось собрать</option>
          <option value="price">Дороже собрать</option>
          <option value="name">По названию</option>
        </select>
      </div>
      <div className="small muted">
        Предметов: {needs.length} видов, ещё собрать {num(left)} шт.
        {Object.keys(money).length > 0 && <> · Деньги на модули: {Object.entries(money).map(([id, v]) => `${num(v)} ${MONEY[id]}`).join(', ')}</>}
        {' '}· Выполненные квесты и отмеченные цели не учитываются.
      </div>
      {filtered && list.length > 0 && <ResetFilters onClick={reset} />}

      <div className="list needs rr-needs">
        {shown.map((n) => {
          const it = byId[n.id];
          const got = have[n.id] || 0;
          const rest = Math.max(0, n.total - got);
          return (
            <div key={n.id} className={`card need ${rest === 0 ? 'got' : ''}`}>
              <div className="row-main">
                <button className="need-img" onClick={() => it && onItem(it)} title="Открыть предмет"><Img src={it?.iconLink} alt="" size={44} /></button>
                <div className="grow" onClick={() => setOpenId(openId === n.id ? null : n.id)}>
                  <div className="title">{it?.name || n.id}</div>
                  <div className="muted small">
                    нужно {n.total}{n.fir > 0 && <> (FiR: {n.fir})</>} · {n.uses.length} {n.uses.length === 1 ? 'место' : 'мест'}
                    {it?.avg24hPrice ? ` · ${rub(it.avg24hPrice)}` : ''}
                  </div>
                </div>
                <div className="have pg-have" title="Сколько уже есть (хранится на этом устройстве)">
                  <button onClick={() => setHave(n.id, got - 1)} disabled={got <= 0} aria-label={`${it?.name || 'Предмет'}: на один меньше`}>−</button>
                  <input inputMode="numeric" value={got} onChange={(e) => setHave(n.id, Number(e.target.value.replace(/\D/g, '')) || 0)} aria-label={`${it?.name || 'Предмет'}: сколько есть`} />
                  <button onClick={() => setHave(n.id, got + 1)} aria-label={`${it?.name || 'Предмет'}: на один больше`}>+</button>
                  <span className="small rr-rest">{rest === 0 ? '✓' : <>ещё <b className="rr-num">{rest}</b></>}</span>
                  {/* При rest = 0 не прячем, а выключаем — ряд не сдвигается */}
                  <button className="fb-have-all" disabled={rest === 0} onClick={() => gotAll(n, it?.name || 'предмет')} title="Отметить, что собрано всё нужное" aria-label={`${it?.name || 'Предмет'}: собрано всё (${n.total})`}>✓ всё</button>
                </div>
              </div>
              <span className="rr-have-bar" aria-hidden="true"><i style={{ transform: `scaleX(${n.total ? Math.min(1, got / n.total) : 0})` }} /></span>
              {openId === n.id && (
                <div className="details">
                  {n.uses.map((u, i) => (
                    <div key={i} className="kv"><span>{u.kind === 'quest' ? '✓ ' : '▣ '}{u.label}</span><b>{u.count}{u.fir ? ' FiR' : ''}</b></div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <MoreButton shown={shown.length} total={list.length} step={PAGE} onMore={() => setLimit(limit + PAGE)} />
      {emptyState(list.length, needs.length, filtered ? reset : undefined, hideGot && !q && !firOnly)}

      {choices.length > 0 && src !== 'hideout' && (
        <>
          <h3>Квесты «любой из списка»</h3>
          <div className="muted small">Можно сдать любой подходящий предмет — в общий список они не попали.</div>
          <div className="list">
            {choices.filter((c) => !nq || norm(c.label + ' ' + c.text).includes(nq)).map((c) => (
              <div key={c.key} className="card choice">
                <div className="title">{c.label} {c.fir && <span className="badge fir">FiR</span>}</div>
                <div className="muted small">{c.text}</div>
                <div className="choice-items">
                  {c.items.slice(0, 12).map((id) => byId[id] ? (
                    <button key={id} className="choice-item" onClick={() => onItem(byId[id])} title={byId[id].name}><Img src={byId[id].iconLink} alt="" size={32} /></button>
                  ) : null)}
                  {c.items.length > 12 && <span className="muted small">и ещё {c.items.length - 12}</span>}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

const PAGE = 40;

/** Пусто в «Нужных предметах»: собирать нечего, всё собрано (скрыто «Скрыть собранное») или ничего не нашлось */
const emptyState = (shown: number, all: number, onReset?: () => void, onlyHideGot?: boolean) =>
  shown > 0 ? null
    : all === 0 ? <RefEmpty icon={<CheckIcon />} text="Ничего собирать не нужно" hint="Для выбранных квестов и модулей предметы не нужны." />
    : onlyHideGot ? <RefEmpty icon={<CheckIcon />} text="Всё собрано" hint="Собранные предметы скрыты фильтром «Скрыть собранное»." onReset={onReset} resetLabel="Показать собранное" />
    : <RefEmpty text="Ничего не найдено" hint="Попробуйте другое название предмета, квеста или модуля." onReset={onReset} />;
