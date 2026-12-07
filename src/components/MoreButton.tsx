import { useState } from 'react';

// «Показать ещё · осталось N» под длинными списками (Барахолка, Оружие, Убежище).
// Шаг — сколько добавит нажатие (показываем на кнопке, если осталось больше шага). После нажатия
// экранный диктор читает «Показано N из M» из живой области; она живёт и когда кнопка уже пропала.
export default function MoreButton({ shown, total, step, onMore }: {
  shown: number; total: number; step: number; onMore: () => void;
}) {
  const [clicked, setClicked] = useState(false);
  const rest = Math.max(0, total - shown);
  return (
    <>
      {rest > 0 && (
        <button type="button" className="more" onClick={() => { setClicked(true); onMore(); }}>
          Показать ещё{rest > step ? ` ${step}` : ''} · осталось {rest}
        </button>
      )}
      <span className="sr-only" role="status" aria-live="polite">{clicked && total > 0 ? `Показано ${Math.min(shown, total)} из ${total}` : ''}</span>
    </>
  );
}
