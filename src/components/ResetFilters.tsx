// Видимый сброс, когда поиск или фильтры восстановлены из прошлого захода (storage.ts: useSession)
export default function ResetFilters({ onClick, label = 'Сбросить поиск и фильтры' }: { onClick: () => void; label?: string }) {
  return <button type="button" className="linkbtn small r3-reset" onClick={onClick}>✕ {label}</button>;
}
