// Одно правило «квесты на карте» для «Обзора», «Рейда», «Квестов» и «Карт».
// Квест на карте — открытый сейчас (questAvail = open, своя фракция), у которого эта карта есть среди локаций:
// основная карта или карта любой цели, в том числе необязательной. Ночные и «21+» варианты — одна карта.
// Отмеченные цели не учитываем: по ним у Task нет карт. Точки на схеме — отдельное число (pointsOn).

/** Варианты одной локации — одна карта плана: «Ночной Завод», «Завод (ночь)» → «Завод»,
 *  «Эпицентр 21+» → «Эпицентр», «Лаборатория (Dark)» → «Лаборатория», «… (заражённая)» → без пометки. */
export function canonMap(name: string): string {
  let s = (name || '').trim();
  s = s.replace(/\s*\((ночь|dark|заражённая|зараженная)\)\s*$/i, '');
  s = s.replace(/\s*\d+\+$/, '');
  s = s.replace(/^ночн(ой|ая|ое)\s+/i, '');
  // «завод» после «Ночной » — с большой буквы, как в остальных названиях
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export type TaskMaps = { map: string | null; maps?: string[] };

/** Локации квеста без вариантов и повторов. В старом кэше (до поля maps) — только основная карта. */
export function questMaps(t: TaskMaps): string[] {
  return [...new Set((t.maps ?? (t.map ? [t.map] : [])).map(canonMap).filter(Boolean))];
}

/** Открытые сейчас квесты карты (name — название карты, можно вариант). openIds — questAvail.openTaskIds */
export function questsOnMap<T extends TaskMaps & { id: string }>(tasks: T[], openIds: ReadonlySet<string>, name: string): T[] {
  const map = canonMap(name);
  return map ? tasks.filter((t) => openIds.has(t.id) && questMaps(t).includes(map)) : [];
}

export type MapGroup<T> = { map: string; tasks: T[] };

/** Открытые сейчас квесты по всем картам: где больше — выше, при равенстве по алфавиту.
 *  Квест на нескольких картах входит в каждую; any — без привязки к карте. */
export function questsByMap<T extends TaskMaps & { id: string }>(tasks: T[], openIds: ReadonlySet<string>): { maps: MapGroup<T>[]; any: T[] } {
  const per = new Map<string, T[]>();
  const any: T[] = [];
  for (const t of tasks) {
    if (!openIds.has(t.id)) continue;
    const names = questMaps(t);
    if (!names.length) any.push(t);
    for (const m of names) { const l = per.get(m); if (l) l.push(t); else per.set(m, [t]); }
  }
  const maps = [...per].map(([map, list]) => ({ map, tasks: list }))
    .sort((a, b) => b.tasks.length - a.tasks.length || a.map.localeCompare(b.map, 'ru'));
  return { maps, any };
}

type MapPoint = { map: string; pos: { x: number; z: number; y?: number } };

/** Точки цели на схеме карты: свои и вариантов той же локации (у дневного и ночного Завода одна схема).
 *  В данных точка обычно записана на каждый вариант — совпавшие по координатам не повторяем. */
export function pointsOn<P extends MapPoint>(points: P[], mapId: string, variantIds: ReadonlySet<string>): P[] {
  const at = (p: P) => `${Math.round(p.pos.x)}:${Math.round(p.pos.z)}:${Math.round(p.pos.y ?? 0)}`;
  const out = points.filter((p) => p.map === mapId);
  const seen = new Set(out.map(at));
  for (const p of points) {
    if (p.map === mapId || !variantIds.has(p.map) || seen.has(at(p))) continue;
    seen.add(at(p)); out.push(p);
  }
  return out;
}
