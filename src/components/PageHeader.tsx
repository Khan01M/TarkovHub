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
  /** Только для вложенной страницы (вместе с back): имя босса, гайда. У самого раздела заголовок всегда из routes.ts —
   *  то же имя, что в меню; title без back не используется, пояснение — в sub */
  title?: ReactNode;
  /** Одна короткая фраза (до ~90 символов) */
  sub?: ReactNode;
  /** Кнопки и поля справа (на телефоне — под заголовком) */
  actions?: ReactNode;
  /** Пилюли с ключевыми числами; пустые (null/false) пропускаются, без пилюль строки нет */
  meta?: ReactNode[];
  /** Ссылка назад, например на список боссов */
  back?: { href: string; label: string };
};

/** Единый заголовок страницы: иконка раздела, название, подзаголовок, действия и пилюли с числами */
export default function PageHeader({ route, title, sub, actions, meta, back }: Props) {
  const r = routeById(route);
  const pills = (meta || []).filter((m) => m !== null && m !== undefined && m !== false && m !== '');
  return (
    <header className="page-head">
      {back && <a href={back.href} className="link small page-head-back">← {back.label}</a>}
      <div className="page-head-row">
        <span className="page-head-icon"><Icon name={r.icon} size={22} /></span>
        <h1 className="page-head-title">{back && title ? title : r.label}</h1>
        {sub && <p className="page-head-sub">{sub}</p>}
        {actions && <div className="page-head-actions">{actions}</div>}
      </div>
      {pills.length > 0 && (
        <div className="page-head-meta">
          {pills.map((m, i) => <span key={i} className="page-head-pill">{m}</span>)}
        </div>
      )}
    </header>
  );
}
