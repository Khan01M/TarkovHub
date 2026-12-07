import type { ReactNode } from 'react';

// Пустой результат поиска или фильтра: что случилось и что сделать дальше.
// icon — значок перед текстом (например, CheckIcon для «всё готово»), resetLabel — подпись кнопки сброса.
export default function RefEmpty({ text, hint, onReset, icon, resetLabel = 'Сбросить поиск и фильтры' }: {
  text: string; hint?: string; onReset?: () => void; icon?: ReactNode; resetLabel?: string;
}) {
  return (
    <div className="ref-empty">
      <b className={icon ? 'ref-empty-title' : undefined}>{icon}{text}</b>
      {hint && <div className="muted small">{hint}</div>}
      {onReset && <button className="btn ghost small" onClick={onReset}>{resetLabel}</button>}
    </div>
  );
}
