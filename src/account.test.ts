import { describe, expect, it } from 'vitest';
import { saveFailText } from './account';

describe('текст «не сохранилось» — по тому, чьи отметки', () => {
  it('вошёл — в аккаунт', () => {
    const s = saveFailText('u:1', 'нет связи');
    expect(s).toMatch(/в аккаунт: нет связи/);
    expect(s).toMatch(/Повторить/);
  });
  it('не вошёл — на этом устройстве, про аккаунт и связь ни слова', () => {
    const s = saveFailText('device', 'хранилище переполнено');
    expect(s).toMatch(/на этом устройстве: хранилище переполнено/);
    expect(s).not.toMatch(/аккаунт|связь/);
  });
});
