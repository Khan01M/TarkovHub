// Разделы сайта: подписи, иконки и группы. Без компонентов страниц — чтобы App, Home и PageHeader
// брали отсюда без циклов импорта (страницы сами импортируют PageHeader).
import type { IconName } from './icons';

export type RouteId = 'home' | 'overview' | 'quests' | 'raid' | 'maps' | 'market' | 'traders' | 'weapons' | 'bosses' | 'hideout' | 'needs' | 'collector' | 'story' | 'terminal' | 'promo' | 'guides' | 'news';
export type GroupId = 'progress' | 'raid' | 'useful';

/** Группы разделов: title и text — на Главной, menu — короткая подпись в «Ещё» на телефоне */
export const GROUPS: Record<GroupId, { title: string; text: string; menu: string }> = {
  progress: { title: 'Мои задания и прогресс', text: 'Отмечайте сделанное — сайт подскажет, что делать дальше', menu: 'Моё' },
  raid: { title: 'Перед рейдом', text: 'Справочник: карты, враги, снаряжение и цены', menu: 'Справочник' },
  useful: { title: 'Полезное', text: '', menu: 'Прочее' },
};
/** Порядок групп в «Ещё» на телефоне */
const MENU_GROUPS: GroupId[] = ['raid', 'progress', 'useful'];

// top — в верхнем меню на компьютере, tab — в нижней панели на телефоне; остальное — в «Ещё».
// parent — «дочерний» раздел: адрес работает, в меню и в «Ещё» его нет, в меню подсвечен родитель.
// Порядок в массиве = порядок в меню, в «Ещё» и на Главной. card — текст карточки на Главной (иначе hint).
export type Route = { id: RouteId; label: string; short?: string; icon: IconName; hint: string; card?: string; group?: GroupId; top?: boolean; tab?: boolean; parent?: RouteId };
/** Правило трёх кликов: пунктов в верхнем меню и вкладок на телефоне не больше этого, остальное — в «Ещё» */
export const TOP_MAX = 8;
export const TAB_MAX = 5;
export const ROUTES: Route[] = [
  // Главная: на компьютере — логотип в шапке, на телефоне — первая вкладка
  { id: 'home', label: 'Главная', icon: 'home', hint: 'С чего начать и все разделы', tab: true },
  // «Обзор» из меню ушёл, его блоки разбирают Главная и «Рейд»; пока страница жива — дочерняя у Главной
  { id: 'overview', label: 'Обзор', icon: 'overview', hint: 'Что делать сейчас: задания, куда идти, торговцы, команда',
    card: 'Текущие задания: на какую карту идти и что взять с собой', group: 'progress', parent: 'home' },
  { id: 'raid', label: 'Рейд', icon: 'raid', hint: 'План на карту: квесты, команда, сюжет, боссы, выходы', group: 'raid', top: true, tab: true },
  { id: 'quests', label: 'Квесты', icon: 'quests', hint: 'Задания торговцев, отметки выполненного',
    card: 'Все задания торговцев. Здесь отмечаете выполненное', group: 'progress', top: true, tab: true },
  { id: 'maps', label: 'Карты', icon: 'maps', hint: 'Выходы, спавны, точки заданий', group: 'raid', top: true, tab: true },
  { id: 'market', label: 'Цены', icon: 'market', hint: 'Цены и кому выгоднее продать',
    card: 'Сколько стоит предмет и кому его выгоднее продать', group: 'raid', top: true, tab: true },
  { id: 'needs', label: 'Нужное', icon: 'keep', hint: 'Нужные предметы: что не продавать, для квестов и убежища',
    card: 'Что не продавать: предметы для квестов и убежища', group: 'progress', top: true },
  { id: 'weapons', label: 'Оружие и патроны', short: 'Оружие', icon: 'weapons', hint: 'Стволы и пробитие патронов',
    card: 'Какой патрон пробивает броню, отдача и эргономика стволов', group: 'raid', top: true },
  { id: 'bosses', label: 'Боссы', icon: 'bosses', hint: 'Где появляются и с какой охраной',
    card: 'Где появляются, с каким шансом и какой охраной', group: 'raid', top: true },
  { id: 'hideout', label: 'Убежище', icon: 'hideout', hint: 'Постройка, крафты и круг сектантов',
    card: 'Ваш бункер: что построено, крафты, круг сектантов и предметы для улучшений', group: 'progress', top: true },
  { id: 'traders', label: 'Торговцы', icon: 'market', hint: 'Что продают и как открыть товар',
    card: 'Ассортимент и обмен: что вам доступно и что сделать, чтобы открыть остальное', group: 'raid' },
  { id: 'story', label: 'Сюжет', icon: 'story', hint: 'Все главы: прохождение, отметки, концовки',
    card: 'Все 10 глав: как начать, что делать, развилки и концовки', group: 'progress' },
  { id: 'collector', label: 'Коллекционер', icon: 'collector', hint: 'Квест Скупщика: предметы стримеров, отметки найденного',
    card: 'Предметы стримеров для Скупщика: что найдено, что осталось', group: 'progress', parent: 'needs' },
  { id: 'terminal', label: 'Терминал', icon: 'terminal', hint: 'Финал сюжета: готовность команды',
    card: 'Финал сюжета: пропуск, переход с Берега, готовность команды', group: 'progress', parent: 'story' },
  { id: 'guides', label: 'Гайды', icon: 'guides', hint: 'Механики, заработок, лечение',
    card: 'Механики, заработок, лечение — для новичков и не только', group: 'useful' },
  { id: 'promo', label: 'Промокоды', icon: 'promo', hint: 'Рабочие коды на снаряжение',
    card: 'Рабочие коды на снаряжение и как их активировать', group: 'useful' },
  { id: 'news', label: 'Новости', icon: 'news', hint: 'Ивенты, патчи и анонсы', card: 'Ивенты, патчи и анонсы: что идёт сейчас и что скоро', group: 'useful' },
];

