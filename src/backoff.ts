// Нарастающая пауза между автоматическими повторами: пока сервер лежит, сайт не стучится в него каждые полминуты.

export const RETRY_MIN_MS = 30_000;
const RETRY_MAX_MS = 5 * 60_000;
/** Таймер может сработать чуть раньше срока — не ждать из-за этого целый лишний шаг */
const SLACK_MS = 1000;

/** hit() — после попытки: следующая через 30 с, 1, 2, 4, 5, 5… минут. reset() — успех или повод попробовать сразу */
export function backoff() {
  let n = 0, last = -Infinity, next = -Infinity;
  return {
    hit() { last = Date.now(); next = last + Math.min(RETRY_MIN_MS * 2 ** n++, RETRY_MAX_MS); },
    reset() { n = 0; next = -Infinity; },
    /** Пора пробовать самим */
    due: () => Date.now() >= next - SLACK_MS,
    /** Прошло не меньше ms с прошлой попытки */
    since: (ms: number) => Date.now() >= last + ms - SLACK_MS,
  };
}
