// Пробитие патрона и класс брони — чистая логика для «Оружия и патронов» и окна предмета.

/** Класс брони, который патрон пробивает с хорошим шансом (ориентир: пробитие / 10).
 *  На самой границе шанс заметно ниже 100%: чем больше запас пробития, тем надёжнее. */
export const penClass = (p: number) => Math.min(6, Math.max(0, Math.floor((Number.isFinite(p) ? p : 0) / 10)));

/** Быстрые фильтры над списком патронов: «Пробивает 3 / 4 / 5 / 6 класс» */
export const PEN_CHIPS = ['3', '4', '5', '6'] as const;
export type PenChip = '' | (typeof PEN_CHIPS)[number];

/** Проходит ли патрон фильтр «пробивает класс cls»; пустой фильтр — все патроны */
export function piercesClass(pen: number, cls: PenChip | string): boolean {
  const c = Number(cls);
  return !cls || !Number.isFinite(c) || penClass(pen) >= c;
}

/** Подсказка к чипу для новичка */
export const penChipTitle = (cls: string) =>
  `Патроны с пробитием ${Number(cls) * 10} и больше — с хорошим шансом пробивают бронежилет и шлем ${cls} класса. ` +
  'Класс брони противника видно в описании его снаряжения. Нажмите ещё раз, чтобы снять фильтр';
