from datetime import date

from fastapi import APIRouter, HTTPException

from .auth import CurrentSession, WritingSession
from .db import DB
from .models import CarInput, GuestPlanInput, MileageInput, WorkInput, plus_months, today

router = APIRouter(prefix="/api")
CAR_FIELDS = (
    "c.id, c.vehicle_config_id, c.make, c.model, c.model_year, c.engine, "
    "c.mileage, c.monthly_mileage, c.mileage_updated_at, v.market"
)
CAR_QUERY = f"SELECT {CAR_FIELDS} FROM car c LEFT JOIN vehicle_config v ON v.id = c.vehicle_config_id"
WORK_QUERY = """
    SELECT m.*, COALESCE(d.status, 'awaiting') AS status, d.days_left, d.km_left,
           d.forecast_days, i.source_url, i.applicability
    FROM maintenance m
    JOIN car c ON c.id = m.car_id
    LEFT JOIN maintenance_due d ON d.id = m.id
    LEFT JOIN model_work_interval i
        ON i.work_type_id = m.work_type_id AND i.vehicle_config_id = c.vehicle_config_id
    WHERE c.user_id = %s
"""


def field_error(field: str, message: str) -> HTTPException:
    return HTTPException(422, {"detail": message, "fields": {field: message}})


def date_in_moscow(db: DB) -> date:
    return db.execute("SELECT (now() AT TIME ZONE 'Europe/Moscow')::date AS today").fetchone()["today"]


def get_car(db: DB, user_id: int) -> dict | None:
    return db.execute(f"{CAR_QUERY} WHERE c.user_id = %s", (user_id,)).fetchone()


def require_car(db: DB, user_id: int) -> dict:
    car = get_car(db, user_id)
    if car is None:
        raise HTTPException(409, "Сначала добавьте автомобиль")
    return car


def get_work(db: DB, user_id: int, work_id: int) -> dict:
    row = db.execute(f"{WORK_QUERY} AND m.id = %s", (user_id, work_id)).fetchone()
    if row is None:
        raise HTTPException(404, "Работа не найдена")
    return row


@router.get("/vehicles")
def vehicles(db: DB):
    return db.execute(
        "SELECT id, make, model, model_year, engine, market FROM vehicle_config "
        "ORDER BY make, model, model_year, engine"
    ).fetchall()


@router.get("/car")
def car_info(session: CurrentSession, db: DB):
    return get_car(db, session.user_id)


def insert_car(body: CarInput, db: DB, user_id: int) -> dict:
    if body.vehicle_config_id:
        config = db.execute(
            "SELECT make, model, model_year, engine FROM vehicle_config WHERE id = %s",
            (body.vehicle_config_id,),
        ).fetchone()
        if not config:
            raise field_error("vehicle_config_id", "Выберите комплектацию из списка или ручной ввод")
    else:
        for field, label in (("make", "марку"), ("model", "модель"), ("model_year", "год")):
            if getattr(body, field) is None:
                raise field_error(field, f"Укажите {label} автомобиля")
        config = body.model_dump(include={"make", "model", "model_year", "engine"})
    inserted = db.execute(
        """
        INSERT INTO car
          (user_id, vehicle_config_id, make, model, model_year, engine, mileage, monthly_mileage)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (user_id) DO NOTHING RETURNING id
        """,
        (
            user_id, body.vehicle_config_id, config["make"], config["model"],
            config["model_year"], config["engine"], body.mileage, body.monthly_mileage,
        ),
    ).fetchone()
    if inserted is None:
        raise HTTPException(409, "Автомобиль уже добавлен")
    return require_car(db, user_id)


@router.post("/car", status_code=201)
def add_car(body: CarInput, session: WritingSession, db: DB):
    return insert_car(body, db, session.user_id)


@router.patch("/car/mileage")
def change_mileage(body: MileageInput, session: WritingSession, db: DB):
    db.execute(
        "UPDATE car SET mileage = %s, mileage_updated_at = now() WHERE user_id = %s",
        (body.mileage, session.user_id),
    )
    return require_car(db, session.user_id)


def catalog_for(db: DB, config_id: str | None):
    return db.execute(
        """
        SELECT w.id, w.title, i.interval_months, i.interval_km, i.source_url, i.applicability
        FROM model_work_interval i JOIN work_type w ON w.id = i.work_type_id
        WHERE i.vehicle_config_id = %s ORDER BY w.title, w.id
        """,
        (config_id,),
    ).fetchall()


@router.get("/catalog")
def suggested_works(session: CurrentSession, db: DB):
    return catalog_for(db, require_car(db, session.user_id)["vehicle_config_id"])


@router.get("/catalog/{config_id}")
def public_catalog(config_id: str, db: DB):
    return catalog_for(db, config_id)


@router.get("/works")
def works(session: CurrentSession, db: DB):
    return db.execute(
        WORK_QUERY + """
        ORDER BY m.awaiting_deadline, (d.status = 'overdue') DESC NULLS LAST,
                 d.forecast_days ASC NULLS LAST, m.id
        """,
        (session.user_id,),
    ).fetchall()


@router.get("/works/{work_id}")
def work_info(work_id: int, session: CurrentSession, db: DB):
    return get_work(db, session.user_id, work_id)


