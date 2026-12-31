import { describe, expect, it } from 'vitest';
import { clearQuests, jsonBlocks, mergeQuests, questEvents, questIdOf, questTitle, readQuests, rewardsOf, ROUBLES, saveQuests, unknownQuests } from './logQuests';
import { parseLogs } from './logimport';

// Формат — как в push-notifications_000.log игры 1.3.5 (декабрь 2026)
const BARAHOL = '5ac3b934156ae10c4430e83c';
const REF = '6617beeaa9cfa777ca915b7c';
const Q = '6aad73ddedf6e9696e0f60d4';
const KNOWN = '5936d90786f7742b1420ba5b';

const msg = (type: number, dt: number, templateId: string, items = '', uid = BARAHOL) =>
  `2026-12-07 21:46:11.215|1.3.5.1.48982|Info|push-notifications|Got notification | ChatMessageReceived
{
  "type": "new_message",
  "eventId": "e${dt}",
  "dialogId": "${uid}",
  "message": {
    "_id": "m${dt}",
    "uid": "${uid}",
    "type": ${type},
    "dt": ${dt},
    "text": "quest started",
    "templateId": "${templateId}",${items}
    "hasRewards": true
  }
}
2026-12-07 21:46:11.216|1.3.5.1.48982|Info|push-notifications|NotificationMessageProcessor.ProcessMessage | Received notification: Type: ChatMessageReceived, Time: 0
`;

const stash = (...xs: [string, number | null, string?][]) => `
    "items": {
      "stash": "s1",
      "data": [${xs.map(([tpl, n, parent = 's1'], i) => `
        { "_id": "i${i}", "_tpl": "${tpl}",${n == null ? '' : ` "upd": { "StackObjectsCount": ${n} },`} "parentId": "${parent}", "slotId": "main" }`).join(',')}
      ]
    },`;

