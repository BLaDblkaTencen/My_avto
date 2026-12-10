import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, useResource } from "./api.js";
import {
  asNumber, Deadlines, EmptyPlan, ErrorMessage, Field, formatDate, formatKm, formatTimestamp,
  Loading, PageTitle, Status, WorkList,
} from "./ui.jsx";

function MileageForm({ car, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      onSaved(await api("/car/mileage", { method: "PATCH", body: { mileage: asNumber(form.get("mileage")) } }));
      setEditing(false);
    } catch (failure) { setError(failure); }
    finally { setBusy(false); }
  }
  if (!editing) {
    return <button className="button secondary" onClick={() => setEditing(true)}>Обновить пробег</button>;
  }
  return <form className="mileage-form form-flow" onSubmit={submit}>
    <ErrorMessage error={error} />
    <Field label="Текущий пробег, км" name="mileage" type="number" inputMode="numeric"
      min="0" max="999999999" required defaultValue={car.mileage} autoFocus error={error} />
    <div className="actions">
      <button className="button primary" disabled={busy}>Сохранить</button>
      <button className="button secondary" type="button" disabled={busy} onClick={() => { setEditing(false); setError(null); }}>
        Отмена
      </button>
    </div>
  </form>;
}

export function Dashboard({ car, updateCar }) {
  const resource = useResource("/works");
  const ordered = resource.data?.filter(work => work.status !== "awaiting") ?? [];
  const [first, ...next] = ordered.slice(0, 3);
  return <>
    <PageTitle title="Мой автомобиль">
      <Link to="/works" className="button secondary">Список работ</Link>
    </PageTitle>
    <section className="panel car-panel" aria-label="Автомобиль и пробег">
      <div>
        <h2>{car.make} {car.model}</h2>
        <p className="muted car-meta">{[car.model_year, car.engine, car.market].filter(Boolean).join(" · ")}</p>
        <p className="odometer">{formatKm(car.mileage)}</p>
        <p className="muted timestamp">Обновлено {formatTimestamp(car.mileage_updated_at)}</p>
      </div>
      <MileageForm car={car} onSaved={vehicle => { updateCar(vehicle); resource.reload(); }} />
    </section>
    <ErrorMessage error={resource.error} retry={resource.reload} />
    {resource.data === undefined && !resource.error && <Loading />}
    {resource.data && !first && <EmptyPlan waiting={resource.data.length > 0} />}
    {first && <>
      <section className="next-service" aria-labelledby="next-heading">
        <div className="next-heading">
          <h2 id="next-heading">Ближайшее ТО</h2>
          <Status value={first.status} />
        </div>
        <Link className="next-title" to={`/works/${first.id}`}>{first.title}</Link>
        <Deadlines work={first} />
      </section>
      {next.length > 0 && <section className="coming-up" aria-labelledby="following-heading">
        <h2 id="following-heading">Следующие работы</h2>
        <WorkList works={next} />
      </section>}
    </>}
  </>;
}

export function Works() {
  const resource = useResource("/works");
  return <>
    <PageTitle title="План работ">
      {resource.data?.length > 0 && <Link to="/works/new" className="button primary">Добавить работу</Link>}
    </PageTitle>
    <ErrorMessage error={resource.error} retry={resource.reload} />
    {resource.data === undefined && !resource.error && <Loading />}
    {resource.data && (resource.data.length ? <WorkList works={resource.data} /> : <EmptyPlan />)}
  </>;
}

function DeleteDialog({ title, busy, onCancel, onDelete }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);
  return <dialog ref={dialog} onCancel={event => {
    event.preventDefault();
    if (!busy) onCancel();
  }} aria-labelledby="delete-title">
    <h2 id="delete-title">Удалить работу?</h2>
    <p>«{title}» будет удалена из плана.</p>
    <div className="actions">
      <button className="button secondary" onClick={onCancel} disabled={busy} autoFocus>Отмена</button>
      <button className="button danger" onClick={onDelete} disabled={busy}>Удалить</button>
    </div>
  </dialog>;
}

