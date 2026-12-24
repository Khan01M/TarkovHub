import { describe, expect, it } from 'vitest';
import { saveAlert, saveFailText } from './account';

describe('текст «не сохранилось» — по тому, чьи отметки', () => {
  it('вошёл — в аккаунт', () => {
    const s = saveFailText('u:1', 'нет связи');
    expect(s).toMatch(/в аккаунт: нет связи/);
    expect(s).toMatch(/«Повторить» вверху страницы/);
  });
  it('не вошёл — на этом устройстве, про аккаунт и связь ни слова', () => {
    const s = saveFailText('device', 'хранилище переполнено');
    expect(s).toMatch(/на этом устройстве: хранилище переполнено/);
    expect(s).not.toMatch(/аккаунт|связь/);
  });
});

describe('плашка о сбое записи', () => {
  const ok = { unsaved: 0, error: null, volatile: 0 };
  const bad = { unsaved: 2, error: 'нет связи с сервером', volatile: 0 };
  it('аккаунт: отметки лежат на устройстве', () => {
    const r = saveAlert({ signedIn: true, own: false, local: ok, account: bad });
    expect(r?.who).toBe('account');
    expect(r?.text).toMatch(/в аккаунт \(2\): нет связи с сервером\. На этом устройстве они целы/);
  });
  it('аккаунт: хранилище тоже отказало — не обещаем, что отметки целы', () => {
    const r = saveAlert({ signedIn: true, own: false, local: ok, account: { ...bad, volatile: 1 } });
    expect(r?.text).toMatch(/не закрывайте вкладку/);
    expect(r?.text).not.toMatch(/целы/);
  });
  it('без входа — про это устройство, даже на странице со своей плашкой', () => {
    const local = { unsaved: 1, error: 'хранилище переполнено', volatile: 1 };
    for (const own of [false, true]) {
      const r = saveAlert({ signedIn: false, own, local, account: local });
      expect(r?.who).toBe('device');
      expect(r?.text).not.toMatch(/аккаунт/);
    }
  });
  it('молчит: страница говорит сама, запись ещё идёт, всё сохранено', () => {
    expect(saveAlert({ signedIn: true, own: true, local: ok, account: bad })).toBeNull();
    expect(saveAlert({ signedIn: true, own: false, local: ok, account: { ...bad, error: null } })).toBeNull();
    expect(saveAlert({ signedIn: true, own: false, local: ok, account: ok })).toBeNull();
  });
});
