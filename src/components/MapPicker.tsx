// Переключатель карт: лента чипов, выбранная прокручена в видимую часть. Выбор и числа приходят снаружи.
import { useRef } from 'react';
import { useChipInView } from '../currentMap';

type Props = {
  /** Названия карт в порядке показа */
  maps: string[];
  selected: string;
  /** Число у карты (например, квестов); без записи число не показываем */
  counts?: Record<string, number>;
  onPick: (map: string) => void;
  /** Дополнительные классы ленты */
  className?: string;
  label?: string;
};

export default function MapPicker({ maps, selected, counts, onPick, className, label = 'Карта рейда' }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  // Число карт в ключе: список может загрузиться позже, чем известна выбранная
  useChipInView(ref, `${selected}|${maps.length}|${!!counts}`);
  if (!maps.length) return null;
  // Карты без квестов — в конец ленты, порядок остальных не меняем
  const order = counts ? [...maps].sort((a, b) => Number(!counts[a]) - Number(!counts[b])) : maps;
  return (
    <div className={className ? `chips ${className}` : 'chips'} ref={ref} role="group" aria-label={label}>
      {order.map((m) => (
        <button key={m} type="button" className={m === selected ? 'chip on' : 'chip'} aria-pressed={m === selected} onClick={() => onPick(m)}>
          {m}{counts?.[m] !== undefined && <> <b>{counts[m]}</b></>}
        </button>
      ))}
    </div>
  );
}
