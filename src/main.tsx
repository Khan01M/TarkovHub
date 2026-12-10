import { createRoot } from 'react-dom/client';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import './styles.css';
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

// Тему применяем до первой отрисовки, чтобы не мигало
applyTheme(getTheme());

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary whole>
    <App />
    <OfflineBar />
  </ErrorBoundary>,
);

registerSW();
