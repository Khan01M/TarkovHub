// Круг сектантов: оценка жертвы, подбор дешёвого набора и ответ «как получить эту вещь».
//
// Круг складывает базовые цены (basePrice, не цену барахолки); Sacred Amulet в своём слоте даёт +15 %.
// Совпал рецепт — выходит он, обычной награды нет. Пороги и рецепты — данные сообщества (вики, cultistcircle.com),
// игра их не публикует. Официально известен только шанс 25 % на 6-часовой ритуал (патч 0.15); шанса на конкретную
// вещь нет ни в одном источнике, поэтому здесь его тоже нет.
import type { GameMode, Item, Station, Task } from './api';
import { BASE_PRICE_FALLBACK, CIRCLE_RECIPES, NEVER_SIX_HOUR, NOT_ACCEPTED, type CircleRecipe } from './cultistRecipes';
import { builtLevel, MONEY } from './needs';
import { openTaskIds } from './questAvail';
import { buyPrice, type Marks, type Player } from './traderStock';

export type { CircleRecipe } from './cultistRecipes';

export const MAX_SLOTS = 5;
/** С этой суммы — 14 часов, редкие и ценные вещи */
export const RARE_MIN = 350_001;
/** С этой суммы — 25 % на 6-часовой ритуал (вещи под активные квесты и модули), иначе 14 часов */
export const SIX_HOUR_MIN = 400_000;
export const SIX_HOUR_CHANCE = 0.25;
export const AMULET_PERCENT = 15;
export const AMULET_ID = '64d0b40fbe2eed70e254e2d4';

/** Обычное время ритуала: до max включительно — hours */
export const TIERS: { max: number; hours: number }[] = [
  { max: 10_000, hours: 2 }, { max: 25_000, hours: 3 }, { max: 50_000, hours: 4 }, { max: 100_000, hours: 5 },
  { max: 200_000, hours: 8 }, { max: 350_000, hours: 12 }, { max: Infinity, hours: 14 },
];

export type CircleItem = { id: string; count: number };

/** Базовая цена; null — неизвестна. В pve у части вещей стоит 0 — берём из запасной таблицы */
export const basePriceOf = (item: Item | undefined): number | null =>
  (item && (item.basePrice || BASE_PRICE_FALLBACK[item.id])) || null;

// Целые числа: 1.15 в двоичной дроби неточно и на самой границе ошибается на рубль
const boosted = (base: number, amulet: boolean) => (amulet ? Math.floor((base * (100 + AMULET_PERCENT)) / 100) : base);
/** Сколько базовой цены нужно положить, чтобы дотянуть до порога */
export const baseNeeded = (target: number, amulet: boolean): number =>
  (amulet ? Math.ceil((target * 100) / (100 + AMULET_PERCENT)) : target);

/** Круг не принимает (по списку сообщества; деньги — тоже) */
export const notAccepted = (id: string): boolean => NOT_ACCEPTED.has(id) || !!MONEY[id];

// ---------- рецепты ----------
export type RecipeMatch = {
  recipe: CircleRecipe; seconds: number;
  /** A — две площадки сообщества, B — одна: перед дорогой жертвой предупредить */
  reliability: 'A' | 'B';
  repeatable: boolean; outcome: CircleRecipe['kind'];
};
const asMatch = (recipe: CircleRecipe): RecipeMatch =>
  ({ recipe, seconds: recipe.sec, reliability: recipe.rel, repeatable: recipe.repeatable, outcome: recipe.kind });
const inMode = (r: CircleRecipe, mode: GameMode) => !r.modes || r.modes.includes(mode);

function totals(put: CircleItem[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of put) if (p.count > 0) m.set(p.id, (m.get(p.id) || 0) + p.count);
  return m;
}

/** Рецепт, состав которого точно совпал с вложенным */
function findRecipe(sum: Map<string, number>, mode: GameMode): RecipeMatch | null {
  const r = CIRCLE_RECIPES.find((x) => {
    const need = Object.entries(x.in);
    return inMode(x, mode) && need.length === sum.size && need.every(([id, n]) => sum.get(id) === n);
  });
  return r ? asMatch(r) : null;
}

// ---------- оценка ----------
/** value — сколько не хватает до порога, base — сколько базовой цены для этого добавить */
export type Missing = { value: number; base: number };
export type CircleProblem = { kind: 'tooMany' } | { kind: 'notAccepted' | 'noPrice' | 'approximate'; ids: string[] };
export type CircleResult = {
  base: number; value: number; slots: number;
  hours: number | null; sixHourChance: number; rare: boolean;
  toRare: Missing | null; toSixHour: Missing | null;
  /** Не null — обычной награды не будет, часы и шанс к этой жертве не относятся */
  recipe: RecipeMatch | null;
  problems: CircleProblem[];
};

// Сумма зависит от сборки, прочности и вложенного — по одной basePrice получается примерно
const VARIABLE = ['gun', 'preset', 'armor', 'rig', 'helmet'];

