import os
from datetime import timedelta

from email_validator import validate_email

from .auth import passwords
from .db import connection_string, migrate, open_db
from .models import today


def seed() -> None:
    email = validate_email(os.environ["DEMO_EMAIL"], check_deliverability=False).normalized.casefold()
    password = os.environ["DEMO_PASSWORD"]
    if not 10 <= len(password) <= 128:
        raise ValueError("DEMO_PASSWORD должен содержать от 10 до 128 символов")
    dsn = connection_string()
    migrate(dsn)
    with open_db(dsn) as db:
        account = db.execute(
            """
            INSERT INTO users (email, password_hash, is_demo) VALUES (%s, %s, true)
            ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash
                WHERE users.is_demo
            RETURNING id
            """,
            (email, passwords.hash(password)),
        ).fetchone()
        if not account:
            raise RuntimeError("Этот email уже принадлежит обычному аккаунту")
        db.execute("DELETE FROM sessions WHERE user_id = %s", (account["id"],))
        car = db.execute(
            """
            INSERT INTO car
              (user_id, vehicle_config_id, make, model, model_year, engine, mileage, monthly_mileage)
            VALUES (%s, 'mazda3-2024-us-25', 'Mazda', 'Mazda3', 2024, 'SKYACTIV-G 2.5', 48200, 1100)
            ON CONFLICT (user_id) DO UPDATE SET
               vehicle_config_id = EXCLUDED.vehicle_config_id, make = EXCLUDED.make,
               model = EXCLUDED.model, model_year = EXCLUDED.model_year, engine = EXCLUDED.engine,
               mileage = EXCLUDED.mileage, monthly_mileage = EXCLUDED.monthly_mileage,
               mileage_updated_at = now()
            RETURNING id
            """,
            (account["id"],),
        ).fetchone()
        db.execute("DELETE FROM maintenance WHERE car_id = %s", (car["id"],))
        reference = today()
        entries = [
            ("engine-oil", "Замена моторного масла и фильтра", 12, 16000, reference - timedelta(days=6), 52000),
            ("tire-rotation", "Перестановка колёс", None, 16000, None, 48700),
            ("cabin-filter", "Замена салонного фильтра", 24, 48000, reference + timedelta(days=90), 68000),
            ("spark-plugs", "Замена свечей зажигания", None, 120000, None, 120000),
            (None, "Осмотр щёток стеклоочистителя", None, None, reference + timedelta(days=18), None),
        ]
        with db.cursor() as cursor:
            cursor.executemany(
                """
                INSERT INTO maintenance (car_id, work_type_id, title, track_date, track_mileage,
                    interval_months, interval_km, planned_date, planned_mileage)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                [
                    (car["id"], work_type, name, due_date is not None, due_km is not None, months, km, due_date, due_km)
                    for work_type, name, months, km, due_date, due_km in entries
                ],
            )
    print("Демо-аккаунт подготовлен")


if __name__ == "__main__":
    seed()
