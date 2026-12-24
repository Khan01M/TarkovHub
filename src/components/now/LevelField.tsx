import { storedLevel, levelChanges } from '../../questAvail';
import { useProgress, useLazyNumber } from '../../progress';

// ---------- Мой уровень ----------
type Props = Pick<ReturnType<typeof useProgress>, 'done' | 'canEdit' | 'setMarks'>;

export default function LevelField({ done, canEdit, setMarks }: Props) {
  // Уровень и лояльность — общие со страницей «Квесты» (хранятся вместе с прогрессом)
  const level = storedLevel(done);
  // Пустое поле — «любой» (уровень оценивается по квестам); сохраняем по уходу с поля, Enter или паузе
  const levelInput = useLazyNumber(level, (s) => {
    const v = s.trim() === '' ? 0 : Math.max(0, Math.min(79, Math.floor(Number(s)) || 0));
    if (v !== storedLevel(done)) setMarks((cur) => levelChanges(cur, v)).catch(() => { /* saveError */ });
  }, 600, !canEdit);
  return (
    <label className="small ov-level" title="Текущие задания — те, что открыты сейчас у торговцев: по уровню, лояльности и выполненным квестам. Лояльность и фракция — на странице «Квесты».">Мой уровень{' '}
      <input className="search level-input" type="number" min={1} max={79} placeholder="любой" disabled={!canEdit} {...levelInput} />
    </label>
  );
}