export function WorkDetails() {
  const { id } = useParams();
  const path = `/works/${id}`;
  const resource = useResource(path);
  const work = resource.data;
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(null);

  async function change(deleting) {
    setBusy(true);
    setMessage("");
    setError(null);
    try {
      if (deleting) {
        await api(path, { method: "DELETE" });
        navigate("/works", { replace: true });
      } else {
        await api(`${path}/complete`, { method: "POST" });
        setMessage("Выполнение сохранено");
        resource.reload();
      }
    } catch (failure) {
      setError(failure);
      setConfirm(false);
    } finally { setBusy(false); }
  }

  return <>
    <Link className="back-link" to="/works">К списку работ</Link>
    <ErrorMessage error={resource.error} retry={resource.error?.status === 404 ? undefined : resource.reload} />
    {work === undefined && !resource.error && <Loading />}
    {work && <>
      <PageTitle title={work.title}><Status value={work.status} /></PageTitle>
      <section className="panel detail-panel" aria-label="Сведения о работе">
        <dl className="detail-grid">
          <div><dt>Следующий срок</dt><dd><Deadlines work={work} /></dd></div>
          <div><dt>Последнее ТО</dt><dd>
            {work.last_date || work.last_mileage != null
              ? [work.last_date && formatDate(work.last_date), work.last_mileage != null && formatKm(work.last_mileage)].filter(Boolean).join(" · ")
              : "Не указано"}
          </dd></div>
          <div><dt>Интервал по времени</dt><dd>{work.track_date ? work.interval_months ? `${work.interval_months} мес.` : "Устанавливается вручную" : "Отключён"}</dd></div>
          <div><dt>Интервал по пробегу</dt><dd>{work.track_mileage ? work.interval_km ? formatKm(work.interval_km) : "Устанавливается вручную" : "Отключён"}</dd></div>
        </dl>
        {work.source_url && <div className="source-note">
          <p>{work.applicability}</p>
          <a href={work.source_url} target="_blank" rel="noreferrer">Регламент производителя</a>
        </div>}
      </section>
      <ErrorMessage error={error} />
      {message && <p className="success-message" role="status">{message}</p>}
      <div className="actions detail-actions">
        {work.awaiting_deadline
          ? <Link className="button primary" to={`${path}/edit`}>Назначить срок</Link>
          : <><button className="button primary" disabled={busy} onClick={() => change(false)}>Отметить выполненной</button>
            <Link className="button secondary" to={`${path}/edit`}>Редактировать</Link></>}
        <button className="button secondary danger-quiet" disabled={busy} onClick={() => setConfirm(true)}>Удалить</button>
      </div>
      {confirm && <DeleteDialog title={work.title} busy={busy} onCancel={() => setConfirm(false)} onDelete={() => change(true)} />}
    </>}
  </>;
}

const emptyDraft = {
  title: "", work_type_id: "", track_date: true, track_mileage: true,
  interval_months: "", interval_km: "", planned_date: "", planned_mileage: "", last_date: "", last_mileage: "",
};

function datePlusMonths(isoDate, months) {
  const value = new Date(`${isoDate}T00:00:00Z`);
  const day = value.getUTCDate();
  value.setUTCDate(1);
  value.setUTCMonth(value.getUTCMonth() + months);
  const end = new Date(value);
  end.setUTCMonth(value.getUTCMonth() + 1, 0);
  value.setUTCDate(Math.min(day, end.getUTCDate()));
  return value.toISOString().slice(0, 10);
}