export function evaluateCircle(put: CircleItem[], { items, amulet, mode }: { items: Item[]; amulet: boolean; mode: GameMode }): CircleResult {
  const sum = totals(put);
  const byId = new Map(items.filter((i) => sum.has(i.id)).map((i) => [i.id, i]));
  const recipe = findRecipe(sum, mode);
  const bad: string[] = [], noPrice: string[] = [], approx: string[] = [];
  let base = 0, slots = 0;
  for (const [id, count] of sum) {
    const it = byId.get(id);
    slots += Math.ceil(count / (it?.stack || 1));
    // Часть вещей круг берёт только внутри своего рецепта; вне его они не лягут, в сумму не идут
    if (!recipe && notAccepted(id)) { bad.push(id); continue; }
    const b = basePriceOf(it);
    if (b == null) { noPrice.push(id); continue; }
    if (it!.types.some((t) => VARIABLE.includes(t))) approx.push(id);
    base += b * count;
  }
  const value = boosted(base, amulet);
  const missing = (target: number): Missing | null =>
    (value >= target ? null : { value: target - value, base: baseNeeded(target, amulet) - base });
  const problems: CircleProblem[] = [];
  if (slots > MAX_SLOTS) problems.push({ kind: 'tooMany' });
  if (bad.length) problems.push({ kind: 'notAccepted', ids: bad });
  if (noPrice.length) problems.push({ kind: 'noPrice', ids: noPrice });
  if (approx.length) problems.push({ kind: 'approximate', ids: approx });
  return {
    base, value, slots,
    hours: value > 0 ? TIERS.find((t) => value <= t.max)!.hours : null,
    sixHourChance: value >= SIX_HOUR_MIN ? SIX_HOUR_CHANCE : 0,
    rare: value >= RARE_MIN, toRare: missing(RARE_MIN), toSixHour: missing(SIX_HOUR_MIN),
    recipe, problems,
  };
}

// ---------- подбор набора ----------
/** price — рыночная цена за штуку (null — своя вещь, купить негде); owned — сколько из count своих */
export type PlanItem = CircleItem & { base: number; price: number | null; owned: number };
export type Plan = { items: PlanItem[]; base: number; value: number; spend: number };

// Не предлагаем: сумма зависит от сборки и прочности (оружие, броня), нужны игроку (ключи, медицина, кейсы)
// или это расходники, которые дороже своей базовой цены
const SKIP_TYPES = new Set([
  'gun', 'preset', 'ammo', 'ammoBox', 'grenade', 'armor', 'armorPlate', 'rig', 'helmet', 'backpack', 'wearable', 'mods',
  'keys', 'meds', 'injectors', 'container', 'specialSlot', 'markedOnly',
]);
/** Барахолка: меньше предложений — цена случайная и вещь может не купиться */
const MIN_FLEA_OFFERS = 5;
/** Шаг, до которого округляем базовые цены при переборе (вниз, так что порог не пострадает) */
const STEP = 100;

type Cand = { id: string; base: number; price: number; market: number | null; max: number; own: boolean };

function candidates(items: Item[], player: Player | undefined, owned: Record<string, number>, skip: Set<string>): Cand[] {
  const out: Cand[] = [];
  for (const it of items) {
    const base = basePriceOf(it);
    if (!base || skip.has(it.id) || notAccepted(it.id) || it.types.some((t) => SKIP_TYPES.has(t))) continue;
    const buy = buyPrice(it, player);
    const mine = Math.min(MAX_SLOTS, Math.floor(owned[it.id] || 0));
    // Свои вещи бесплатны, но при равной сумме пусть уйдут дешёвые: цена с весом 1/1000
    if (mine > 0) out.push({ id: it.id, base, price: (buy?.price ?? base) / 1000, market: buy?.price ?? null, max: mine, own: true });
    if (!buy || (buy.via === 'flea' && it.fleaCount != null && it.fleaCount < MIN_FLEA_OFFERS)) continue;
    out.push({ id: it.id, base, price: buy.price, market: buy.price, max: Math.min(MAX_SLOTS, buy.limit || MAX_SLOTS), own: false });
  }
  // Убираем заведомо худшие: есть вещь без ограничения количества и не дешевле по базе, и не дороже по цене
  out.sort((a, b) => a.price - b.price || b.base - a.base);
  let top = 0;
  return out.filter((c) => {
    if (c.base <= top) return false;
    if (c.max >= MAX_SLOTS) top = c.base;
    return true;
  });
}

type Pick = { cand: Cand; count: number; prev: Pick | null };