def work_values(body: WorkInput, awaiting: bool = False) -> tuple:
    planned_date = body.planned_date if body.track_date else None
    planned_mileage = body.planned_mileage if body.track_mileage else None
    if not (body.track_date or body.track_mileage):
        raise field_error("criteria", "Включите дату или пробег")
    if awaiting:
        if planned_date is not None or planned_mileage is not None or body.last_date is None:
            raise field_error("criteria", "Проверьте работу, ожидающую нового срока")
    elif planned_date is None and planned_mileage is None:
        raise field_error("criteria", "Укажите хотя бы один плановый срок")
    if body.last_date and body.last_date > today():
        raise field_error("last_date", "Дата последнего ТО не может быть позже сегодняшней")
    return (
        body.title, body.track_date, body.track_mileage, body.interval_months, body.interval_km,
        planned_date, planned_mileage, body.last_date, body.last_mileage,
    )


def insert_work(body: WorkInput, db: DB, car: dict, awaiting: bool = False) -> int:
    if body.work_type_id:
        entry = db.execute(
            "SELECT 1 FROM model_work_interval WHERE vehicle_config_id = %s AND work_type_id = %s",
            (car["vehicle_config_id"], body.work_type_id),
        ).fetchone()
        if entry is None:
            raise field_error("work_type_id", "Работа недоступна для этой комплектации")
    row = db.execute(
        """
        INSERT INTO maintenance (car_id, work_type_id, title, track_date, track_mileage,
            interval_months, interval_km, planned_date, planned_mileage, last_date, last_mileage,
            awaiting_deadline)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        RETURNING id
        """,
        (car["id"], body.work_type_id, *work_values(body, awaiting), awaiting),
    ).fetchone()
    return row["id"]


@router.post("/works", status_code=201)
def add_work(body: WorkInput, session: WritingSession, db: DB):
    car = require_car(db, session.user_id)
    return get_work(db, session.user_id, insert_work(body, db, car))


@router.post("/guest-plan", status_code=201)
def import_guest_plan(body: GuestPlanInput, session: WritingSession, db: DB):
    db.execute("SELECT id FROM users WHERE id = %s FOR UPDATE", (session.user_id,))
    existing = get_car(db, session.user_id)
    existing_id = existing["id"] if existing else None
    if body.replace_car_id != existing_id:
        raise HTTPException(409, "План в аккаунте изменился. Проверьте его перед переносом")
    if existing is not None:
        db.execute("DELETE FROM car WHERE id = %s AND user_id = %s", (existing_id, session.user_id))
    car = insert_car(body.car, db, session.user_id)
    for work in body.works:
        insert_work(work, db, car, awaiting=work.awaiting_deadline)
    return car


@router.put("/works/{work_id}")
def edit_work(work_id: int, body: WorkInput, session: WritingSession, db: DB):
    get_work(db, session.user_id, work_id)
    row = db.execute(
        """
        UPDATE maintenance m
        SET title = %s, track_date = %s, track_mileage = %s, interval_months = %s,
            interval_km = %s, planned_date = %s, planned_mileage = %s, last_date = %s,
            last_mileage = %s, awaiting_deadline = false
        FROM car c WHERE m.car_id = c.id AND c.user_id = %s AND m.id = %s
        RETURNING m.id
        """,
        (*work_values(body), session.user_id, work_id),
    ).fetchone()
    if row is None:
        raise HTTPException(404, "Работа не найдена")
    return get_work(db, session.user_id, work_id)


@router.delete("/works/{work_id}", status_code=204)
def remove_work(work_id: int, session: WritingSession, db: DB):
    row = db.execute(
        "DELETE FROM maintenance m USING car c "
        "WHERE m.car_id = c.id AND c.user_id = %s AND m.id = %s RETURNING m.id",
        (session.user_id, work_id),
    ).fetchone()
    if row is None:
        raise HTTPException(404, "Работа не найдена")


@router.post("/works/{work_id}/complete")
def complete_work(work_id: int, session: WritingSession, db: DB):
    row = db.execute(
        """
        SELECT m.track_date, m.track_mileage, m.interval_months, m.interval_km,
               m.awaiting_deadline, c.mileage
        FROM maintenance m JOIN car c ON c.id = m.car_id
        WHERE c.user_id = %s AND m.id = %s FOR UPDATE OF m, c
        """,
        (session.user_id, work_id),
    ).fetchone()
    if row is None:
        raise HTTPException(404, "Работа не найдена")
    if row["awaiting_deadline"]:
        return get_work(db, session.user_id, work_id)
    completed_date = date_in_moscow(db)
    planned_date = None
    planned_mileage = None
    if row["track_date"] and row["interval_months"]:
        planned_date = plus_months(completed_date, row["interval_months"])
    if row["track_mileage"] and row["interval_km"]:
        planned_mileage = row["mileage"] + row["interval_km"]
    db.execute(
        """
        UPDATE maintenance
        SET last_date = %s, last_mileage = %s, planned_date = %s, planned_mileage = %s,
            awaiting_deadline = %s
        WHERE id = %s
        """,
        (
            completed_date, row["mileage"], planned_date, planned_mileage,
            planned_date is None and planned_mileage is None, work_id,
        ),
    )
    return get_work(db, session.user_id, work_id)
