// «Вместе с…» на вкладке «Квесты»: квесты, которые сейчас взяты и у меня, и у выбранных тиммейтов.
// «Взят» — отметка «a:<id>» (ставит импорт логов игры). Выполненный квест взятым не считается,
// даже если отметка «a:» осталась после ручной галочки.

type Marks = { has(key: string): boolean };

export const isTaken = (marks: Marks, id: string) => marks.has('a:' + id) && !marks.has(id);

/** Квесты из taskIds, взятые у меня и у каждого из mates. Без тиммейтов — пустое множество. */
export function takenByAll(taskIds: string[], me: Marks, mates: Marks[]): Set<string> {
  const out = new Set<string>();
  if (!mates.length) return out;
  for (const id of taskIds) if (isTaken(me, id) && mates.every((m) => isTaken(m, id))) out.add(id);
  return out;
}

/** Сохранённый выбор («id1,id2») → id тех, кто сейчас есть в команде (кроме меня). */
export function parsePicked(stored: string, mateIds: string[]): string[] {
  const ids = new Set(mateIds);
  return [...new Set(stored.split(',').map((s) => s.trim()).filter((s) => ids.has(s)))];
}

/** Включить/выключить тиммейта в выборе, результат — строка для localStorage. */
export function togglePicked(stored: string, id: string, mateIds: string[]): string {
  const cur = parsePicked(stored, mateIds);
  return (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]).join(',');
}