/** Самый дешёвый набор до MAX_SLOTS вещей с суммой не меньше need (рюкзак по шагам STEP) */
function cheapest(cands: Cand[], need: number): Pick | null {
  const top = Math.ceil(need / STEP);
  const cost = Array.from({ length: MAX_SLOTS + 1 }, () => new Float64Array(top + 1).fill(Infinity));
  const via = Array.from({ length: MAX_SLOTS + 1 }, () => new Array<Pick | null>(top + 1).fill(null));
  cost[0][0] = 0;
  for (const c of cands) {
    const w = Math.floor(c.base / STEP);
    if (!w) continue;
    // Сверху вниз: слои с меньшим числом вещей ещё без этого кандидата
    for (let k = MAX_SLOTS; k > 0; k--) {
      for (let n = 1; n <= Math.min(k, c.max); n++) {
        const from = cost[k - n], add = c.price * n;
        for (let b = 0; b <= top; b++) {
          if (from[b] === Infinity) continue;
          const to = Math.min(top, b + w * n);
          if (from[b] + add < cost[k][to]) { cost[k][to] = from[b] + add; via[k][to] = { cand: c, count: n, prev: via[k - n][b] }; }
        }
      }
    }
  }
  let best = 0;
  for (let k = 1; k <= MAX_SLOTS; k++) if (cost[k][top] < (best ? cost[best][top] : Infinity)) best = k;
  return best ? via[best][top] : null;
}

function toPlan(pick: Pick, amulet: boolean): Plan {
  const m = new Map<string, PlanItem>();
  let spend = 0;
  for (let p: Pick | null = pick; p; p = p.prev) {
    const x = m.get(p.cand.id) || { id: p.cand.id, count: 0, base: p.cand.base, price: p.cand.market, owned: 0 };
    x.count += p.count;
    if (p.cand.own) x.owned += p.count; else spend += p.cand.price * p.count;
    m.set(p.cand.id, x);
  }
  const list = [...m.values()].sort((a, b) => b.base * b.count - a.base * a.count);
  const base = list.reduce((s, x) => s + x.base * x.count, 0);
  return { items: list, base, value: boosted(base, amulet), spend: Math.round(spend) };
}

export type SuggestOptions = {
  items: Item[]; amulet: boolean; mode: GameMode;
  /** Порог, по умолчанию 400 000 */
  target?: number;
  /** С игроком — только доступные ему торговцы */
  player?: Player;
  /** «Есть у меня»: id → сколько */
  owned?: Record<string, number>;
  exclude?: string[];
  /** Запас сверх порога, по умолчанию 1 %: цены в игре могли поправить */
  margin?: number;
  limit?: number;
};

/** Дешёвые наборы под порог: первый — самый дешёвый, следующие — без главной вещи предыдущих. [] — собрать не из чего */
export function suggestSacrifice(o: SuggestOptions): Plan[] {
  const need = baseNeeded(Math.ceil((o.target ?? SIX_HOUR_MIN) * (1 + (o.margin ?? 0.01))), o.amulet);
  const skip = new Set(o.exclude || []);
  const out: Plan[] = [];
  // Каждый проход выбрасывает одну вещь, так что цикл конечен; потолок — на случай странных данных
  for (let i = 0; i < 20 && out.length < (o.limit ?? 3); i++) {
    const pick = cheapest(candidates(o.items, o.player, o.owned || {}, skip), need);
    if (!pick) break;
    const plan = toPlan(pick, o.amulet);
    // Набор совпал с рецептом — выйдет рецепт, а не обычная награда
    if (!findRecipe(totals(plan.items), o.mode)) out.push(plan);
    skip.add(plan.items[0].id);
  }
  return out;
}

// ---------- «хочу вещь» ----------
/** active: false — квест открыт, но не отмечен взятым: пока не взят, круг его не учитывает */
export type WantReason = { kind: 'quest' | 'hideout'; id: string; name: string; count: number; fir: boolean; level?: number; active: boolean };
export type WantResult = {
  recipes: RecipeMatch[];
  sixHour: { possible: boolean; never: boolean; reasons: WantReason[] };
  /** Выпадет ли обычной наградой (12–14 ч) — никто не публиковал */
  random: 'unknown';
};

export function wantItem(id: string, { tasks, stations, done, mode, faction = '' }: {
  tasks: Task[]; stations: Station[]; done: Marks; mode: GameMode; faction?: string;
}): WantResult {
  const recipes = CIRCLE_RECIPES
    .filter((r) => inMode(r, mode) && (r.outputs.some((x) => x[id]) || r.pool?.includes(id)))
    .map(asMatch)
    .sort((a, b) => a.reliability.localeCompare(b.reliability) || a.seconds - b.seconds);
  const reasons: WantReason[] = [];
  const open = openTaskIds(tasks, done, faction);
  for (const t of tasks) {
    if (!open.has(t.id)) continue;
    for (const o of t.objectives) {
      if (o.optional || done['o:' + o.id] || !o.give?.items.includes(id)) continue;
      reasons.push({ kind: 'quest', id: t.id, name: t.name, count: o.give.count, fir: o.give.fir, active: !!done['a:' + t.id] });
    }
  }
  for (const s of stations) {
    const next = s.levels.find((l) => l.level === builtLevel(s, done as Record<string, true>) + 1);
    for (const r of next?.items || []) {
      if (r.id === id) reasons.push({ kind: 'hideout', id: s.id, name: s.name, level: next!.level, count: r.count, fir: r.fir, active: true });
    }
  }
  reasons.sort((a, b) => Number(b.active) - Number(a.active));
  const never = NEVER_SIX_HOUR.has(id);
  return { recipes, sixHour: { possible: !never && !notAccepted(id) && reasons.some((r) => r.active), never, reasons }, random: 'unknown' };
}
