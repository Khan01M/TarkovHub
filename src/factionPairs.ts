// Квесты только для одной фракции (BEAR или USEC) и их «пары» у другой фракции.
// Без React. В данных tarkov.dev пара прямо не указана, поэтому сводим только однозначные случаи
// у того же торговца:
//  1) одно и то же название («Обновка. Часть 1» есть отдельно для BEAR и для USEC);
//  2) один и тот же порог одной ветки (gate: тот же счётчик и то же значение), например
//     «Оружейник. АКС-74Н» (BEAR) и «Оружейник. P226R» (USEC);
//  3) у обоих нет порога и совпадает начало названия до точки, причём такой квест один с каждой стороны
//     («Оружейник. АКМ» и «Оружейник. М4A1»).
// Если вариантов несколько или ни одного — пары нет: карточка просто скажет, что другая фракция квест не получит.
import type { Task } from './api';

type T = Pick<Task, 'id' | 'name' | 'trader' | 'faction' | 'gate'>;

/** pair.same — у другой фракции квест с тем же названием (свой вариант, цели могут отличаться) */
export type FactionPair = { faction: 'BEAR' | 'USEC'; other: 'BEAR' | 'USEC'; pair?: { id: string; name: string; same: boolean } };

const prefix = (name: string) => {
  const i = name.indexOf('.');
  return i > 0 ? name.slice(0, i) : '';
};

/** Подходящие кандидаты из другой фракции для квеста t (по правилам выше, по порядку) */
function candidates(t: T, opp: T[]): T[] {
  const byName = opp.filter((o) => o.name === t.name);
  if (byName.length) return byName;
  if (t.gate) return opp.filter((o) => o.gate && o.gate.v === t.gate!.v && o.gate.n === t.gate!.n);
  const p = prefix(t.name);
  return p ? opp.filter((o) => !o.gate && prefix(o.name) === p) : [];
}

/** id квеста одной фракции -> фракция, другая фракция и пара (если однозначна) */
export function factionPairs(tasks: T[]): Record<string, FactionPair> {
  const out: Record<string, FactionPair> = {};
  const own = tasks.filter((t) => t.faction);
  for (const t of own) {
    const other = t.faction === 'BEAR' ? 'USEC' : 'BEAR';
    const opp = own.filter((o) => o.faction === other && o.trader === t.trader);
    const c = candidates(t, opp);
    // Пара однозначна в обе стороны: у найденного квеста единственный кандидат — t
    const p = c.length === 1 ? c[0] : undefined;
    const back = p ? candidates(p, own.filter((o) => o.faction === t.faction && o.trader === t.trader)) : [];
    out[t.id] = {
      faction: t.faction!,
      other,
      pair: p && back.length === 1 && back[0].id === t.id ? { id: p.id, name: p.name, same: p.name === t.name } : undefined,
    };
  }
  return out;
}

/** Строка для карточки: «Только для BEAR. У USEC вместо него — «…»» или «… USEC его не получат» */
export function factionNote(p: FactionPair): string {
  if (!p.pair) return `Только для ${p.faction}: ${p.other} этот квест в игре не получат.`;
  return p.pair.same
    ? `Только для ${p.faction}. У ${p.other} свой вариант с тем же названием.`
    : `Только для ${p.faction}. У ${p.other} вместо него — «${p.pair.name}».`;
}
