// Панель станции: какой уровень построен, что на ней делают и что нужно для следующего уровня.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { State } from '../../ui';
import { num } from '../../api';
import type { Craft, Item, Station } from '../../api';
import { MONEY } from '../../needs';
import type { Player } from '../../traderStock';
import { ItemTile, LevelPicker, Reqs, Section, Seg, Sheet, SheetLink } from '../kit';
import type { Req } from '../kit';
import { CIRCLE } from './rooms';
import { hours } from './view';
import type { HideoutView } from './view';
import Crafts from './Crafts';

/** Лояльность торговца для стройки: ok — хватает, false — указана меньше, null — игрок её не указал */
export type LlCheck = (trader: string, level: number) => boolean | null;

export default function StationPanel({ s, v, crafts, craftsError, list, player, dataError, ll, covered, onStation, onClose }: {
  s: Station; v: HideoutView; crafts: Craft[] | null; craftsError: string | null; list: Item[] | null; player: Player | null; ll: LlCheck;
  /** Предметы, квесты или торговцы не загрузились: без них доступ к крафтам не посчитать */
  dataError: string | null;
  covered: boolean; onStation: (id: string) => void; onClose: () => void;
}) {
  const b = v.built(s), next = v.next(s), max = s.levels.length;
  const own = crafts?.filter((c) => c.station === s.id) || [];
  // Построенная станция открывается на крафтах — за ними к ней и подходят; непостроенная — на том, что для неё нужно
  const [view, setView] = useState<'crafts' | 'next' | null>(null);
  const hasCrafts = own.length > 0;
  const cur = view && (view === 'next' || hasCrafts) ? view : hasCrafts && b > 0 ? 'crafts' : 'next';
  return (
    <Sheet title={s.name} label={`Станция: ${s.name}`} sub={b === 0 ? 'Не построена' : b === max ? `Уровень ${b}, последний` : `Уровень ${b} из ${max}`} onClose={onClose} covered={covered} resetKey={s.id}>
      <div className="hs-built">
        <span id="hs-built">Какой уровень у вас построен</span>
        <LevelPicker name={s.name} level={b} max={max} disabled={v.disabled} onChange={(n) => v.setBuilt(s, n)} />
      </div>
      {s.id === CIRCLE && <SheetLink href="#/hideout/circle" className="btn hs-go">Подойти к кругу</SheetLink>}
      {hasCrafts && <Seg label="Что показать" value={cur} onChange={setView} items={[['crafts', <>Крафты <span className="k-num">{own.length}</span></>], ['next', next ? `Для уровня ${next.level}` : 'Улучшения']]} />}
      {craftsError && !crafts && <div className="alert">Крафты не загрузились: {craftsError}</div>}
      {cur === 'crafts' && (list && player
        ? <Crafts key={s.id} station={s} crafts={own} list={list} items={v.items} player={player} onItem={v.onItem} />
        : <State loading={!dataError} error={dataError} />)}
      {cur === 'next' && <NextLevel s={s} v={v} ll={ll} onStation={onStation} title={!hasCrafts} />}
    </Sheet>
  );
}

/** Что нужно для следующего уровня: станции, торговцы, навыки и предметы с запасом «уже есть» */
function NextLevel({ s, v, ll, onStation, title }: { s: Station; v: HideoutView; ll: LlCheck; onStation: (id: string) => void; title: boolean }) {
  const next = v.next(s);
  if (!next) return <p className="hs-max">Построено полностью, улучшать больше нечего.</p>;
  const reqs: Req[] = [
    ...next.stations.map((r): Req => {
      const st = v.stationById[r.id], has = v.levelOf(r.id);
      return { ok: has >= r.level, text: `${st?.name || 'Станция'}: уровень ${r.level}`, note: has >= r.level ? undefined : has ? `Сейчас построен ${has}` : 'Сейчас не построена', onClick: st && (() => onStation(r.id)) };
    }),
    ...next.traders.map((r): Req => {
      const ok = ll(r.name, r.level);
      return { ok, text: `${r.name}: лояльность ${r.level}`, note: ok === null ? 'Ваша лояльность не указана. Её можно выбрать на странице торговца.' : undefined, href: ok ? undefined : '#/traders' };
    }),
    ...next.skills.map((r): Req => ({ ok: null, text: `${r.name}: уровень ${r.level}`, note: 'Навыки сайт не знает.' })),
  ];
  const body: ReactNode = (
    <>
      {reqs.length > 0 && <Reqs list={reqs} />}
      {next.items.length > 0 && (
        <div className="k-items">
          {next.items.map((r) => {
            const it = v.items[r.id], money = MONEY[r.id], got = v.have[r.id] || 0;
            return <ItemTile key={r.id} item={it} name={money ? 'Деньги' : undefined} got={!money && got >= r.count} fir={r.fir}
              count={money ? `${num(r.count)} ${money}` : `${num(Math.min(got, r.count))} из ${num(r.count)}`} onClick={it && !money ? () => v.onItem(it) : undefined} />;
          })}
        </div>
      )}
      {!reqs.length && !next.items.length && <p className="k-note">Ничего не нужно, можно строить сразу.</p>}
      {next.items.length > 0 && <SheetLink href="#/hideout/items" className="link">Отметить, что уже лежит в схроне</SheetLink>}
      <p className="k-note">Что даёт уровень, смотрите в игре: бонусов станций в данных сайта пока нет.</p>
    </>
  );
  const time = `строится ${hours(next.time)}`;
  return title ? <Section title={`Для уровня ${next.level}`} aside={next.time ? time : undefined}>{body}</Section>
    : <>{next.time > 0 && <p className="hs-time">Уровень {next.level} {time}.</p>}{body}</>;
}
