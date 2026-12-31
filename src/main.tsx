import { createRoot } from 'react-dom/client';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
// Шрифт заголовков и цифр (круг 6): Oswald 500/600, только кириллица и латиница — локально, CSP font-src 'self'
import '@fontsource/oswald/cyrillic-500.css';
import '@fontsource/oswald/latin-500.css';
import '@fontsource/oswald/cyrillic-600.css';
import '@fontsource/oswald/latin-600.css';
import './styles.css';
// Токены и утилиты круга 6 — сразу после базы, их имена — контракт для других веток
import './styles/r6-tokens.css';
import './styles/header.css';
import { applyTheme, getTheme } from './theme';
import { OfflineBar, registerSW } from './pwa';
import './styles/pages.css';
import './styles/r3-quests.css';
import './styles/r3-raid.css';
import './styles/r3-misc.css';
import './styles/r4-team.css';
import './styles/r4-feedback.css';
import './styles/r4-lists.css';
import './styles/r5-home.css';
import './styles/r5-a11y.css';
import './styles/r5-pages.css';
import './styles/logwatch.css';
import './styles/friends-done.css';
import './styles/story-now.css';
import './styles/trader-timers.css';
import './styles/raid-stats.css';
import './styles/news.css';
import './styles/nav-ia.css';
import './styles/search.css';
// Круг 6, «полевой планшет»: вид и движение — последними, поверх всего
import './styles/r6-look.css';
import './styles/r6-motion.css';
// Переделанные под r6 страницы — после основы
import './styles/raid-plan.css';
import './styles/r6-page-quests.css';
import './styles/r6-page-market.css';
import './styles/r6-modal.css';
import './styles/r6-page-raidref.css';
import './styles/r6-page-story.css';
import './styles/ui-w1a.css';
// Новый вид сайта: общий набор элементов (k-*), затем убежище и торговцы
import './styles/hideout-kit.css';
import './styles/hideout-scene.css';
import './styles/hideout-circle.css';
import './styles/hideout-traders.css';
// Новый вид страниц: у каждой свой файл, всегда последними. Новых подключений сюда не нужно
import './styles/ux-home.css';
import './styles/ux-raid.css';
import './styles/ux-maps.css';
import './styles/three-d.css';
import './styles/ux-quests.css';
import './styles/ux-needs.css';
import './styles/ux-ref.css';
import './styles/holiday.css';
// Правила, общие для всех страниц: спокойный выбор, компактный верх на телефоне, меню тем
import './styles/design-pass.css';

// Тему применяем до первой отрисовки, чтобы не мигало
applyTheme(getTheme());

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary whole>
    <App />
    <OfflineBar />
  </ErrorBoundary>,
);

registerSW();
