// Обычные слова игрока для глобального поиска: синонимы разделов и пункты-действия.
// Только списки слов, без разбора фраз и без словаря сленга. Подбор — в search.ts.
import { PEN_CHIPS } from './ammoPen';
import type { PenChip } from './ammoPen';
import type { IconName } from './icons';
import type { RouteId } from './routes';

/** Дополнительные слова, по которым находится раздел (кроме названия и подсказки) */
export const ROUTE_WORDS: Partial<Record<RouteId, string>> = {
  home: 'обзор, текущие задания, куда идти, что делать сейчас',
  hideout: 'крафт крафты скрафтить производство, верстак, станция, станции, уровень убежища, круг сектантов, генератор, медблок, кухня',
  market: 'что продать, кому продать, барахолка',
  needs: 'что оставить, что не продавать',
  raid: 'друзья, команда, тиммейты',
  maps: 'выходы, эвакуация',
  traders: 'торговец, ассортимент, бартер, лояльность, уровень лояльности',
  quests: 'уровень ЧВК, мой уровень',
};

/** Что сделать после перехода (или вместо него). Выполняет components/GlobalSearch.tsx */
export type Act =
  | { type: 'scroll'; selector: string }
  | { type: 'pen'; cls: Exclude<PenChip, ''> }
  | { type: 'theme' }
  | { type: 'map'; id: string };

export type Action = {
  id: string;
  title: string;
  sub: string;
  icon: IconName;
  words: string;
  /** Нет адреса — только действие на текущей странице */
  href?: string;
  act?: Act;
  /** Показывать, только если одно из слов запроса начинается так: иначе название карты или «патрон» поднимали бы действие выше самих карт и предметов */
  need?: string[];
};

const ACTIONS: Action[] = [
  { id: 'logs', title: 'Импорт квестов из логов игры', sub: 'На странице «Квесты»', icon: 'quests',
    words: 'логи, папка Logs, импорт, импортировать', href: '#/quests', act: { type: 'scroll', selector: '.log-import' } },
  { id: 'timers', title: 'Таймеры торговцев', sub: 'Когда обновится ассортимент — на Главной', icon: 'home',
    words: 'таймер, обновление торговца, обновления торговцев, ресток', href: '#/home', act: { type: 'scroll', selector: '.nv-quick-live' },
    need: ['тайм', 'обнов', 'рест'] }, // по одному «торговцы» первым должен быть раздел, а не таймеры
  { id: 'servers', title: 'Статус серверов', sub: 'На Главной', icon: 'home',
    words: 'сервер, серверы, работает ли игра', href: '#/home', act: { type: 'scroll', selector: '.nv-quick-live' } },
  { id: 'theme', title: 'Тема оформления', sub: 'Открыть выбор темы', icon: 'more',
    words: 'тема, настройки, цвета, оформление', act: { type: 'theme' } },
  { id: 'goons', title: 'Goons: Knight, Birdeye, Big Pipe', sub: 'Где их искать', icon: 'bosses',
    words: 'кочевники, гуны, гунны, гоны, гонщики, рыцарь, найт, птичий глаз, бёрдай, бердай, большая труба, биг пайп', href: '#/bosses/knight' },
  ...PEN_CHIPS.map((c): Action => ({
    id: 'pen' + c, title: `Патроны: пробивает ${c} класс`, sub: 'Оружие и патроны → «Патроны»', icon: 'weapons',
    words: `пробитие, пробить броню ${c} класса, патрон`, href: '#/weapons', act: { type: 'pen', cls: c }, need: ['проб', 'клас'],
  })),
];

/** Все пункты-действия; выходы — по одному на карту, торговцы — по имени, когда данные загружены */
export const actions = (maps: { id: string; name: string }[] = [], traders: { id: string; name: string; slug?: string }[] = []): Action[] => [
  ...ACTIONS,
  ...traders.map((t): Action => ({
    id: 'trader-' + t.id, title: t.name, sub: 'Торговец: что продаёт и что вам доступно', icon: 'market', words: '', href: `#/traders/${t.slug || t.id}`,
  })),
  ...maps.map((m): Action => ({
    id: 'exits-' + m.id, title: `Выходы: ${m.name}`, sub: 'Схема карты с выходами', icon: 'maps',
    words: `выходы на карте, эвакуация, выход на ${m.name}`, href: '#/maps', act: { type: 'map', id: m.id }, need: ['выход', 'эвакуац'],
  })),
];
