import { api, ApiError } from "./api.js";

const KEY = "avtoto.guest.v1";
const moscowDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit",
});

export function readGuestPlan() {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === null) return null;
    const plan = JSON.parse(stored);
    if (!plan || !Array.isArray(plan.works) || !Number.isSafeInteger(plan.nextId) ||
        (plan.car !== null && typeof plan.car !== "object")) throw new Error();
    return plan;
  } catch {
    throw new Error("Не удалось открыть гостевой план. Проверьте доступ сайта к хранилищу браузера.");
  }
}

function save(plan) {
  try { localStorage.setItem(KEY, JSON.stringify(plan)); }
  catch { throw new Error("Не удалось сохранить план в браузере. Проверьте настройки хранилища и свободное место."); }
}

export function startGuestPlan() {
  const plan = readGuestPlan();
  if (plan) return plan;
  const empty = { car: null, works: [], nextId: 1 };
  save(empty);
  return empty;
}

export function storedGuestPlan() {
  try { return readGuestPlan(); }
  catch { return null; }
}

export function forgetImportedPlan(snapshot) {
  if (JSON.stringify(readGuestPlan()) === JSON.stringify(snapshot)) localStorage.removeItem(KEY);
}

export function datePlusMonths(isoDate, months) {
  const value = new Date(`${isoDate}T00:00:00Z`);
  const day = value.getUTCDate();
  value.setUTCDate(1);
  value.setUTCMonth(value.getUTCMonth() + months);
  const end = new Date(value);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  value.setUTCDate(Math.min(day, end.getUTCDate()));
  return value.toISOString().slice(0, 10);
}

function stateWithForecast(work, car, today) {
  if (work.awaiting_deadline) return { ...work, status: "awaiting", days_left: null, km_left: null, forecast_days: null };
  const days = work.planned_date ? (Date.parse(work.planned_date) - Date.parse(today)) / 86400000 : null;
  const km = work.planned_mileage == null ? null : work.planned_mileage - car.mileage;
  const status = (days !== null && days < 0) || (km !== null && km <= 0) ? "overdue"
    : (days !== null && days <= 30) || (km !== null && km <= 1000) ? "soon" : "planned";
  const forecast = Math.min(days ?? Infinity, km == null ? Infinity : km * 30 / car.monthly_mileage);
  return { ...work, status, days_left: days, km_left: km, forecast_days: forecast };
}

const groups = { overdue: 0, soon: 1, planned: 1, awaiting: 2 };

function failure(status, detail, fields) {
  throw new ApiError(status, { detail, fields });
}

function activeWork(body, today) {
  const title = body.title.trim();
  const planned_date = body.track_date ? body.planned_date : null;
  const planned_mileage = body.track_mileage ? body.planned_mileage : null;
  if (!title) failure(422, "Введите название работы", { title: "Укажите название работы" });
  if (!planned_date && planned_mileage == null) failure(422, "Укажите хотя бы один плановый срок");
  if (body.last_date && body.last_date > today) {
    failure(422, "Проверьте поля формы", { last_date: "Дата последнего ТО не может быть позже сегодняшней" });
  }
  return { ...body, title, planned_date, planned_mileage, awaiting_deadline: false };
}

function complete(work, car, today) {
  if (work.awaiting_deadline) return work;
  const planned_date = work.track_date && work.interval_months ? datePlusMonths(today, work.interval_months) : null;
  const planned_mileage = work.track_mileage && work.interval_km ? car.mileage + work.interval_km : null;
  return {
    ...work, planned_date, planned_mileage, last_date: today, last_mileage: car.mileage,
    awaiting_deadline: planned_date == null && planned_mileage == null,
  };
}

export async function guestRequest(path, { method = "GET", body, signal } = {}) {
  if (path === "/vehicles") return api(path, { signal });
  const plan = readGuestPlan();
  if (!plan) failure(409, "Начните гостевой сеанс на главной странице");
  const { car } = plan;
  if (path === "/car" && method === "GET") return car;
  if (path === "/car" && method === "POST") {
    if (car) failure(409, "Автомобиль уже добавлен");
    const make = body.make?.trim();
    const model = body.model?.trim();
    if (!make || !model) failure(422, "Укажите марку и модель автомобиля");
    plan.car = { ...body, id: 1, make, model, mileage_updated_at: new Date().toISOString() };
    save(plan);
    return plan.car;
  }
  if (!car) failure(409, "Сначала добавьте автомобиль");
  if (path === "/car/mileage" && method === "PATCH") {
    plan.car = { ...car, mileage: body.mileage, mileage_updated_at: new Date().toISOString() };
    save(plan);
    return plan.car;
  }
  if (path === "/catalog") {
    return car.vehicle_config_id ? api(`/catalog/${encodeURIComponent(car.vehicle_config_id)}`, { signal }) : [];
  }
  const today = moscowDate.format(new Date());
  if (path === "/works" && method === "GET") {
    return plan.works.map(work => stateWithForecast(work, car, today)).sort((a, b) =>
      groups[a.status] - groups[b.status] || a.forecast_days - b.forecast_days || a.id - b.id,
    );
  }
  if (path === "/works" && method === "POST") {
    const work = { ...activeWork(body, today), id: plan.nextId++ };
    plan.works.push(work);
    save(plan);
    return stateWithForecast(work, car, today);
  }
  const route = path.match(/^\/works\/(\d+)(\/complete)?$/);
  const index = route ? plan.works.findIndex(work => work.id === Number(route[1])) : -1;
  if (index < 0) failure(404, "Работа не найдена");
  const work = plan.works[index];
  if (method === "GET") return stateWithForecast(work, car, today);
  if (method === "DELETE") {
    plan.works.splice(index, 1);
    save(plan);
    return null;
  }
  const updated = route[2] ? complete(work, car, today) : { ...work, ...activeWork(body, today) };
  plan.works[index] = updated;
  save(plan);
  return stateWithForecast(updated, car, today);
}
