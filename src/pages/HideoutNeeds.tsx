// Убежище, вкладка «Предметы»: что собрать для следующих уровней и невыполненных квестов, с запасом «уже есть».
// Список и расчёт прежние (needs.ts), вынесены из Hideout.tsx без изменений.
import { useMemo, useState } from 'react';
import { Search, norm, Img } from '../ui';
import { rub, num } from '../api';
import type { Item, Station, Task } from '../api';
import { MONEY, computeNeeds } from '../needs';
import type { Need } from '../needs';
import ResetFilters from '../components/ResetFilters';
import RefEmpty from '../components/RefEmpty';
import MoreButton from '../components/MoreButton';
import { CheckIcon } from '../icons';
import { toast } from '../components/Toast';
import { useSession, useStored, flag, K } from '../storage';

export default function HideoutNeeds({ stations, tasks, done, byId, have, setHave, onItem }: {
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
      <div className="small muted pg-note">Что собрать для убежища и невыполненных квестов. Кнопками − и + отмечайте, сколько уже есть. Нажмите на название, чтобы увидеть, где предмет нужен.</div>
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
      <div className="small muted hs-sum">
        Осталось собрать {num(left)} шт., разных предметов {needs.length}.
        {Object.keys(money).length > 0 && <> Деньги на станции: {Object.entries(money).map(([id, v]) => `${num(v)} ${MONEY[id]}`).join(', ')}.</>}
        {' '}Выполненные квесты и отмеченные цели не учитываются.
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
