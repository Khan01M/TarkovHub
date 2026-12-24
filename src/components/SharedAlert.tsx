// Плашка «не сохранено на устройстве» для общих значений (useShared): счётчики «есть» в убежище, метки на карте.
import { useEffect, useRef } from 'react';
import type { SharedState } from '../storage';
import { toast } from './Toast';

/** Плашка видна, пока не записано. Сообщение внизу — один раз, когда запись впервые не удалась (плашка может быть
 *  за краем экрана); на следующие правки не повторяется. what — «Счётчики «есть»», «Метки на карте». */
export default function SharedAlert({ what, state }: { what: string; state: SharedState }) {
  const { unsaved, retry } = state;
  const was = useRef(unsaved);
  useEffect(() => {
    if (unsaved && !was.current) toast(`${what} не сохранены: хранилище браузера переполнено или недоступно`, { ms: 7000 });
    was.current = unsaved;
  }, [unsaved, what]);
  if (!unsaved) return null;
  return (
    <div className="alert" role="alert">
      {what} не сохранены: хранилище браузера переполнено или недоступно. На экране всё верно, но после закрытия или
      обновления вкладки последние изменения пропадут.
      <br /><button type="button" className="btn small" onClick={retry}>Повторить</button>
    </div>
  );
}
