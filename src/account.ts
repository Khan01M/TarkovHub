import type { AuthState } from './auth';

/** Почему отметки сейчас нельзя менять: не известно, чей прогресс — аккаунта или этого устройства.
 *  Вход проверяется или проверка упала при сохранённой сессии — отметка ушла бы на устройство и для аккаунта
 *  пропала. null — владелец известен (аккаунт или аноним, в том числе без сети). Одно правило на весь сайт. */
export function ownerLock(auth: Pick<AuthState, 'status' | 'userId'>): string | null {
  if (auth.status === 'loading') return 'Проверяем вход в аккаунт — отметки пока нельзя менять';
  if (auth.status === 'error' && auth.userId) return 'Не удалось проверить вход в аккаунт — отметки пока нельзя менять';
  return null;
}

interface SaveState { unsaved: number; error: string | null; volatile: number }

/** Плашка «отметки не сохранились» вверху страницы; null — говорить нечего.
 *  own — страница сама говорит о сбое записи в аккаунт (Промокоды) */
export function saveAlert(p: { signedIn: boolean; own: boolean; local: SaveState; account: SaveState }): { who: 'device' | 'account'; text: string } | null {
  const { local, account } = p;
  if (!p.signedIn) {
    return local.error ? { who: 'device', text: `Отметки не сохранились (${local.unsaved}): ${local.error}. Они пропадут, если закрыть вкладку.` } : null;
  }
  if (p.own || !account.unsaved || !account.error) return null;
  const kept = account.volatile ? 'На устройство они тоже не записались: не закрывайте вкладку, пока не сохранятся.' : 'На этом устройстве они целы.';
  return { who: 'account', text: `Отметки не сохранились в аккаунт (${account.unsaved}): ${account.error}. ${kept}` };
}

/** Что сказать, когда отметки из логов не сохранились. who — ownerOf(): 'device' — игрок не вошёл, иначе аккаунт */
export function saveFailText(who: string, why: string): string {
  return who === 'device'
    ? `Не удалось сохранить на этом устройстве: ${why}. Отметки остались на экране, но пропадут, если закрыть вкладку, — освободите место и нажмите «Повторить» вверху страницы.`
    : `Не удалось сохранить в аккаунт: ${why}. Отметки остались на экране — нажмите «Повторить» вверху страницы, когда появится связь.`;
}
