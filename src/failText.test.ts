import { describe, expect, it } from 'vitest';
import { failText } from './failText';

describe('причина сбоя для игрока', () => {
  it('обрыв сети в Chrome, Firefox и Safari — по-русски', () => {
    for (const m of ['Failed to fetch', 'TypeError: Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed']) {
      expect(failText(new TypeError(m))).toBe('нет связи с сервером');
    }
  });
  it('остальное — как пришло, в том числе не Error', () => {
    expect(failText(new Error('permission denied'))).toBe('permission denied');
    expect(failText('сбой')).toBe('сбой');
    expect(failText({ message: '' })).toBeTruthy();
    expect(failText(null)).toBe('null');
  });
});
