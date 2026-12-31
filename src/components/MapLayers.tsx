// «Карты»: панель «Слои» — всё, что кроме выходов, квестов и боссов можно показать на схеме.
import type { ReactNode } from 'react';
import { poiEnabled, POI_KINDS, POI_META, type PoiKind } from '../mapLayers';
import { FACTIONS, type Faction, type Show } from '../mapsView';
import { Section, Seg, Sheet } from './kit';

export const FACTION: Record<string, { label: string; color: string; hint: string }> = {
  pmc: { label: 'ЧВК', color: '#5fbf6a', hint: 'Только для ЧВК. Какие из них открыты, зависит от точки появления' },
  scav: { label: 'Дикий', color: '#d9b84a', hint: 'Только для Дикого' },
  shared: { label: 'Общий', color: '#4fa3d9', hint: 'Для ЧВК и Дикого. Часто с условием: заплатить, снять рюкзак, включить рубильник' },
};

function Row({ on, set, icon, label, hint, count }: { on: boolean; set: () => void; icon: ReactNode; label: string; hint: string; count?: number }) {
  return (
    <label className="ux-maps-lrow">
      <input type="checkbox" checked={on} onChange={set} />
      <span className="ux-maps-lico" aria-hidden="true">{icon}</span>
      <span className="k-grow"><b>{label}</b><small>{hint}</small></span>
      {count !== undefined && <span className="k-num">{count}</span>}
    </label>
  );
}

const MIN: [string, string][] = [['0', 'любая'], ['100000', 'от 100 тыс.'], ['300000', 'от 300 тыс.'], ['1000000', 'от 1 млн']];

type Props = {
  mapName: string;
  /** Есть картинка карты: без неё на схеме только выходы, появления и квесты */
  hasImage: boolean;
  /** Сколько дополнительных слоёв включено: есть что выключать */
  onCount: number;
  show: Show;
  setShow: (k: Faction | 'spawns' | 'loot') => void;
  poi: { on: Partial<Record<PoiKind, boolean>>; count: Partial<Record<PoiKind, number>>; loading: boolean; error: string; retry: () => void; toggle: (k: PoiKind | 'all') => void };
  loot: { min: number; setMin: (v: number) => void; boxes: boolean; setBoxes: (v: boolean) => void; count: number | null; error: string };
  marks: { count: number; start: () => void; clear: () => void };
  onNone: () => void;
  onClose: () => void;
};

export default function MapLayers({ mapName, hasImage, onCount, show, setShow, poi, loot, marks, onNone, onClose }: Props) {
  const kinds = POI_KINDS.filter((k) => k !== 'boss' && poi.count[k]);
  return (
    <Sheet title="Слои" sub={`Карта: ${mapName}`} label="Слои карты" onClose={onClose}>
      {onCount > 0 && <button type="button" className="btn ghost ux-maps-none" onClick={onNone}>Выключить дополнительные слои: {onCount}</button>}
      <Section title="Выходы">
        <div className="ux-maps-llist">
          {FACTIONS.map((f) => <Row key={f} on={show[f]} set={() => setShow(f)} icon={<i style={{ background: FACTION[f].color }} />} label={FACTION[f].label} hint={FACTION[f].hint} />)}
        </div>
      </Section>
      <Section title="На местности">
        <div className="ux-maps-llist">
          <Row on={show.spawns} set={() => setShow('spawns')} icon={<i style={{ background: '#888' }} />} label="Появление" hint="Где игроки появляются в начале рейда" />
          {hasImage && kinds.map((k) => (
            <Row key={k} on={poiEnabled(poi.on, k)} set={() => poi.toggle(k)} icon={<span className={'poi-chip poi-' + k}>{POI_META[k].glyph}</span>} label={POI_META[k].label} hint={POI_META[k].hint} count={poi.count[k]} />
          ))}
        </div>
        {hasImage && poi.loading && <p className="k-note"><span className="spinner" /> Загружаю слои…</p>}
        {hasImage && poi.error && <p className="k-note">Схроны, ключи и другие метки не загрузились. <button type="button" className="k-link" onClick={poi.retry}>Попробовать ещё раз</button></p>}
        {hasImage && kinds.some((k) => !poiEnabled(poi.on, k)) && <button type="button" className="btn ghost ux-maps-none" onClick={() => poi.toggle('all')}>Показать всё на местности</button>}
      </Section>
      {hasImage && (
        <Section title="Лут">
          <div className="ux-maps-llist">
            <Row on={show.loot} set={() => setShow('loot')} icon={<i className="loot-key" />} label="Лут по видам" hint="Цвет точки — вид вещи. Где лут может появиться по данным tarkov.dev. Это не то, что лежит в вашем рейде" count={show.loot && loot.count !== null ? loot.count : undefined} />
            {show.loot && <Row on={loot.boxes} set={() => loot.setBoxes(!loot.boxes)} icon={<i className="loot-key box" />} label="Сейфы и ящики" hint="Сейфы, оружейные ящики, ящики техснабжения, медукладки, системные блоки" />}
          </div>
          {show.loot && <>
            <Seg label="Цена предмета" items={MIN} value={String(loot.min)} onChange={(v) => loot.setMin(Number(v))} />
            {loot.count === null && !loot.error && <p className="k-note"><span className="spinner" /> Загружаю точки…</p>}
            {loot.error && <p className="k-note">Точки лута не загрузились: {loot.error}</p>}
          </>}
        </Section>
      )}
      {hasImage && (
        <Section title="Мои метки" aside={marks.count ? `на карте: ${marks.count}` : undefined}>
          <p className="k-note">Свои флажки на схеме. Видны только вам и хранятся на этом устройстве.</p>
          <div className="k-row">
            <button type="button" className="btn ghost" onClick={marks.start}>Ставить метки</button>
            {marks.count > 0 && <button type="button" className="btn ghost" onClick={marks.clear}>Очистить метки</button>}
          </div>
        </Section>
      )}
    </Sheet>
  );
}
