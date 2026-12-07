import type { AuthState } from './auth';

/** Главная кнопка hero: вход для анонима, «Обзор» для вошедшего и там, где входа нет (EXE/APK); пока вход проверяется — место пустое */
export type HeroCta = 'login' | 'overview' | 'wait';

export function heroCta(a: Pick<AuthState, 'status' | 'userId'>): HeroCta {
  if (a.status === 'loading') return 'wait';
  if (a.status === 'signedOut' || (a.status === 'error' && !a.userId)) return 'login';
  return 'overview';
}
