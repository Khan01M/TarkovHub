// Общее для «Убежища» и «Торговцев»: запас предметов, окно предмета, сведения об игроке, условия доступа и переход к квесту.
import { useCallback, useMemo, useState } from 'react';
import { useData } from '../../ui';
import { getGameMode, loadHideout, loadItems, loadTasks, loadTraders, num } from '../../api';
import type { Item, Trader } from '../../api';
import { useProgress } from '../../progress';
import { useProgressState } from '../ItemModal';
import type { NeedsState } from '../ItemModal';
import { computeNeeds } from '../../needs';
import { createPlayer } from '../../traderStock';
import type { Player, Req as StockReq } from '../../traderStock';
import { useShared, useStored, K } from '../../storage';
import type { Req } from '../kit';

const NO_HAVE = {};
/** Сколько предметов уже есть — только на этом устройстве, отдельно для PvP и PvE */
export function useHave(mode: string) {
  const [have, update, haveState] = useShared<Record<string, number>>(`have:${mode}`, NO_HAVE);
  const setHave = useCallback((id: string, n: number) => update((h) => {
    const next = { ...h };
    if (n > 0) next[id] = Math.min(99999, Math.floor(n)); else delete next[id];
    return next;
  }), [update]);
  return { have, setHave, haveState };
}

/** Данные, прогресс и окно предмета — одинаково для обеих страниц */
export function useWorld() {
  const mode = getGameMode();
  const hideout = useData(loadHideout), tasks = useData(loadTasks), items = useData(loadItems), traders = useData(loadTraders);
  const progress = useProgress(mode);
  const { done } = progress;
  const [faction] = useStored('questsFaction', '');
  const byId = useMemo(() => {
    const m: Record<string, Item> = {};
    for (const it of items.data?.items || []) m[it.id] = it;
    return m;
  }, [items.data]);
  // Игрок нужен для крафтов и ассортимента; без квестов или торговцев доступ не посчитать
  const player = useMemo(() => (tasks.data && traders.data ? createPlayer({ done, tasks: tasks.data.tasks, traders: traders.data.traders, faction }) : null),
    [done, tasks.data, traders.data, faction]);
  const [open, setOpen] = useState<Item | null>(null);
  const isOpen = !!open, ps = useProgressState(progress);
  // Для окна предмета — все невыполненные квесты и все непостроенные уровни, как на других страницах
  const modalNeeds = useMemo<NeedsState>(() => {
    if (!isOpen) return null;
    if (tasks.error || hideout.error || ps === 'error') return 'error';
    if (!tasks.data || !hideout.data || ps === 'loading') return null;
    return computeNeeds({ tasks: tasks.data.tasks, stations: hideout.data.stations, done, faction, scope: 'all' });
  }, [isOpen, ps, tasks.data, tasks.error, hideout.data, hideout.error, done, faction]);
  return { mode, hideout, tasks, items, traders, progress, faction, byId, player, open, setOpen, modalNeeds };
}
export type World = ReturnType<typeof useWorld>;

/** Квест на «Квестах»: поиск по названию у его торговца, без прочих фильтров (как в общем поиске сайта) */
export function showQuest(name: string, trader?: string) {
  try {
    sessionStorage.setItem(K.quests.q, name);
    for (const k of [K.quests.map, K.quests.kappa, K.quests.hideDone, K.quests.friendsDone]) sessionStorage.removeItem(k);
    localStorage.setItem('questsScope', 'all');
    if (trader) localStorage.setItem('questsTrader', trader);
  } catch { /* хранилище недоступно — просто откроем «Квесты» */ }
}

const CUR: Record<string, string> = { RUB: '₽', USD: '$', EUR: '€' };
export const cash = (n: number, currency = 'RUB') => `${num(n)} ${CUR[currency] || currency}`;
export const traderHref = (t?: Trader) => (t ? `#/traders/${t.slug || t.id}` : '#/traders');

/** Условия доступа из расчёта — в строки списка: что сделано, чего не хватает и куда за этим идти */
export function accessReqs(reqs: StockReq[], player: Player): Req[] {
  return reqs.map((r): Req => {
    if (r.kind === 'loyalty') {
      const need = [
        r.playerLevel > 1 && `уровень ЧВК ${r.playerLevel}`,
        r.reputation !== 0 && `репутация ${num(r.reputation, 2)}`,
        r.commerce > 0 && `оборот ${cash(r.commerce)}`,
      ].filter(Boolean).join(', ');
      return {
        ok: r.ok, text: `${r.trader}: лояльность ${r.level}`,
        note: r.ok ? undefined : `${need ? `Нужны: ${need}. ` : ''}${r.current == null ? 'Ваша лояльность не указана.' : `Сейчас у вас ${r.current}.`}`,
      };
    }
    if (r.kind === 'quest') {
      const trader = player.tasks.get(r.id)?.trader;
      return {
        ok: r.ok, text: `Квест «${r.name}»`, href: '#/quests', before: () => showQuest(r.name, trader),
        note: r.ok ? undefined : [trader, r.opensTrader ? 'открывает самого торговца' : r.onStart ? 'достаточно взять квест' : r.active ? 'уже взят, осталось сдать' : 'нужно выполнить'].filter(Boolean).join(': '),
      };
    }
    if (r.kind === 'station') return { ok: r.ok, text: `${r.station}: уровень ${r.level}`, note: r.ok ? undefined : r.built ? `Сейчас построен ${r.built}` : 'Сейчас не построен' };
    return { ok: null, text: `Издание игры: ${r.editions.join(', ')}`, note: 'Сайт не знает, какое издание у вас.' };
  });
}