describe('logQuests — квесты из push-notifications', () => {
  it('квест — только templateId с description / successMessageText / failMessageText', () => {
    expect(questIdOf(`${Q} description`)).toBe(Q);
    expect(questIdOf(`${Q} startedMessageText`)).toBe(Q);
    expect(questIdOf(`${Q} successMessageText`)).toBe(Q);
    expect(questIdOf(`${Q} failMessageText`)).toBe(Q);
    expect(questIdOf(`${Q} successMessageText 0`)).toBe(Q); // старые логи
    expect(questIdOf(`${Q} 0`)).toBeNull(); // выдачи Рефа, БТР
    expect(questIdOf(`${Q} 1`)).toBeNull();
    expect(questIdOf(`${Q} successMessageText ${BARAHOL} 0`)).toBeNull(); // ежедневка
    expect(questIdOf(`${Q} successMessageText ${BARAHOL} 6a95ff0233e9e8c836021f4b`)).toBeNull(); // еженеделька
    expect(questIdOf(undefined)).toBeNull();
  });

  it('разбирает сообщения: тип, время, торговец, награды; прочие пропускает', () => {
    const txt = msg(10, 100, `${Q} description`)
      + msg(12, 200, `${Q} successMessageText`, stash([ROUBLES, 235400]))
      + msg(12, 300, `${Q} 0`, stash([ROUBLES, 5]), REF)
      + msg(12, 400, `61604635c725987e815b1a46 successMessageText ${BARAHOL} 0`)
      + msg(4, 500, `${KNOWN} description`);
    expect(questEvents(txt)).toEqual([
      { id: Q, type: 10, dt: 100, trader: BARAHOL, rewards: [] },
      { id: Q, type: 12, dt: 200, trader: BARAHOL, rewards: [{ tpl: ROUBLES, count: 235400 }] },
    ]);
  });

  it('JSON в одну строку и недописанный хвост лога', () => {
    const one = `x\n{ "message": { "type": 11, "dt": 7, "templateId": "${Q} failMessageText" } }\n`;
    expect(questEvents(one + '{\n  "message": { "type": 12,')).toEqual([{ id: Q, type: 11, dt: 7, trader: undefined, rewards: [] }]);
    expect(jsonBlocks('a {"no": 1}\n{"b": "}{"}\n')).toEqual([{ b: '}{' }]); // «{» не в начале строки и скобки в строке
  });

  it('награды: верхний уровень, одинаковые — суммой, без upd — 1 шт.', () => {
    const items = { stash: 's1', data: [
      { _tpl: ROUBLES, parentId: 's1', upd: { StackObjectsCount: 49682 } },
      { _tpl: 'aa', parentId: 's1', upd: { StackObjectsCount: 1 } },
      { _tpl: 'aa', parentId: 's1', upd: { StackObjectsCount: 1 } },
      { _tpl: 'gun', parentId: 's1' },
      { _tpl: 'mag', parentId: 'gun-id' }, // обвес оружия
    ] };
    expect(rewardsOf(items)).toEqual([{ tpl: ROUBLES, count: 49682 }, { tpl: 'aa', count: 2 }, { tpl: 'gun', count: 1 }]);
    expect(rewardsOf(undefined)).toEqual([]);
  });

  it('слияние: состояние по позднему событию, награды не теряются', () => {
    const a = mergeQuests({}, [
      { id: Q, type: 12, dt: 200, trader: BARAHOL, rewards: [{ tpl: ROUBLES, count: 10 }] },
      { id: Q, type: 10, dt: 100, trader: BARAHOL, rewards: [] },
    ]);
    expect(a[Q]).toEqual({ id: Q, status: 'done', dt: 200, trader: BARAHOL, rewards: [{ tpl: ROUBLES, count: 10 }] });
    const b = mergeQuests(a, [{ id: Q, type: 11, dt: 300, rewards: [] }]);
    expect(b[Q]).toEqual({ id: Q, status: 'failed', dt: 300, trader: BARAHOL, rewards: [{ tpl: ROUBLES, count: 10 }] });
  });

  it('вне справочника — только неизвестные, новые сверху; название из словаря', () => {
    const all = mergeQuests({}, [
      { id: KNOWN, type: 12, dt: 50, rewards: [] },
      { id: Q, type: 12, dt: 100, rewards: [] },
      { id: '6a8b8266f47489e5720a63b7', type: 10, dt: 300, rewards: [] },
    ]);
    expect(unknownQuests(all, (id) => id === KNOWN).map((q) => q.id)).toEqual(['6a8b8266f47489e5720a63b7', Q]);
    expect(questTitle('6a8b8266f47489e5720a63b7')).toBe('«Pay the Fare!»');
    expect(questTitle(Q)).toBe('Неизвестный квест');
  });

  it('parseLogs сохраняет квесты по режиму на устройство', async () => {
    const dir = 'log_2026.12.07_21-38-14_1.3.5.1.48982';
    const f = (name: string, text: string) => {
      const x = new File([text], name);
      Object.defineProperty(x, 'webkitRelativePath', { value: `Logs/${dir}/${name}` });
      return x;
    };
    const [r] = await parseLogs([
      f('a application_000.log', '2026-12-07 21:38:20.001|1.3.5.1.48982|Info|application|Session mode: Pve\n'),
      f('a push-notifications_000.log', msg(12, 1796661970, `${Q} successMessageText`, stash([ROUBLES, 235400])) + msg(12, 1796661980, `${KNOWN} 0`)),
    ]);
    expect(r.finished).toContain(Q);
    expect(readQuests('pve')[KNOWN]).toBeUndefined(); // «<id> 0» — не квест
    expect(readQuests('pve')[Q]).toMatchObject({ status: 'done', trader: BARAHOL, rewards: [{ tpl: ROUBLES, count: 235400 }] });
    expect(readQuests('regular')).toEqual({});
  });

  it('clearQuests забывает всё, битая запись читается как пустая', () => {
    saveQuests('pve', [{ id: Q, type: 10, dt: 1, rewards: [] }]);
    clearQuests();
    expect(readQuests('pve')).toEqual({});
    localStorage.setItem('lq:pve', JSON.stringify({ [Q]: { id: Q, status: 'done', dt: 1 } }));
    expect(readQuests('pve')).toEqual({});
    localStorage.removeItem('lq:pve');
  });

  it('saveQuests дописывает к сохранённому', () => {
    saveQuests('pve', [{ id: Q, type: 10, dt: 1, rewards: [] }]);
    saveQuests('pve', [{ id: KNOWN, type: 12, dt: 2, rewards: [] }]);
    expect(Object.keys(readQuests('pve')).sort()).toEqual([KNOWN, Q].sort());
  });
});
