import { Link } from "react-router-dom";

const km = new Intl.NumberFormat("ru-RU");
const moscow = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow", day: "2-digit", month: "2-digit", year: "numeric",
});
const statusNames = {
  overdue: "Просрочено", soon: "Скоро", planned: "В плане", awaiting: "Нужен новый срок",
};

export const formatKm = value => `${km.format(value)} км`;
export const formatDate = value => value ? value.split("-").reverse().join(".") : "—";
export const formatTimestamp = value => moscow.format(new Date(value));
export const asNumber = value => value === "" || value == null ? null : Number(value);
export const errorText = error => error instanceof TypeError ? "Нет связи с сервером. Повторите попытку." : error?.message;

export function PageTitle({ title, children }) {
  return <header className="page-title"><h1>{title}</h1>{children}</header>;
}

export function Field({ label, name, error, children, ...attributes }) {
  const hint = error?.fields?.[name];
  const id = `field-${name}`;
  const fieldProps = {
    id, name, "aria-invalid": hint ? true : undefined,
    "aria-describedby": hint ? `${id}-error` : undefined, ...attributes,
  };
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    {children ? children(fieldProps) : <input {...fieldProps} />}
    {hint && <span className="field-error" id={`${id}-error`}>{hint}</span>}
  </div>;
}

export function ErrorMessage({ error, retry }) {
  if (!error) return null;
  return <div className="error-message" role="alert">
    <span>{errorText(error)}</span>
    {retry && <button className="button secondary" onClick={retry}>Повторить</button>}
  </div>;
}

export function Loading() {
  return <p className="muted" role="status">Загрузка…</p>;
}

export function Status({ value }) {
  return <span className={`status status-${value}`}>{statusNames[value]}</span>;
}

export function Deadlines({ work }) {
  const { planned_date: date, planned_mileage: mileage, days_left: days, km_left: remaining } = work;
  if (!date && mileage == null) return <span className="muted">Следующий срок пока не задан</span>;
  return <span className="deadlines">
    {date && <span>{days === 0 ? "Сегодня" : formatDate(date)}</span>}
    {mileage != null && <span>{formatKm(mileage)}
      {remaining === 0 ? " · пробег достигнут" : remaining != null && remaining < 0 ? ` · превышен на ${formatKm(-remaining)}` : ""}
    </span>}
  </span>;
}

export function WorkList({ works }) {
  return <ul className="work-list">{works.map(work => <li key={work.id}>
    <Link className="work-row" to={`/works/${work.id}`}>
      <div><strong>{work.title}</strong><Deadlines work={work} /></div>
      <Status value={work.status} />
    </Link>
  </li>)}</ul>;
}

export function EmptyPlan({ waiting = false }) {
  return <div className="panel empty">
    <h2>{waiting ? "Назначьте следующий срок" : "План пока пуст"}</h2>
    <p>{waiting ? "Работы без срока появятся в прогнозе после ввода даты или пробега." : "Добавьте работу и задайте срок по дате или пробегу."}</p>
    <Link className="button primary" to={waiting ? "/works" : "/works/new"}>
      {waiting ? "Открыть список работ" : "Добавить работу"}
    </Link>
  </div>;
}
