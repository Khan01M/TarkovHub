// Убежище: бункер, в котором видно, что построено. Вкладки с адресами: сцена, список станций, предметы, круг сектантов.
// Уровни хранятся вместе с прогрессом квестов (ключ «h:<id уровня>»), запас предметов — на устройстве.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useData, State } from '../ui';
import { loadCrafts } from '../api';
import type { Station } from '../api';
import { builtLevel } from '../needs';
import { playerLL, storedLL } from '../questAvail';
import ItemModal from '../components/ItemModal';
import PageHeader from '../components/PageHeader';
import { toast } from '../components/Toast';
import SharedAlert from '../components/SharedAlert';
import { ownerLock } from '../account';
import Bunker from '../components/hideout/Bunker';
import StationPanel from '../components/hideout/StationPanel';
import StationList from '../components/hideout/StationList';
import Circle from '../components/hideout/Circle';
import HideoutNeeds from './HideoutNeeds';
import { Tabs } from '../components/kit';
import { useHave, useWorld } from '../components/hideout/data';
import { subPath } from '../components/hideout/view';
import type { HideoutView } from '../components/hideout/view';

const TABS = [
  { id: '', label: 'Бункер', href: '#/hideout' },
  { id: 'circle', label: 'Круг сектантов', href: '#/hideout/circle' },
  { id: 'list', label: 'Все станции', href: '#/hideout/list' },
  { id: 'items', label: 'Для стройки', href: '#/hideout/items' },
];

