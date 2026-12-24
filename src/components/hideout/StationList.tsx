// Все станции списком: быстро проставить уровни подряд, не бегая по сцене.
import { useState } from 'react';
import { Img } from '../../ui';
import RefEmpty from '../RefEmpty';
import { CheckIcon } from '../../icons';
import { LevelPicker, Seg, Status } from '../kit';
import type { HideoutView } from './view';

type Filter = 'all' | 'can' | 'todo';
export default function StationList({ v, onSelect }: { v: HideoutView; onSelect: (id: string) => void }) {
  const [filter, setFilter] = useState<Filter>('all');
  const list = v.stations.filter((s) => (filter === 'can' ? v.canBuild(s) : filter === 'todo' ? !!v.next(s) : true));
  return (
    <>
      <Seg label="Какие станции показать" value={filter} onChange={setFilter} items={[['all', 'Все'], ['can', 'Можно строить'], ['todo', 'Не достроены']]} />
      {list.length === 0 && (filter === 'todo'
        ? <RefEmpty icon={<CheckIcon />} text="Все станции достроены" onReset={() => setFilter('all')} resetLabel="Показать все станции" />
        : filter === 'can'
          ? <RefEmpty text="Сейчас строить нечего" hint="Для следующих уровней не хватает других станций." onReset={() => setFilter('todo')} resetLabel="Показать недостроенные" />
          : <RefEmpty text="Станций нет" hint="Данные убежища не пришли. Обновите страницу." />)}
      <ul className="hs-list">
        {list.map((s) => {
          const next = v.next(s);
          return (
            <li key={s.id}>
              <button type="button" className="hs-open" onClick={() => onSelect(s.id)}>
                <Img src={s.image} alt="" size={40} />
                <span className="k-grow"><b>{s.name}</b>
                  {!next ? <Status kind="done">Построена полностью</Status> : v.canBuild(s) ? <Status kind="open">Можно строить уровень {next.level}</Status> : <Status kind="locked">Сначала другие станции</Status>}
                </span>
              </button>
              <LevelPicker name={s.name} level={v.built(s)} max={s.levels.length} disabled={v.disabled} onChange={(n) => v.setBuilt(s, n)} />
            </li>
          );
        })}
      </ul>
    </>
  );
}
