// Список оружия на телефоне: стволов ~170, по ~80 px — без лимита страница длиной в километр.
// Показываем по GUN_STEP за раз; при поиске или выбранном калибре список короткий — показываем всё.
export const GUN_STEP = 40;
export const PHONE_Q = '(max-width: 640px)';

// Есть ли калибр в названии ствола: «5.45x39», «.45 ACP», «12к», «40мм». По данным tarkov.dev (12.2026)
// без калибра в названии только сигнальные патроны РСП-30/РОП-30 — им калибр показываем в мини-статах.
const CAL_IN_NAME = /\d+(?:[.,]\d+)?\s*[xх×]\s*\d+|(?:^|[\s(])\.\d{2,3}(?!\d)|\d+(?:[.,]\d+)?\s*(?:к|мм|ga|mm)(?![\wа-яё])/i;
export const nameHasCaliber = (name: string) => CAL_IN_NAME.test(name || '');

export function gunsVisible(total: number, o: { phone: boolean; filtered: boolean; limit: number }): number {
  return !o.phone || o.filtered ? total : Math.min(total, Math.max(GUN_STEP, o.limit));
}