/** Вкладка из адреса; неизвестный адрес — сцена */
function useTab() {
  const read = () => { const p = subPath(); return TABS.some((t) => t.id === p) ? p : ''; };
  const [tab, setTab] = useState(read);
  useEffect(() => {
    const f = () => setTab(read());
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return tab;
}

export default function Hideout() {
  const w = useWorld();
  const { progress, hideout, tasks, items, byId } = w;
  const { done, setMarksUndoable } = progress;
  const crafts = useData(loadCrafts);
  const { have, setHave, haveState } = useHave(w.mode);
  const tab = useTab();
  const [picked, setPicked] = useState<string | null>(null);
  const [showCan, setShowCan] = useState(false);
  useEffect(() => { setPicked(null); }, [tab]);

  const stations = useMemo(() => hideout.data?.stations || [], [hideout.data]);
  const stationById = useMemo(() => Object.fromEntries(stations.map((s) => [s.id, s])), [stations]);
  /** Построенный уровень: сколько уровней подряд отмечено с первого */
  const built = useCallback((s: Station) => builtLevel(s, done), [done]);
  const levelOf = (id: string) => (stationById[id] ? built(stationById[id]) : 0);
  const next = (s: Station) => s.levels.find((l) => l.level === built(s) + 1);
  const v: HideoutView = {
    stations, stationById, items: byId, built, levelOf, next,
    canBuild: (s) => { const l = next(s); return !!l && l.stations.every((r) => levelOf(r.id) >= r.level); },
    setBuilt: (s, level) => {
      const was = built(s);
      if (was === level) return;
      const ch: Record<string, boolean> = {};
      for (const l of s.levels) ch['h:' + l.id] = l.level <= level;
      const { undo } = setMarksUndoable(ch);
      // Снятие уровней стирает старшие, поэтому даём вернуть одним нажатием
      if (undo && level < was) toast(`${s.name}: ${level ? `ур. ${level}` : 'не построен'} (было ${was})`, { undo });
    },
    have, onItem: w.setOpen, disabled: !progress.canEdit,
  };
  const ll = (trader: string, level: number) => (playerLL(tasks.data?.tasks || [], done, trader) >= level ? true : storedLL(done, trader) ? false : null);

  const total = stations.reduce((a, s) => a + s.levels.length, 0);
  const doneLv = stations.reduce((a, s) => a + built(s), 0);
  const canCount = stations.filter(v.canBuild).length;
  const station = picked ? stationById[picked] : undefined;
  const heavy = tab === 'items' || tab === 'circle';

  return (
    <section className="hs">
      <PageHeader route="hideout" sub={heavy ? undefined : 'Нажмите на станцию: её уровень, крафты и что нужно для следующего уровня.'} />
      <Tabs label="Разделы убежища" items={TABS} value={tab} />
      <SharedAlert what="Счётчики «есть»" state={haveState} />
      {progress.loadError && (
        <div className="alert">Не удалось загрузить прогресс из аккаунта: {progress.loadError}. Пока он не загружен, отметки менять нельзя.
          <button className="btn small" onClick={progress.reload}>Повторить</button></div>
      )}
      {progress.source === 'account' && progress.saveError && <div className="alert">Не удалось сохранить: {progress.saveError} <button className="btn small" onClick={progress.retry}>Повторить</button></div>}
      <State loading={hideout.loading || (heavy && (tasks.loading || items.loading))} error={hideout.error || tasks.error || items.error} />

      {hideout.data && (tab === '' || tab === 'list') && (
        <div className="hs-status">
          <p><b className="k-num">{doneLv}</b> из {total} уровней построено</p>
          {tab === '' && canCount > 0 && <button type="button" className="hs-can" aria-pressed={showCan} onClick={() => setShowCan(!showCan)}>Показать, что можно строить: <b className="k-num">{canCount}</b></button>}
          {canCount === 0 && <p>{doneLv === total && total > 0 ? 'Убежище построено полностью' : 'Строить пока нечего: не хватает других станций'}</p>}
        </div>
      )}
      {hideout.data && tab === '' && <Bunker v={v} selected={picked} onSelect={(id) => setPicked(id === picked ? null : id)} highlight={showCan && canCount > 0} />}
      {hideout.data && tab === 'list' && <StationList v={v} onSelect={setPicked} />}
      {hideout.data && tasks.data && items.data && tab === 'items' && (
        <div className="rr-hideout">
          <HideoutNeeds stations={stations} tasks={tasks.data.tasks} done={done} byId={byId} have={have} setHave={setHave} onItem={w.setOpen} />
        </div>
      )}
      {hideout.data && tasks.data && items.data && tab === 'circle' && (
        <Circle v={v} mode={w.mode} list={items.data.items} tasks={tasks.data.tasks} done={done} faction={w.faction} player={w.player} />
      )}

      {tab !== 'circle' && (
        <details className="card howto pg-howto hs-howto">
          <summary><b>Как пользоваться</b></summary>
          <ol className="small">
            <li><b>Бункер.</b> Нажмите на станцию и выберите уровень, который у вас построен в игре. Построенное появится в комнате, непостроенное нарисовано мелом. Постройте генератор и освещение, и в убежище станет светло.</li>
            <li><b>Все станции.</b> Здесь быстрее отметить уровни подряд.</li>
            <li><b>Для стройки.</b> Что собрать для следующих уровней станций. Предметы для квестов и остальных уровней собраны в разделе <a className="link" href="#/needs">«Нужное»</a>, счётчик «есть» там тот же. Кнопками − и + отмечайте, сколько уже лежит в схроне.</li>
            <li><b>Найдено в рейде.</b> Предмет засчитают только с такой отметкой, купленный не подойдёт. Такие не продавайте.</li>
          </ol>
          <p className="small muted">
            {progress.source === 'account' ? <>Уровни станций сохраняются в аккаунте <b>{progress.auth.name}</b>. </> : !ownerLock(progress.auth) && <>Уровни станций сохраняются на этом устройстве. </>}
            Запас предметов хранится на этом устройстве.
          </p>
        </details>
      )}
      {station && (
        <StationPanel s={station} v={v} crafts={crafts.data?.crafts || null} craftsError={crafts.error} list={items.data?.items || null} player={w.player} ll={ll}
          covered={!!w.open} onStation={setPicked} onClose={() => setPicked(null)} />
      )}
      {w.open && <ItemModal item={w.open} allItems={items.data?.items} needs={w.modalNeeds} onClose={() => w.setOpen(null)} onOpen={w.setOpen} />}
    </section>
  );
}
