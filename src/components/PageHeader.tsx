import type { ReactNode } from 'react';
import { Icon } from '../icons';
import { routeById, RouteId } from '../routes';

/** «1 гайд», «2 гайда», «5 гайдов» */
export function plural(n: number, [one, few, many]: [string, string, string]) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

type Props = {
  route: RouteId;
  /** По умолчанию — название раздела из routes.ts */
  title?: ReactNode;
  sub?: ReactNode;
  /** Кнопки и поля справа (на телефоне — под заголовком) */
  actions?: ReactNode;
  /** Пилюли с ключевыми числами. null — данные ещё грузятся: место под строку держим, чтобы не прыгало */
  meta?: ReactNode[] | null;
  /** Ссылка назад, например на список боссов */
  back?: { href: string; label: string };
};

/** Единый заголовок страницы: иконка раздела, название, подзаголовок, действия и пилюли с числами */
export default function PageHeader({ route, title, sub, actions, meta, back }: Props) {
  const r = routeById(route);
  const pills = (meta || []).filter((m) => m !== null && m !== undefined && m !== false && m !== '');
  return (
    <header className="ph">
      {back && <a href={back.href} className="link small ph-back">← {back.label}</a>}
      <div className="ph-row">
        <span className="ph-icon"><Icon name={r.icon} size={22} /></span>
        <div className="ph-text">
          <h1 className="ph-title">{title ?? r.label}</h1>
          {sub && <p className="ph-sub">{sub}</p>}
        </div>
        {actions && <div className="ph-actions">{actions}</div>}
      </div>
      {meta !== undefined && (
        <div className="ph-meta">
          {pills.map((m, i) => <span key={i} className="ph-pill">{m}</span>)}
        </div>
      )}
    </header>
  );
}
