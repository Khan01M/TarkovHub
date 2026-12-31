// Данные блоков «сейчас»: открытые квесты с картами, числа по картам и общая выбранная карта. Одни и те же на всех страницах.
import { useMemo } from 'react';
import { useData } from '../../ui';
import { getGameMode, loadMaps, loadTasks } from '../../api';
import { useProgress } from '../../progress';
import { loadQuestData, useOpenTaskIds } from '../../questdata';
import { useCurrentMap } from '../../currentMap';
import { questMaps, questsByMap } from '../../mapQuests';
import type { MapRow, CurTask } from './shared';

const NO_MAPS: never[] = [];

export function useNow() {
  const mode = getGameMode();
  const { data, error, loading } = useData(loadQuestData);
  const progress = useProgress(mode);

  // Текущие = открытые сейчас у торговцев (то же правило, что на странице «Квесты»)
  const open = useOpenTaskIds(progress.done);
  const openIds = open.ids;
  // Локации квестов — из общего списка: правило «квесты на карте» одно на все страницы
  const tasks = useData(loadTasks).data?.tasks;
  const current = useMemo<CurTask[]>(() => {
    if (!data || !openIds) return [];
    const maps = new Map((tasks || []).map((t) => [t.id, questMaps(t)]));
    return data.tasks.filter((t) => openIds.has(t.id)).map((t) => ({ ...t, maps: maps.get(t.id) }));
  }, [data, openIds, tasks]);
  const mapRows = useMemo<MapRow[]>(() => (tasks && openIds ? questsByMap(tasks, openIds).maps.map((g) => ({ name: g.map, tasks: g.tasks.length })) : []), [tasks, openIds]);
  // Карта общая с «Рейдом» и «Картами». Лучшую считаем, только когда отметки уже загружены
  const maps = useData(loadMaps).data?.maps;
  const cur = useCurrentMap(maps || NO_MAPS, mode, progress.loading || progress.loadError ? '' : mapRows[0]?.name);
  return { mode, data, error, loading, progress, open, openIds, current, cur, mapRows };
}
