import os
from pathlib import Path
from typing import Annotated

from fastapi import Depends, Request
from psycopg import Connection, connect
from psycopg.rows import dict_row

MIGRATIONS = Path(__file__).with_name("migrations")


def connection_string() -> str:
    value = os.environ.get("DATABASE_URL")
    if not value:
        raise RuntimeError("Укажите DATABASE_URL для PostgreSQL")
    return value


def migrate(dsn: str) -> None:
    with connect(dsn, connect_timeout=10) as db:
        db.execute("SELECT pg_advisory_xact_lock(284031073)")
        db.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations "
            "(version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
        )
        applied = {row[0] for row in db.execute("SELECT version FROM schema_migrations")}
        for path in sorted(MIGRATIONS.glob("*.sql")):
            if path.name not in applied:
                db.execute(path.read_text(encoding="utf-8"), prepare=False)
                db.execute("INSERT INTO schema_migrations (version) VALUES (%s)", (path.name,))


def get_db(request: Request):
    with request.app.state.pool.connection() as db:
        yield db


DB = Annotated[Connection, Depends(get_db, scope="function")]


def open_db(dsn: str) -> Connection:
    return connect(dsn, row_factory=dict_row, connect_timeout=10)