function WorkForm({ work, catalog = [] }) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(() => Object.fromEntries(
    Object.entries(emptyDraft).map(([field, initial]) => [field, work ? (work[field] ?? "") : initial]),
  ));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const suggestion = catalog.find(entry => entry.id === draft.work_type_id);

  function chooseTemplate(event) {
    const entry = catalog.find(value => value.id === event.target.value);
    setDraft(entry ? {
      ...emptyDraft, title: entry.title, work_type_id: entry.id,
      interval_months: entry.interval_months ?? "", interval_km: entry.interval_km ?? "",
      track_date: entry.interval_months != null, track_mileage: entry.interval_km != null,
    } : { ...emptyDraft });
  }

  function setField(event) {
    const { name, value } = event.target;
    setDraft(current => ({ ...current, [name]: value }));
  }

  function toggle(field, plannedField, checked) {
    setDraft(current => ({ ...current, [field]: checked, [plannedField]: checked ? current[plannedField] : "" }));
  }

  const suggestedDate = draft.track_date && !draft.planned_date && draft.last_date && Number(draft.interval_months) > 0;
  const suggestedMileage = draft.track_mileage && draft.planned_mileage === "" && draft.last_mileage !== "" && Number(draft.interval_km) > 0;
  function fillDeadlines() {
    setDraft(current => ({
      ...current,
      planned_date: suggestedDate ? datePlusMonths(current.last_date, Number(current.interval_months)) : current.planned_date,
      planned_mileage: suggestedMileage ? Number(current.last_mileage) + Number(current.interval_km) : current.planned_mileage,
    }));
  }

  async function submit(event) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const saved = await api(work ? `/works/${work.id}` : "/works", {
        method: work ? "PUT" : "POST",
        body: {
          ...draft, title: draft.title.trim(), work_type_id: draft.work_type_id || null,
          interval_months: asNumber(draft.interval_months), interval_km: asNumber(draft.interval_km),
          planned_date: draft.planned_date || null, planned_mileage: asNumber(draft.planned_mileage),
          last_date: draft.last_date || null, last_mileage: asNumber(draft.last_mileage),
        },
      });
      navigate(`/works/${saved.id}`, { replace: true });
    } catch (failure) { setError(failure); }
    finally { setBusy(false); }
  }

  const field = (name, label, props = {}) => <Field label={label} name={name}
    value={draft[name]} onChange={setField} error={error} {...props} />;

  return <div className="narrow">
    <Link className="back-link" to={work ? `/works/${work.id}` : "/works"}>{work ? "К карточке работы" : "К списку работ"}</Link>
    <PageTitle title={work ? "Редактирование работы" : "Добавить работу"} />
    <form className="panel form-flow" onSubmit={submit}>
      <ErrorMessage error={error} />
      {!work && catalog.length > 0 && <Field label="Предложения для автомобиля" name="work_type_id" error={error}>
        {props => <select {...props} value={draft.work_type_id} onChange={chooseTemplate}>
          <option value="">Своя работа</option>
          {catalog.map(entry => <option value={entry.id} key={entry.id}>{entry.title}</option>)}
        </select>}
      </Field>}
      {suggestion && <div className="source-note">
        <p>{suggestion.applicability}</p>
        <a href={suggestion.source_url} target="_blank" rel="noreferrer">Регламент производителя</a>
      </div>}
      {field("title", "Название работы", { required: true, maxLength: 100 })}
      <fieldset className="fieldset">
        <legend>Плановый срок</legend>
        <p className="field-note muted">Укажите дату, пробег или оба значения.</p>
        <div className="field-grid">
          <div className="criterion">
            <label className="checkbox"><input type="checkbox" checked={draft.track_date} disabled={!draft.track_mileage}
              onChange={event => toggle("track_date", "planned_date", event.target.checked)} /> По дате</label>
            {draft.track_date && field("planned_date", "Дата следующего ТО", { type: "date" })}
          </div>
          <div className="criterion">
            <label className="checkbox"><input type="checkbox" checked={draft.track_mileage} disabled={!draft.track_date}
              onChange={event => toggle("track_mileage", "planned_mileage", event.target.checked)} /> По пробегу</label>
            {draft.track_mileage && field("planned_mileage", "Пробег следующего ТО, км", {
              type: "number", min: 0, max: 1099999999, inputMode: "numeric",
            })}
          </div>
        </div>
      </fieldset>
      <fieldset className="fieldset">
        <legend>Интервал и последнее ТО</legend>
        <p className="field-note muted">Необязательно. Эти данные помогают рассчитать следующий срок.</p>
        <div className="field-grid">
          {field("interval_months", "Интервал, мес.", { type: "number", min: 1, max: 1200, inputMode: "numeric" })}
          {field("interval_km", "Интервал, км", { type: "number", min: 1, max: 100000000, inputMode: "numeric" })}
          {field("last_date", "Дата последнего ТО", { type: "date" })}
          {field("last_mileage", "Пробег при последнем ТО, км", { type: "number", min: 0, max: 999999999, inputMode: "numeric" })}
        </div>
        {(suggestedDate || suggestedMileage) && <button className="button secondary" type="button" onClick={fillDeadlines}>Рассчитать срок</button>}
      </fieldset>
      <button className="button primary" type="submit" disabled={busy}>{busy ? "Сохраняем…" : "Сохранить работу"}</button>
    </form>
  </div>;
}

function NewWork() {
  const resource = useResource("/catalog");
  return <>
    <ErrorMessage error={resource.error} retry={resource.reload} />
    {resource.data === undefined && !resource.error ? <Loading /> : <WorkForm catalog={resource.data} />}
  </>;
}

function ExistingWork({ id }) {
  const resource = useResource(`/works/${id}`);
  if (resource.error) return <ErrorMessage error={resource.error} />;
  if (!resource.data) return <Loading />;
  return <WorkForm work={resource.data} />;
}

export function WorkEditor() {
  const { id } = useParams();
  return id ? <ExistingWork key={id} id={id} /> : <NewWork />;
}
