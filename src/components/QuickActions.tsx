import { Icon, IconName } from '../icons';
import TraderTimers from './TraderTimers';
import ServerStatus from './ServerStatus';
import { openSearch } from './GlobalSearch';
import { plural } from './PageHeader';
import { usePromo, promoCounts } from '../promoData';

/** Быстрые действия на Главной: частые задачи — в один клик, без поиска по меню */
type Action = { title: string; text: string; icon: IconName; href?: string; onClick?: () => void; main?: boolean };
const ACTIONS: Action[] = [
  { title: 'План на рейд', text: 'Карта, квесты, команда, боссы и выходы', icon: 'raid', href: '#/raid', main: true },
  { title: 'Мои задания сейчас', text: 'Что делать и куда идти', icon: 'overview', href: '#/overview' },
  { title: 'Цена и нужен ли предмет', text: 'Поиск по названию', icon: 'market', onClick: () => openSearch() },
  { title: 'Что не продавать', text: 'Для квестов и убежища', icon: 'keep', href: '#/needs' },
  { title: 'Выходы и боссы', text: 'Схемы карт', icon: 'maps', href: '#/maps' },
];

/** Плитка «Промокоды»: сколько кодов работает (public/promocodes.json, тот же загрузчик, что у страницы) */
function promoAction(active: number, check: number): Action {
  const title = active > 0 ? `Промокоды: ${active} ${plural(active, ['рабочий', 'рабочих', 'рабочих'])}` : 'Промокоды';
  const text = check > 0 ? `ещё ${check} — проверьте` : 'Коды на снаряжение';
  return { title, text, icon: 'promo', href: '#/promo' };
}

export default function QuickActions() {
  const { data } = usePromo();
  const { active, check } = promoCounts(data.codes);
  const actions = [...ACTIONS, promoAction(active, check)];
  return (
    <section className="nv-quick" aria-labelledby="nv-quick-h">
      <h2 id="nv-quick-h" className="nv-quick-h">Быстро</h2>
      <div className="nv-quick-grid nv-quick-grid-6">
        {actions.map((a) => {
          const inner = (
            <>
              <span className="nv-quick-ico"><Icon name={a.icon} size={20} /></span>
              <span className="nv-quick-body">
                <span className="nv-quick-title">{a.title}</span>
                <span className="muted small">{a.text}</span>
              </span>
            </>
          );
          const cls = `card nv-quick-act${a.main ? ' nv-quick-main' : ''}`;
          return a.href
            ? <a key={a.href} className={cls} href={a.href}>{inner}</a>
            : <button key={a.title} type="button" className={cls} onClick={a.onClick} aria-haspopup="dialog">{inner}</button>;
        })}
      </div>
      <div className="nv-quick-live">
        <TraderTimers compact />
        <ServerStatus compact />
      </div>
    </section>
  );
}