/** Старый адрес → раздел, который его заменил: `#/старый/хвост` открывает `#/новый/хвост`, адрес в строке меняется
 *  без новой записи в истории (App.tsx). Пакет W3-A добавит сюда `overview: 'home'`, когда растворит страницу. */
export const ALIASES: Record<string, RouteId> = {};

/** Какой раздел открывает хэш. redirect — новый хэш, если адрес старый; неизвестный адрес — Главная, хэш не трогаем. */
export function resolveHash(hash: string, aliases: Record<string, RouteId> = ALIASES): { id: RouteId; redirect?: string } {
  const [head, ...tail] = hash.replace(/^#\/?/, '').split('/');
  if (Object.prototype.hasOwnProperty.call(aliases, head)) {
    const id = aliases[head];
    return { id, redirect: '#/' + [id, ...tail].join('/') };
  }
  return { id: routeById(head).id };
}

/** Разделы в «Ещё»: всё, чего нет в верхнем меню (на компьютере) или во вкладках (на телефоне).
 *  Дочерних нет: к ним ведёт родитель. Главная на компьютере — логотип. */
export const moreRoutes = (variant: 'top' | 'tab'): Route[] =>
  ROUTES.filter((r) => !r.parent && !r[variant] && r.id !== 'home');

/** «Ещё» на телефоне — группами с подписями */
export const moreGroups = (): { id: GroupId; title: string; items: Route[] }[] =>
  MENU_GROUPS.map((id) => ({ id, title: GROUPS[id].menu, items: moreRoutes('tab').filter((r) => r.group === id) }))
    .filter((g) => g.items.length > 0);

/** Пункт меню, который подсвечен на этой странице: у дочернего раздела — родитель */
export const menuId = (id: RouteId): RouteId => routeById(id).parent || id;

/** Короткое имя для тесных мест: меню, вкладки, кнопка «Ещё» */
export const shortName = (r: Route) => r.short || r.label;

export const routeById = (id: string): Route => ROUTES.find((r) => r.id === id) || ROUTES[0];
