// Мелкая логика вкладки «Квесты», вынесенная ради тестов.

// Только что отмеченные квесты держим в списке, пока не сменились фильтры (key — снимок фильтров).
// Значение — был ли квест «взят» в момент первой отметки: по нему сортируем, чтобы карточка не прыгала.
export type Held = { key: string; ids: Map<string, boolean> };
export const NO_HELD: Held = { key: '', ids: new Map() };

/** Состояние для текущих фильтров: сменились — всё сброшено (и при возврате к прежним фильтрам не вернётся) */
export const syncHeld = (h: Held, key: string): Held => (h.key === key || !h.ids.size ? h : NO_HELD);

/** Добавить квест (повторная отметка не меняет запомненное); если фильтры сменились — старые сбрасываются */
export function holdId(h: Held, key: string, id: string, active: boolean): Held {
  const ids = new Map(syncHeld(h, key).ids);
  if (!ids.has(id)) ids.set(id, active);
  return { key, ids };
}
