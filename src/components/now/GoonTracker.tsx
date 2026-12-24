import type { QuestData } from '../../questdata';

// ---------- Гонщики ----------
function ago(t: number) {
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 60) return `${Math.max(1, min)} мин назад`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} ч назад`;
  return `${Math.round(h / 24)} дн назад`;
}
export default function GoonTracker({ data }: { data: QuestData }) {
  const r = data.goonReports;
  const last = r[0];
  // Без свежих сообщений — одна строка вместо большой пустой карточки
  if (!last) return (
    <div className="card ov-block ov-line ov-goon-empty small">
      <span className="grow"><b>Кочевники</b> <span className="muted">· свежих сообщений нет в этом режиме</span></span>
      <a className="link small" href="#/bosses/knight">Страница Рыцаря →</a>
    </div>
  );
  return (
    <div className="card">
      <h3>Отслеживание Кочевников</h3>
      <p className="muted small">Гонщики — Рыцарь, Птичий Глаз и Большая Труба — кочуют между картами. Последние сообщения игроков (данные tarkov.dev):</p>
      <div className="goon-now">Последний раз: <b>{last.map}</b> · {ago(last.time)}</div>
      <ul className="plain goon-list">{r.slice(1, 8).map((x, i) => <li key={i}>{x.map} <span className="muted small">· {ago(x.time)}</span></li>)}</ul>
      <a className="link small" href="#/bosses/knight">Страница Рыцаря →</a>
    </div>
  );
}
