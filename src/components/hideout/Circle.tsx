// Круг сектантов: тёмная комната, пять мест на полу и место амулета. Чем ближе к порогу, тем больше горит свечей.
// Расчёт — cultist.ts; здесь только показ и то, что игрок положил.
import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { norm, Img } from '../../ui';
import { num, rub } from '../../api';
import type { GameMode, Item, Task } from '../../api';
import {
  AMULET_ID, AMULET_PERCENT, MAX_SLOTS, RARE_MIN, SIX_HOUR_MIN, basePriceOf, evaluateCircle, notAccepted, suggestSacrifice, wantItem,
} from '../../cultist';
import type { CircleItem, CircleRecipe, Plan, RecipeMatch } from '../../cultist';
import { CIRCLE_RECIPES } from '../../cultistRecipes';
import type { Player } from '../../traderStock';
import { toast } from '../Toast';
import RefEmpty from '../RefEmpty';
import MoreButton from '../MoreButton';
import { ItemTile, Seg, Section, Status, bringUp } from '../kit';
import { CIRCLE } from './rooms';
import { hours } from './view';
import type { HideoutView } from './view';
import { showQuest } from './data';

type Mode = 'want' | 'put' | 'recipes';
const CANDLES = 13;
/** Центр круга и радиусы эллипса на рисунке 800 × 500 */
const CX = 400, CY = 318, RX = 268, RY = 112;
const onRing = (deg: number, k = 1) => { const a = (deg * Math.PI) / 180; return { x: CX + RX * k * Math.cos(a), y: CY + RY * k * Math.sin(a) }; };
/** Места предметов: вершины пятиугольника, первая — дальняя от зрителя */
const SPOTS = Array.from({ length: MAX_SLOTS }, (_, i) => onRing(-90 + i * 72, 0.75));
const at = (p: { x: number; y: number }): CSSProperties => ({ left: `${p.x / 8}%`, top: `${p.y / 5}%` });

