// Условные обозначения под 2D-картой: только то, что сейчас на ней видно. Сворачивается, выбор помним.
import { useState, type ReactNode } from 'react';
import { isUnExit, mergeExits, type ExitIn } from '../mapExits';
import { markUnExits } from '../mapUn';
import { POI_KINDS, POI_META, type Poi, type PoiKind } from '../mapLayers';
import { FACTIONS, poiShown, type Show } from '../mapsView';
import { FACTION } from './MapLayers';

const KEY = 'mapLegend';
const PHONE = '(max-width: 640px)';
/** Свёрнута на телефоне, открыта на ПК, пока игрок не решил иначе */
const initial = () => { try { const v = localStorage.getItem(KEY); if (v) return v === '1'; } catch { /* ignore */ } return !window.matchMedia?.(PHONE).matches; };

type Props = {
  extracts: ExitIn[];
  /** Точки включённых слоёв */
  pois: Poi[];
  show: Show; quests: boolean; poiOn: Partial<Record<PoiKind, boolean>>; poiCount: Partial<Record<PoiKind, number>>;
  transit: boolean; mine: boolean; me: boolean; floors: boolean;
};

export default function MapLegend({ extracts, pois, show, quests, poiOn, poiCount, transit, mine, me, floors }: Props) {
  const [open, setOpen] = useState(initial);
  const seen = extracts.filter((e) => e.position && show[e.faction as keyof Show] !== false);
  // Место ООН, отмеченное на самом выходе, своего значка не имеет
  const un = pois.filter((p) => p.kind === 'un'), unIcon = markUnExits(mergeExits(seen), un.map((p, i) => ({ ...p, i }))).hidden.size < un.length;
  const kinds = POI_KINDS.filter((k) => poiShown(poiOn, poiCount, k) && (k !== 'un' || unIcon));
  const items: [string, ReactNode, string][] = [
    ...FACTIONS.filter((f) => seen.some((e) => e.faction === f)).map((f): [string, ReactNode, string] => [f, <i className="lg-dot" style={{ background: FACTION[f].color }} />, `Выход: ${FACTION[f].label}`]),
    ...(seen.some((e) => isUnExit(e.name)) ? [['un-exit', <i className="lg-dot un" />, 'Выход ООН'] as [string, ReactNode, string]] : []),
    ...(transit ? [['mark', <i className="lg-mark" />, 'Переход на Терминал'] as [string, ReactNode, string]] : []),
    ...(quests ? [['quest', <i className="lg-pin" />, 'Квест'] as [string, ReactNode, string]] : []),
    ...kinds.map((k): [string, ReactNode, string] => [k, <span className={'poi-chip poi-' + k}>{POI_META[k].glyph}</span>, POI_META[k].label]),
    ...(show.spawns ? [['spawn', <i className="lg-dot small" />, 'Появление игроков'] as [string, ReactNode, string]] : []),
    ...(mine ? [['mine', <i className="lg-pin mine" />, 'Моя метка'] as [string, ReactNode, string]] : []),
    ...(me ? [['me', <i className="lg-dot me" />, 'Вы здесь'] as [string, ReactNode, string]] : []),
    ...(floors ? [['floor', <i className="lg-floor">2</i>, 'Этаж точки'] as [string, ReactNode, string]] : []),
    ...(quests || show.loot || kinds.some((k) => k !== 'un' && k !== 'transit') ? [['group', <i className="lg-group">5</i>, 'Несколько рядом, нажмите'] as [string, ReactNode, string]] : []),
  ];
  if (!items.length) return null;
  return (
    <details className="ux-maps-legend" open={open} onToggle={(e) => {
      const v = e.currentTarget.open;
      if (v === open) return;
      setOpen(v);
      try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* ignore */ }
    }}>
      <summary>Обозначения</summary>
      <ul>{items.map(([k, icon, text]) => <li key={k}><span className="lg-ico" aria-hidden="true">{icon}</span>{text}</li>)}</ul>
    </details>
  );
}
