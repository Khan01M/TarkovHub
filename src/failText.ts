/** Причина сбоя для игрока. Обрыв сети браузеры описывают по-английски и каждый по-своему, остальное — как пришло. */
export function failText(e: unknown): string {
  const msg = String((e as { message?: unknown } | null)?.message || e);
  return /failed to fetch|networkerror|load failed|network request failed/i.test(msg) ? 'нет связи с сервером' : msg;
}
