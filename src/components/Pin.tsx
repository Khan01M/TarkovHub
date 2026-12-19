// Булавка задания на карте и общие подписи типов целей.
import { objIconPaths } from '../icons';

export type QuestPin = { x: number; z: number; y?: number; taskId: string; name: string; label: string; type: string; done: boolean };

const TYPE_RU: Record<string, string> = {
  visit: 'Посетить', mark: 'Отметить маркером', plantItem: 'Заложить предмет', plantQuestItem: 'Заложить предмет', findQuestItem: 'Найти квестовый предмет',
  findItem: 'Найти', giveItem: 'Сдать', giveQuestItem: 'Сдать', shoot: 'Устранить', extract: 'Выйти', useItem: 'Использовать',
};

/**
 * Значок этажа у метки: «2», «3», «−1». (cx, cy) — центр значка, u — размер единицы на экране.
 * Тёмная плашка с цветной обводкой: читается и на светлой карте, и на тёмной.
 */
export function FloorBadge({ cx, cy, u, text }: { cx: number; cy: number; u: number; text: string }) {
  const h = 11 * u, w = (text.length > 1 ? 15 : 11) * u;
  return (
    <g className="floor-badge" aria-hidden="true">
      <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={3 * u} strokeWidth={1.2 * u} />
      <text x={cx} y={cy + 3.1 * u} style={{ fontSize: 8.5 * u }}>{text}</text>
    </g>
  );
}

/**
 * Булавка-указатель: остриё ровно в точке задания. При выделенном квесте над ним подпись.
 * floor — метка этажа («2», «−1»), если точка не на земле; off — точка не на выбранном этаже (бледная).
 * labelFloor — этаж в подписи квеста (только когда все его точки на одном этаже).
 */
export function PinMark({ q, x, y, u, selected, onSelect, showLabel = true, floor, floorName, labelFloor, off }: { q: QuestPin; x: number; y: number; u: number; selected?: string | null; onSelect?: (id: string | null) => void; showLabel?: boolean; floor?: string; floorName?: string; labelFloor?: string; off?: boolean }) {
  const on = selected === q.taskId;
  const dim = !!selected && !on;
  const s = (on ? 1.35 : 1) * u;
  return (
    <g className={`pin ${on ? 'on' : ''} ${dim ? 'dim' : ''} ${q.done ? 'done' : ''} ${off ? 'off' : ''}`} onClick={(e) => { e.stopPropagation(); onSelect?.(on ? null : q.taskId); }}>
      <title>{`${q.name}\n${TYPE_RU[q.type] || ''}: ${q.label}${floorName ? `\nЭтаж: ${floorName}` : ''}`}</title>
      <path d={`M ${x} ${y} C ${x - 2 * s} ${y - 6 * s}, ${x - 8 * s} ${y - 9 * s}, ${x - 8 * s} ${y - 16 * s} A ${8 * s} ${8 * s} 0 1 1 ${x + 8 * s} ${y - 16 * s} C ${x + 8 * s} ${y - 9 * s}, ${x + 2 * s} ${y - 6 * s}, ${x} ${y} Z`} style={{ strokeWidth: 1.5 * u }} />
      {/* Иконка цели в головке булавки (радиус 8): квадрат 11 — с полями, чтобы штрих не упирался в край */}
      <svg x={x - 5.5 * s} y={y - 21.5 * s} width={11 * s} height={11 * s} viewBox="0 0 24 24" className="pin-ico" aria-hidden="true">
        {objIconPaths(q.type)}
      </svg>
      {floor && <FloorBadge cx={x + 8 * s} cy={y - 24 * s} u={on ? 1.2 * u : u} text={floor} />}
      {on && showLabel && <text x={x} y={y - (floor ? 38 : 29) * s} className="pin-label" style={{ fontSize: 11 * u, strokeWidth: 3 * u }}>{labelFloor ? `${q.name} · ${labelFloor}` : q.name}</text>}
    </g>
  );
}

