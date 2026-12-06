// Список оружия на телефоне: стволов ~170, по ~80 px — без лимита страница длиной в километр.
// Показываем по GUN_STEP за раз; при поиске или выбранном калибре список короткий — показываем всё.
export const GUN_STEP = 40;
export const PHONE_Q = '(max-width: 640px)';

export function gunsVisible(total: number, o: { phone: boolean; filtered: boolean; limit: number }): number {
  return !o.phone || o.filtered ? total : Math.min(total, Math.max(GUN_STEP, o.limit));
}
