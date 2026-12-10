// Разделы сайта: подписи, иконки и группы. Без компонентов страниц — чтобы App, Home и PageHeader
// брали отсюда без циклов импорта (страницы сами импортируют PageHeader).
import type { IconName } from './icons';

export type RouteId = 'home' | 'overview' | 'quests' | 'raid' | 'maps' | 'market' | 'weapons' | 'bosses' | 'hideout' | 'needs' | 'story' | 'terminal' | 'promo' | 'guides' | 'news';
export type GroupId = 'progress' | 'raid' | 'useful';

/** Группы разделов — как на Главной */
export const GROUPS: Record<GroupId, { title: string; text: string }> = {
  progress: { title: 'Мои задания и прогресс', text: 'Отмечайте сделанное — сайт подскажет, что делать дальше' },
  raid: { title: 'Перед рейдом', text: 'Справочник: карты, враги, снаряжение и цены' },
  useful: { title: 'Полезное', text: '' },
};

// top — в верхнем меню на компьютере, tab — в нижней панели на телефоне; остальное — в «Ещё»
export type Route = { id: RouteId; label: string; short?: string; icon: IconName; hint: string; group?: GroupId; top?: boolean; tab?: boolean };
export const ROUTES: Route[] = [
  { id: 'home', label: 'Главная', icon: 'home', hint: 'С чего начать и все разделы', top: true, tab: true },
  { id: 'overview', label: 'Обзор', icon: 'overview', hint: 'Мои текущие задания и что взять в рейд', group: 'progress', top: true, tab: true },
  { id: 'quests', label: 'Квесты', icon: 'quests', hint: 'Задания торговцев, отметки выполненного', group: 'progress', top: true, tab: true },
  { id: 'raid', label: 'Рейд', icon: 'raid', hint: 'План на карту: квесты, команда, сюжет, боссы, выходы', group: 'raid' },
  { id: 'maps', label: 'Карты', icon: 'maps', hint: 'Выходы, спавны, точки заданий', group: 'raid', top: true, tab: true },
  { id: 'market', label: 'Барахолка', short: 'Цены', icon: 'market', hint: 'Цены и кому выгоднее продать', group: 'raid', top: true, tab: true },
  { id: 'weapons', label: 'Оружие', icon: 'weapons', hint: 'Стволы и пробитие патронов', group: 'raid', top: true },
  { id: 'bosses', label: 'Боссы', icon: 'bosses', hint: 'Где появляются и с какой охраной', group: 'raid', top: true },
  { id: 'hideout', label: 'Убежище', icon: 'hideout', hint: 'Что нужно для улучшений', group: 'progress', top: true },
  { id: 'needs', label: 'Нужные предметы', short: 'Нужное', icon: 'keep', hint: 'Что не продавать: для квестов и убежища', group: 'progress' },
  { id: 'story', label: 'Сюжет', icon: 'story', hint: 'Все главы: прохождение, отметки, концовки', group: 'progress', top: true },
  { id: 'terminal', label: 'Терминал', icon: 'terminal', hint: 'Финал сюжета: готовность команды', group: 'progress' },
  { id: 'promo', label: 'Промокоды', icon: 'promo', hint: 'Рабочие коды на снаряжение', group: 'useful' },
  { id: 'guides', label: 'Гайды', icon: 'guides', hint: 'Механики, заработок, лечение', group: 'useful' },
  { id: 'news', label: 'Новости', icon: 'news', hint: 'Ивенты, патчи и анонсы', group: 'useful' },
];

export const routeById = (id: string): Route => ROUTES.find((r) => r.id === id) || ROUTES[0];