const readPut = (): CircleItem[] => { try { const v = JSON.parse(sessionStorage.getItem('s:circle:put') || '[]'); return Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string' && x.count > 0) : []; } catch { return []; } };

export default function Circle({ v, mode, list, tasks, done, faction, player }: {
  v: HideoutView; mode: GameMode; list: Item[]; tasks: Task[]; done: Record<string, true>; faction: string; player: Player | null;
}) {
  const [put, setPutState] = useState<CircleItem[]>(readPut);
  const [amulet, setAmulet] = useState(false);
  const [tab, setTab] = useState<Mode>('put');
  const setPut = (p: CircleItem[]) => { setPutState(p); try { sessionStorage.setItem('s:circle:put', JSON.stringify(p)); } catch { /* ignore */ } };
  const stackOf = (id: string) => v.items[id]?.stack || 1;
  const cellsOf = (p: CircleItem[]) => p.flatMap((x) => Array.from({ length: Math.ceil(x.count / stackOf(x.id)) }, () => x.id));

  const res = useMemo(() => evaluateCircle(put, { items: list, amulet, mode }), [put, list, amulet, mode]);
  const cells = cellsOf(put);
  const change = (id: string, by: number) => {
    const has = put.find((p) => p.id === id);
    const nextPut = has ? put.map((p) => (p.id === id ? { ...p, count: p.count + by } : p)).filter((p) => p.count > 0) : by > 0 ? [...put, { id, count: by }] : put;
    if (by > 0 && cellsOf(nextPut).length > MAX_SLOTS) { toast('В круге пять мест. Уберите что-нибудь, чтобы положить ещё.'); return; }
    setPut(nextPut);
  };
  const putRecipe = (r: CircleRecipe) => { setPut(Object.entries(r.in).map(([id, count]) => ({ id, count }))); scrollTo({ top: 0 }); };
  const built = v.levelOf(CIRCLE) > 0;
  const share = Math.min(1, res.value / SIX_HOUR_MIN), lit = res.recipe ? CANDLES : Math.round(share * CANDLES);

  return (
    <div className="ci">
      <div className="ci-main">
        <div className={`ci-stage ${res.recipe ? 'match' : ''} ${put.length ? '' : 'empty'}`} style={{ '--lit': lit / CANDLES } as CSSProperties}>
          <Room share={share} lit={lit} recipe={!!res.recipe} />
          {SPOTS.map((p, i) => {
            const id = cells[i], it = id ? v.items[id] : undefined;
            return id
              ? <button key={i} type="button" className="ci-slot full" style={at(p)} onClick={() => change(id, -Math.min(stackOf(id), put.find((x) => x.id === id)!.count))} aria-label={`Место ${i + 1}: ${it?.name || 'предмет'}. Убрать`} title={`${it?.name || 'Предмет'}. Нажмите, чтобы убрать`}><Img src={it?.iconLink} alt="" size={52} /></button>
              : <span key={i} className="ci-slot" style={at(p)} aria-hidden="true" />;
          })}
          <button type="button" className={`ci-amulet ${amulet ? 'on' : ''}`} aria-pressed={amulet} onClick={() => setAmulet(!amulet)}>
            <Img src={v.items[AMULET_ID]?.iconLink} alt="" size={34} /><span>Амулет <b className="k-num">+{AMULET_PERCENT} %</b></span>
          </button>
        </div>

        <div className="ci-out" aria-live="polite">
          {put.length === 0 ? (
            <div className="ci-verdict"><b>Круг пуст</b><p>Добавьте предметы сами или возьмите готовый набор. Круг складывает базовые цены предметов, а не цены барахолки.</p></div>
          ) : res.recipe ? <Match m={res.recipe} v={v} /> : (
            <div className="ci-verdict">
              <b>{res.hours == null ? 'Круг это не оценит' : res.sixHourChance ? <>Ритуал 6 или {res.hours} ч</> : <>Ритуал {res.hours} ч</>}</b>
              <p>{res.hours == null ? (res.problems.some((p) => p.kind === 'notAccepted') ? 'Эти предметы в сумму не идут, причина указана ниже.' : 'У этих предметов нет базовой цены.')
                : res.sixHourChance ? `С шансом ${res.sixHourChance * 100} % ритуал займёт 6 часов и даст вещи для взятых квестов и следующих уровней убежища. Это шанс ритуала, а не конкретной вещи.`
                  : res.rare ? <>Сумма для редких вещей набрана. До шанса на 6-часовой ритуал не хватает {rub(res.toSixHour?.base)} базовой цены.</>
                    : <>До редких вещей не хватает {rub(res.toRare?.base)} базовой цены, до шанса на 6-часовой ритуал {rub(res.toSixHour?.base)}.</>}</p>
            </div>
          )}
          <div className="ci-sum"><span className="k-num">{num(res.value)} ₽</span><small>{amulet ? `сумма с амулетом, без него ${num(res.base)} ₽` : 'сумма базовых цен'}</small></div>
        </div>
        {res.problems.map((p, i) => (
          <p key={i} className="ci-warn">{p.kind === 'tooMany' ? 'Предметов больше, чем мест: в круг помещается пять.'
            : `${p.kind === 'notAccepted' ? 'Круг не принимает' : p.kind === 'noPrice' ? 'Нет базовой цены, в сумму не вошло' : 'Сумма примерная, она зависит от сборки и прочности'}: ${p.ids.map((id) => v.items[id]?.name || 'предмет').join(', ')}.`}</p>
        ))}
        {put.length > 0 && (
          <ul className="ci-list">
            {put.map((p) => {
              const it = v.items[p.id], base = basePriceOf(it);
              return (
                <li key={p.id}>
                  <button type="button" className="ci-name" onClick={() => it && v.onItem(it)}>{it?.name || 'Предмет'}<small>{base ? `${rub(base)} за штуку` : 'базовая цена неизвестна'}</small></button>
                  <span className="k-step">
                    <button type="button" onClick={() => change(p.id, -1)} aria-label={`Меньше: ${it?.name || 'предмет'}`}>−</button>
                    <b className="k-num">{p.count}</b>
                    <button type="button" onClick={() => change(p.id, 1)} aria-label={`Больше: ${it?.name || 'предмет'}`}>+</button>
                  </span>
                </li>
              );
            })}
            <li><button type="button" className="k-link" onClick={() => setPut([])}>Убрать всё</button></li>
          </ul>
        )}
      </div>

      <div className="ci-side">
        <Seg label="Что вы хотите сделать" value={tab} onChange={setTab} items={[['put', 'Кладу это'], ['want', 'Хочу вещь'], ['recipes', 'Рецепты']]} />
        {tab === 'put' && <PutTab v={v} list={list} mode={mode} amulet={amulet} player={player} onAdd={(it) => change(it.id, 1)} onPlan={(p) => { setPut(p.items.map(({ id, count }) => ({ id, count }))); bringUp('.ci-main'); }} />}
        {tab === 'want' && <WantTab v={v} list={list} mode={mode} tasks={tasks} done={done} faction={faction} onPut={putRecipe} onHigh={() => setTab('put')} />}
        {tab === 'recipes' && <RecipesTab v={v} mode={mode} onPut={putRecipe} />}
        <p className="k-note">{built ? '' : 'Круг у вас не построен, но считать можно уже сейчас. '}Пороги и составы рецептов собрали игроки: сама игра их не публикует.</p>
      </div>
    </div>
  );
}

/** Комната: стены теряются в темноте, на полу выжженный круг, свечи загораются по мере суммы */
function Room({ share, lit, recipe }: { share: number; lit: number; recipe: boolean }) {
  const pts = Array.from({ length: CANDLES }, (_, i) => ({ ...onRing(-90 + (i * 360) / CANDLES + 14, 1.13), i }));
  // Загораются от зрителя вглубь, поровну с двух сторон
  const order = [...pts].sort((a, b) => b.y - a.y).map((p) => p.i);
  const star = [0, 2, 4, 1, 3].map((i) => onRing(-90 + i * 72, 0.97)).map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L');
  const ring = (k: number) => `M${CX} ${CY - RY * k}A${RX * k} ${RY * k} 0 0 1 ${CX} ${CY + RY * k}A${RX * k} ${RY * k} 0 0 1 ${CX} ${CY - RY * k}`;
  return (
    <svg className="ci-room" viewBox="0 0 800 500" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="ci-glow" cx="50%" cy="64%" r="55%"><stop offset="0" className="g0" /><stop offset="1" className="g1" /></radialGradient>
        <radialGradient id="ci-flame"><stop offset="0" className="f0" /><stop offset="1" className="f1" /></radialGradient>
      </defs>
      <rect width="800" height="500" className="wall" />
      <g className="brick">{Array.from({ length: 9 }, (_, j) => <path key={j} d={`M0 ${j * 21 + 6}H800${Array.from({ length: 15 }, (_, i) => `M${i * 58 + (j % 2) * 29} ${j * 21 + 6}v21`).join('')}`} />)}</g>
      <path d="M0 195H800V500H0z" className="floor" />
      <path d="M0 195H800M400 195V500M230 195L60 500M570 195L740 500M90 195L-190 500M710 195L990 500M0 240H800M0 312H800M0 412H800" className="slab" />
      <path d="M322 195V62Q322 34 400 34T478 62V195z" className="niche" /><path d="M322 195V62Q322 34 400 34T478 62V195" className="arch" />
      <path d="M400 78V168M368 104H432M378 132L400 104L422 132M385 168Q400 150 415 168" className="sigil" />
      <path d="M96 20V150M118 20V118M688 20V132M712 20V164" className="chain" />
      <rect width="800" height="500" fill="url(#ci-glow)" className="glow" />
      <path d={ring(1)} className="ring" /><path d={ring(0.9)} className="ring thin" />
      <path d={`M${star}z`} className="star" />
      <path d={ring(1)} className={`arc ${recipe ? 'all' : ''}`} pathLength={100} strokeDasharray={`${recipe ? 100 : share * 100} 100`} />
      {[...pts].sort((a, b) => a.y - b.y).map((p) => {
        const on = order.indexOf(p.i) < lit, h = 15 + ((p.i * 7) % 5) * 4, s = 0.8 + (p.y - (CY - RY)) / 520;
        return (
          <g key={p.i} className={`candle ${on ? 'on' : ''}`} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${s.toFixed(2)})`} style={{ '--i': p.i % 5 } as CSSProperties}>
            <circle cy={-h - 6} r="42" fill="url(#ci-flame)" className="halo" />
            <ellipse rx="13" ry="5" className="wax2" /><path d={`M-7 0V${-h}Q0 ${-h - 4} 7 ${-h}V0Q0 4 -7 0z`} className="wax" /><path d={`M0 ${-h - 1}v-5`} className="wick" />
            <path d={`M0 ${-h - 19}C6 ${-h - 11} 5 ${-h - 4} 0 ${-h - 4}S-6 ${-h - 11} 0 ${-h - 19}z`} className="flame" />
          </g>
        );
      })}
    </svg>
  );
}

const Unsure = () => <Status kind="unsure">не подтверждено</Status>;
const outText = (r: CircleRecipe) => (r.kind === 'random' ? `Выйдет ${r.random || 'случайный предмет'}.` : r.kind === 'oneOf' ? 'Выйдет один вариант из этих.' : null);

function Outputs({ r, v }: { r: CircleRecipe; v: HideoutView }) {
  const text = outText(r);
  return (
    <>
      {text && <p className="k-note">{text}</p>}
      {r.outputs.map((o, i) => (
        <div key={i} className="k-items rows">{Object.entries(o).map(([id, n]) => <ItemTile key={id} item={v.items[id]} count={n > 1 ? `${n} шт.` : undefined} onClick={v.items[id] && (() => v.onItem(v.items[id]))} />)}</div>
      ))}
    </>
  );
}

function Match({ m, v }: { m: RecipeMatch; v: HideoutView }) {
  return (
    <div className="ci-verdict">
      <b>Это рецепт, {hours(m.seconds)}</b>
      {m.reliability === 'B' && <p><Unsure /> Рецепт есть только в одном источнике. Проверьте его, прежде чем жертвовать дорогое.</p>}
      <p>{m.repeatable ? 'Можно повторять.' : 'Срабатывает один раз.'} Обычной награды не будет.</p>
      <Outputs r={m.recipe} v={v} />
    </div>
  );
}

/** Поиск предмета: до восьми совпадений, точное начало названия — выше */
function Finder({ list, onPick, placeholder, ok, note }: { list: Item[]; onPick: (it: Item) => void; placeholder: string; ok?: (it: Item) => boolean; note?: (it: Item) => string }) {
  const [q, setQ] = useState('');
  const nq = norm(q.trim());
  const found = useMemo(() => {
    if (nq.length < 2) return [];
    const rank = (it: Item) => { const n = norm(it.name), s = norm(it.shortName || ''); return s === nq ? 0 : n.startsWith(nq) || s.startsWith(nq) ? 1 : n.includes(nq) || s.includes(nq) ? 2 : 9; };
    return list.map((it) => ({ it, r: rank(it) })).filter((x) => x.r < 9 && (!ok || ok(x.it))).sort((a, b) => a.r - b.r || a.it.name.length - b.it.name.length).slice(0, 8);
  }, [nq, list]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="ci-find">
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {nq.length >= 2 && (found.length === 0 ? <p className="k-note">Ничего не нашлось. Попробуйте другое название.</p> : (
        <ul className="k-pick">
          {found.map(({ it }) => (
            <li key={it.id}><button type="button" onClick={() => { onPick(it); setQ(''); }}><Img src={it.iconLink} alt="" size={36} /><span className="k-grow">{it.name}{note && <small>{note(it)}</small>}</span></button></li>
          ))}
        </ul>
      ))}
    </div>
  );
}

function PutTab({ v, list, mode, amulet, player, onAdd, onPlan }: {
  v: HideoutView; list: Item[]; mode: GameMode; amulet: boolean; player: Player | null; onAdd: (it: Item) => void; onPlan: (p: Plan) => void;
}) {
  const [target, setTarget] = useState<'six' | 'rare'>('six');
  const [own, setOwn] = useState(false);
  const hasOwn = Object.keys(v.have).length > 0;
  const plans = useMemo(() => suggestSacrifice({ items: list, amulet, mode, target: target === 'six' ? SIX_HOUR_MIN : RARE_MIN, player: player || undefined, owned: own ? v.have : undefined }),
    [list, amulet, mode, target, player, own, v.have]);
  return (
    <>
      <Finder list={list} onPick={onAdd} placeholder="Найти предмет и положить в круг" ok={(it) => !notAccepted(it.id)} note={(it) => { const b = basePriceOf(it); return b ? `Базовая цена ${rub(b)}` : 'Базовая цена неизвестна'; }} />
      <Section title="Подобрать дешёвый набор">
        <Seg label="На какую сумму" value={target} onChange={setTarget} items={[['six', 'На 400 тыс.'], ['rare', 'На 350 тыс.']]} />
        <p className="k-note">{target === 'six' ? 'Даёт шанс 25 % на 6-часовой ритуал, иначе 14 часов.' : 'Даёт редкие вещи за 14 часов.'} В наборе есть запас 1 % на случай, если цены изменились.</p>
        {hasOwn && <label className="k-check"><input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} /> Сначала брать то, что уже есть у меня</label>}
        {plans.length === 0 && <p className="k-note">Собрать не из чего: на предметы сейчас нет цен.</p>}
        <ul className="ci-plans">
          {plans.map((p, i) => (
            <li key={i}>
              <span className="ci-icons">{p.items.map((x) => <Img key={x.id} src={v.items[x.id]?.iconLink} alt="" size={36} />)}</span>
              <span className="k-grow">
                {p.items.map((x) => <span key={x.id} className="ci-line">{v.items[x.id]?.name}<b className="k-num"> × {x.count}</b>{x.owned > 0 && <small> есть {x.owned}</small>}</span>)}
                <small>{p.spend > 0 ? <>Купить за {rub(p.spend)}</> : 'Всё уже есть'}, круг засчитает {rub(p.value)}</small>
              </span>
              <button type="button" className="btn ghost small" onClick={() => onPlan(p)}>Положить</button>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

function WantTab({ v, list, mode, tasks, done, faction, onPut, onHigh }: {
  v: HideoutView; list: Item[]; mode: GameMode; tasks: Task[]; done: Record<string, true>; faction: string; onPut: (r: CircleRecipe) => void; onHigh: () => void;
}) {
  const [want, setWant] = useState<Item | null>(null);
  const r = useMemo(() => (want ? wantItem(want.id, { tasks, stations: v.stations, done, mode, faction }) : null), [want, tasks, v.stations, done, mode, faction]);
  const traderOf = (id: string) => tasks.find((t) => t.id === id)?.trader;
  return (
    <>
      <Finder list={list} onPick={setWant} placeholder="Что вы хотите получить" />
      {!want && <p className="k-note">Найдите вещь. Сайт покажет рецепт, если он есть, или скажет, может ли она выйти в 6-часовом ритуале.</p>}
      {want && r && (
        <div className="ci-want">
          <div className="ci-want-head"><Img src={want.iconLink} alt="" size={48} /><h3>{want.name}</h3></div>
          {r.recipes.length > 0 ? (
            <Section title="Есть рецепт">{r.recipes.map((m, i) => <RecipeRow key={i} r={m.recipe} v={v} onPut={onPut} />)}</Section>
          ) : <p>Рецепта на эту вещь нет.</p>}
          <Section title="6-часовой ритуал">
            {r.sixHour.never ? <p>По данным игроков, эта вещь в 6-часовом ритуале не выходит.</p>
              : r.sixHour.possible ? <>
                <p>Может выйти: она нужна вам сейчас. Положите набор на 400 000 ₽, и с шансом 25 % пройдёт 6-часовой ритуал. Какая из нужных вещей выйдет, заранее неизвестно.</p>
                <button type="button" className="btn" onClick={onHigh}>Подобрать набор</button>
              </> : r.sixHour.reasons.length > 0 ? <p>Пока не выйдет: сначала возьмите квест, для которого она нужна.</p>
                : <p>Не выйдет: сейчас она не нужна ни для взятых квестов, ни для следующего уровня станций.</p>}
            {r.sixHour.reasons.length > 0 && <ul className="ci-why">
              {r.sixHour.reasons.map((x) => (
                <li key={x.kind + x.id}>{x.kind === 'quest' ? <a className="link" href="#/quests" onClick={() => showQuest(x.name, traderOf(x.id))}>Квест «{x.name}»</a> : <>{x.name}, уровень {x.level}</>}: {x.count} шт.{x.fir ? ', найденные в рейде' : ''}{x.kind === 'quest' && !x.active ? '. Не отмечен взятым' : ''}</li>
              ))}
            </ul>}
          </Section>
          <Section title="Обычный ритуал"><p>Может ли эта вещь выйти за 12 или 14 часов, неизвестно: шансы не публиковал никто.</p></Section>
        </div>
      )}
    </>
  );
}

function RecipeRow({ r, v, onPut }: { r: CircleRecipe; v: HideoutView; onPut: (r: CircleRecipe) => void }) {
  return (
    <div className="ci-recipe">
      <div className="ci-recipe-in">
        <div><h5>Положить</h5>
        <div className="k-items rows">{Object.entries(r.in).map(([id, n]) => <ItemTile key={id} item={v.items[id]} count={n > 1 ? `${n} шт.` : undefined} onClick={v.items[id] && (() => v.onItem(v.items[id]))} />)}</div></div>
        <div><h5>Получите</h5>
        <Outputs r={r} v={v} /></div>
      </div>
      <div className="ci-recipe-foot">
        <span>{hours(r.sec)}, {r.repeatable ? 'можно повторять' : 'один раз'}</span>{r.rel === 'B' && <Unsure />}
        <button type="button" className="btn ghost small" onClick={() => onPut(r)}>Положить в круг</button>
      </div>
      {r.quest && <p className="k-note">Для квеста «{r.quest}».</p>}
    </div>
  );
}

const STEP = 12;
function RecipesTab({ v, mode, onPut }: { v: HideoutView; mode: GameMode; onPut: (r: CircleRecipe) => void }) {
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(STEP);
  const nq = norm(q.trim());
  const list = useMemo(() => CIRCLE_RECIPES
    .filter((r) => !r.modes || (r.modes as string[]).includes(mode))
    .filter((r) => !nq || [...Object.keys(r.in), ...r.outputs.flatMap(Object.keys), ...(r.pool || [])].some((id) => norm(`${v.items[id]?.name || ''} ${v.items[id]?.shortName || ''}`).includes(nq)))
    .sort((a, b) => a.rel.localeCompare(b.rel)), [mode, nq, v.items]);
  return (
    <>
      <input className="search" type="search" value={q} onChange={(e) => { setQ(e.target.value); setLimit(STEP); }} placeholder="Что положить или что получить" aria-label="Поиск по рецептам" />
      <p className="k-note">Состав должен совпасть точно. «Не подтверждено» значит, что рецепт есть только в одном источнике.</p>
      {list.length === 0 && <RefEmpty text="Такого рецепта нет" hint="Попробуйте другое название." onReset={() => setQ('')} />}
      {list.slice(0, limit).map((r, i) => <RecipeRow key={i} r={r} v={v} onPut={onPut} />)}
      <MoreButton shown={Math.min(limit, list.length)} total={list.length} step={STEP} onMore={() => setLimit(limit + STEP)} />
    </>
  );
}
