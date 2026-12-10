import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { api, usePlanRequest, useResource } from "./api.js";
import { forgetImportedPlan, storedGuestPlan } from "./guest.js";
import { asNumber, ErrorMessage, Field, Loading, PageTitle } from "./ui.jsx";

export function Landing({ account, guest, onGuest, guestError }) {
  return <section className="landing">
    <h1>Планируйте ТО<br />по дате и пробегу</h1>
    <p>Добавьте автомобиль и работы по обслуживанию. АвтоТО покажет, что нужно сделать в первую очередь.</p>
    {account
      ? <Link className="button primary" to="/app">Открыть мой план</Link>
      : <div className="actions">
        <button className="button primary" onClick={onGuest}>{guest ? "Открыть гостевой план" : "Начать без регистрации"}</button>
        <Link className="button secondary" to="/register">Зарегистрироваться</Link>
      </div>}
    <ErrorMessage error={guestError} />
  </section>;
}

export function Transfer({ accountCar, onImported, onRefreshAccount }) {
  const [snapshot] = useState(storedGuestPlan);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const next = accountCar ? "/app" : "/setup";
  if (!snapshot?.car) return <Navigate to={next} replace />;

  async function savePlan() {
    setError(null);
    setBusy(true);
    try {
      const car = await api("/guest-plan", {
        method: "POST",
        body: { car: snapshot.car, works: snapshot.works, replace_car_id: accountCar?.id ?? null },
      });
      try { forgetImportedPlan(snapshot); }
      catch { /* The account now has a copy even if browser storage is unavailable. */ }
      onImported(car);
    } catch (failure) {
      setError(failure);
      if (failure.status === 409) {
        try { await onRefreshAccount(); }
        catch { /* Keep the original conflict visible. */ }
      }
    } finally { setBusy(false); }
  }

  return <section className="narrow">
    <PageTitle title="Сохранить гостевой план в аккаунте" />
    <div className="panel form-flow">
      <p>Гостевой автомобиль — {snapshot.car.make} {snapshot.car.model}. Работ в плане — {snapshot.works.length}.</p>
      {accountCar && <p>В аккаунте уже есть автомобиль {accountCar.make} {accountCar.model}. Замена удалит его текущий план.</p>}
      <ErrorMessage error={error} />
      <div className="actions">
        <button className="button primary" disabled={busy} onClick={savePlan}>
          {busy ? "Переносим…" : accountCar ? "Заменить план в аккаунте" : "Перенести план"}
        </button>
        {!busy && <Link className="button secondary" to={next}>
          {accountCar ? "Оставить план в аккаунте" : "Пропустить"}
        </Link>}
      </div>
    </div>
  </section>;
}

export function AuthPage({ mode, authenticate }) {
  const registering = mode === "register";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(event) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try { await authenticate(mode, { email: email.trim(), password }); }
    catch (failure) {
      setPassword("");
      setError(failure);
    } finally { setBusy(false); }
  }

  return <div className="narrow">
    <PageTitle title={registering ? "Регистрация" : "Вход в АвтоТО"} />
    <form className="panel form-flow" onSubmit={submit}>
      <ErrorMessage error={error} />
      <Field label="Email" name="email" type="email" autoComplete="email" required
        value={email} onChange={event => setEmail(event.target.value)} error={error} />
      <Field label={registering ? "Пароль, от 10 символов" : "Пароль"} name="password"
        type="password" autoComplete={registering ? "new-password" : "current-password"}
        required minLength={registering ? 10 : 1} maxLength={128}
        value={password} onChange={event => setPassword(event.target.value)} error={error} />
      <button className="button primary" type="submit" disabled={busy}>
        {busy ? "Подождите…" : registering ? "Создать аккаунт" : "Войти"}
      </button>
    </form>
    <p className="muted auth-link">{registering ? "Есть аккаунт? " : "Впервые в АвтоТО? "}
      <Link to={registering ? "/login" : "/register"}>{registering ? "Войти" : "Зарегистрироваться"}</Link>
    </p>
  </div>;
}

export function Setup({ onCreated }) {
  const request = usePlanRequest();
  const catalog = useResource("/vehicles");
  const [selected, setSelected] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    const preset = catalog.data?.find(vehicle => vehicle.id === selected);
    const identity = preset ? {
      vehicle_config_id: preset.id, make: preset.make, model: preset.model, model_year: preset.model_year,
      engine: preset.engine, market: preset.market,
    } : {
      make: form.get("make"), model: form.get("model"), model_year: asNumber(form.get("model_year")),
      engine: form.get("engine")?.trim() || null,
    };
    try {
      onCreated(await request("/car", {
        method: "POST",
        body: { ...identity, mileage: asNumber(form.get("mileage")), monthly_mileage: asNumber(form.get("monthly_mileage")) },
      }));
    } catch (failure) {
      if (failure.status === 409) {
        try {
          const existing = await request("/car");
          if (existing) { onCreated(existing); return; }
        } catch { /* Keep the original setup error visible. */ }
      }
      setError(failure);
    } finally { setBusy(false); }
  }

  return <div className="narrow">
    <PageTitle title="Добавьте автомобиль" />
    <form className="panel form-flow" onSubmit={submit}>
      <ErrorMessage error={error} />
      <ErrorMessage error={catalog.error} retry={catalog.reload} />
      {catalog.data === undefined && !catalog.error && <Loading />}
      <Field label="Комплектация" name="vehicle_config_id" error={error}>
        {props => <select {...props} value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">Ввести данные вручную</option>
          {(catalog.data ?? []).map(vehicle => <option value={vehicle.id} key={vehicle.id}>
            {vehicle.make} {vehicle.model} · {vehicle.model_year} · {vehicle.engine} · {vehicle.market}
          </option>)}
        </select>}
      </Field>
      {selected
        ? <p className="muted field-note">При добавлении работ появятся предложения из регламента этой комплектации.</p>
        : <div className="field-grid">
          <Field label="Марка" name="make" required maxLength={100} error={error} />
          <Field label="Модель" name="model" required maxLength={100} error={error} />
          <Field label="Год выпуска" name="model_year" type="number" inputMode="numeric"
            min="1886" max="2200" required error={error} />
          <Field label="Двигатель (необязательно)" name="engine" maxLength={100} error={error} />
        </div>}
      <div className="field-grid">
        <Field label="Текущий пробег, км" name="mileage" type="number" inputMode="numeric"
          min="0" max="999999999" required error={error} />
        <Field label="Средний пробег в месяц, км" name="monthly_mileage" type="number" inputMode="numeric"
          min="1" max="1000000" required defaultValue="1000" error={error} />
      </div>
      <button className="button primary" type="submit" disabled={busy}>{busy ? "Сохраняем…" : "Сохранить автомобиль"}</button>
    </form>
  </div>;
}
