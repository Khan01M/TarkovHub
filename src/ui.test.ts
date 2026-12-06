import { describe, it, expect, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { onRetryAll, retryAll, State, SKELETON_ROWS, Img, imgLetter } from './ui';
import { ICON_NAMES, OBJ_ICON, OBJ_ICON_NAMES, objIcon, ObjIcon } from './icons';
import { gunsVisible, GUN_STEP, nameHasCaliber } from './gunList';

describe('retryAll — «Повторить» без своего обработчика', () => {
  it('вызывает все подписанные загрузки', () => {
    const a = vi.fn(), b = vi.fn();
    const offA = onRetryAll(a), offB = onRetryAll(b);
    retryAll();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    offA(); offB();
  });

  it('после отписки загрузка больше не вызывается', () => {
    const a = vi.fn();
    const off = onRetryAll(a);
    off();
    retryAll();
    expect(a).not.toHaveBeenCalled();
  });

  it('отписка во время повтора не ломает обход', () => {
    const calls: string[] = [];
    const offs: (() => void)[] = [];
    // как useData: при повторе ошибка сбрасывается и подписка снимается
    offs.push(onRetryAll(() => { calls.push('a'); offs[0](); }));
    offs.push(onRetryAll(() => { calls.push('b'); offs[1](); }));
    retryAll();
    expect(calls).toEqual(['a', 'b']);
    retryAll();
    expect(calls).toEqual(['a', 'b']);
  });
});

describe('иконки навигации', () => {
  it('есть все иконки, которые используют меню и Главная', () => {
    for (const n of ['home', 'overview', 'quests', 'maps', 'market', 'weapons', 'bosses', 'hideout', 'terminal', 'promo', 'guides', 'more']) {
      expect(ICON_NAMES).toContain(n);
    }
  });
});

describe('State — заглушки загрузки', () => {
  const html = (p: Parameters<typeof State>[0]) => renderToStaticMarkup(createElement(State, p));
  const count = (h: string) => (h.match(/class="skeleton"/g) || []).length;

  it('по умолчанию — вариант «список»: строки-заглушки, role=status и скрытый текст', () => {
    const h = html({ loading: true, error: null });
    expect(h).toContain('skel-list');
    expect(h).toContain('role="status"');
    expect(h).toContain('Загружаю данные…');
    expect(count(h)).toBe(SKELETON_ROWS.list);
  });

  it('вариант «текст»', () => {
    const h = html({ loading: true, error: null, variant: 'text' });
    expect(h).toContain('skel-text');
    expect(count(h)).toBe(SKELETON_ROWS.text);
  });

  it('ошибка — «Повторить», без загрузки — ничего', () => {
    const h = html({ loading: false, error: 'сеть' });
    expect(h).toContain('role="alert"');
    expect(h).toContain('Повторить');
    expect(count(h)).toBe(0);
    expect(html({ loading: false, error: null })).toBe('');
  });
});

describe('Img — картинка предмета', () => {
  const html = (p: Parameters<typeof Img>[0]) => renderToStaticMarkup(createElement(Img, p));

  it('пока грузится — пульс, ленивая загрузка и асинхронная расшифровка, размеры как раньше', () => {
    const h = html({ src: 'https://x/a.webp', alt: 'АК', size: 32 });
    expect(h).toContain('class="thumb img-wait"');
    expect(h).toContain('loading="lazy"');
    expect(h).toContain('decoding="async"');
    expect(h).toContain('width="32"');
    expect(h).toContain('height="32"');
  });

  it('без ссылки — заглушка с первой буквой названия', () => {
    const h = html({ alt: 'ёлка', size: 40 });
    expect(h).toContain('img-ph img-fb');
    expect(h).toContain('>Ё<');
    expect(h).toContain('width:40px');
    expect(h).toContain('aria-label="ёлка"');
  });

  it('без названия — значок вместо буквы и скрыта от экранного диктора', () => {
    const h = html({ alt: '' });
    expect(h).toContain('<svg');
    expect(h).toContain('aria-hidden="true"');
  });

  it('необязательные пропсы: класс, круг, заполнение родителя, своя высота', () => {
    const h = html({ src: 'https://x/a.webp', alt: '', size: 170, height: 68, round: true, fill: true, className: 'extra' });
    expect(h).toContain('class="thumb img-wait img-round img-fill extra"');
    expect(h).toContain('height="68"');
    expect(html({ alt: 'M4', fill: true })).not.toContain('style=');
  });

  it('letter — буква заглушки при пустом alt, без подписи для диктора', () => {
    const h = html({ alt: '', letter: 'Сайга-9' });
    expect(h).toContain('>С<');
    expect(h).toContain('aria-hidden="true"');
    expect(h).not.toContain('aria-label');
    expect(h).not.toContain('<svg');
  });

  it('fallback, совпавший с src, не считается второй попыткой', () => {
    const h = html({ src: 'https://x/a.webp', fallback: 'https://x/a.webp', alt: '' });
    expect(h.match(/<img/g)).toHaveLength(1);
  });

  it('буква заглушки: пропускает кавычки и пробелы', () => {
    expect(imgLetter('«Слоны»')).toBe('С');
    expect(imgLetter('  9x19')).toBe('9');
    expect(imgLetter('')).toBe('');
    expect(imgLetter(undefined)).toBe('');
  });
});

describe('иконки целей квестов', () => {
  it('каждый тип цели ведёт на существующую иконку, неизвестный — на «прочее»', () => {
    for (const n of Object.values(OBJ_ICON)) expect(OBJ_ICON_NAMES).toContain(n);
    expect(objIcon('shoot')).toBe('kill');
    expect(objIcon('giveItem')).toBe('give');
    expect(objIcon('нет такого')).toBe('other');
    expect(objIcon(undefined)).toBe('other');
  });

  it('все глифы старой булавки покрыты', () => {
    for (const t of ['visit', 'mark', 'plantItem', 'plantQuestItem', 'findQuestItem', 'findItem', 'giveItem', 'giveQuestItem', 'shoot', 'extract', 'useItem', 'buildWeapon']) {
      expect(objIcon(t)).not.toBe('other');
    }
  });

  it('ObjIcon рисует SVG без заливки', () => {
    const h = renderToStaticMarkup(createElement(ObjIcon, { type: 'mark' }));
    expect(h).toContain('<svg');
    expect(h).toContain('fill="none"');
  });
});

describe('Оружие — «Показать ещё» на телефоне', () => {
  it('на телефоне без фильтров — первые GUN_STEP, дальше по нажатию', () => {
    expect(gunsVisible(172, { phone: true, filtered: false, limit: GUN_STEP })).toBe(40);
    expect(gunsVisible(172, { phone: true, filtered: false, limit: GUN_STEP * 2 })).toBe(80);
    expect(gunsVisible(172, { phone: true, filtered: false, limit: 999 })).toBe(172);
    expect(gunsVisible(12, { phone: true, filtered: false, limit: GUN_STEP })).toBe(12);
  });

  it('с поиском или калибром и на ПК — весь список', () => {
    expect(gunsVisible(172, { phone: true, filtered: true, limit: GUN_STEP })).toBe(172);
    expect(gunsVisible(172, { phone: false, filtered: false, limit: GUN_STEP })).toBe(172);
  });

  it('лимит меньше шага не прячет первые строки', () => {
    expect(gunsVisible(172, { phone: true, filtered: false, limit: 0 })).toBe(40);
  });
});

describe('Оружие — калибр в названии', () => {
  it('узнаёт калибр в разных записях', () => {
    for (const n of ['Автомат Калашникова АК-74М 5.45x39', 'Пистолет Colt M1911A1 .45 ACP', 'Помповое ружьё MP-133 12к',
      'Гранатомёт Milkor M32A1 MSGL 40мм', 'Пистолет ТТ-33 7.62x25 ТТ', 'Винтовка SIG MCX .300 Blackout', 'Ружьё ТОЗ-106 20к', 'Remington 870 12ga']) {
      expect(nameHasCaliber(n)).toBe(true);
    }
  });

  it('без калибра: сигнальные патроны и номера моделей не путает с калибром', () => {
    for (const n of ['Реактивный сигнальный патрон РСП-30 (Зеленый)', 'TDI KRISS Vector Gen.2', 'Винтовка Мосина 1891г.', 'MP-18', '']) {
      expect(nameHasCaliber(n)).toBe(false);
    }
  });
});
