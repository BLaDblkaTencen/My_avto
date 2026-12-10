import os
import secrets
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from . import auth, maintenance
from .db import DB, connection_string, migrate

DIST = Path(__file__).resolve().parents[1] / "frontend" / "dist"


@asynccontextmanager
async def lifespan(app: FastAPI):
    dsn = connection_string()
    await run_in_threadpool(migrate, dsn)
    app.state.secure_cookie = os.getenv("COOKIE_SECURE", "0") == "1"
    app.state.dummy_hash = await run_in_threadpool(auth.passwords.hash, secrets.token_urlsafe(32))
    pool = ConnectionPool(
        dsn, min_size=1, max_size=6, timeout=8,
        kwargs={"row_factory": dict_row, "connect_timeout": 10}, open=False,
    )
    try:
        await run_in_threadpool(pool.open, wait=True, timeout=12)
        app.state.pool = pool
        yield
    finally:
        await run_in_threadpool(pool.close)


app = FastAPI(title="АвтоТО", lifespan=lifespan, docs_url=None, redoc_url=None)
app.include_router(auth.router)
app.include_router(maintenance.router)


@app.middleware("http")
async def response_headers(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api"):
        response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    return response


@app.exception_handler(RequestValidationError)
async def invalid_fields(_request: Request, exc: RequestValidationError):
    labels = {
        "email": "Введите корректный email",
        "password": "Проверьте длину пароля",
        "mileage": "Укажите пробег целым неотрицательным числом",
        "monthly_mileage": "Укажите положительный месячный пробег",
        "model_year": "Проверьте год выпуска",
        "interval_months": "Введите целое число месяцев от 1 до 1200",
        "interval_km": "Проверьте интервал в километрах",
        "planned_date": "Проверьте плановую дату",
        "last_date": "Проверьте дату последнего ТО",
    }
    fields = {}
    for error in exc.errors():
        field = str(error["loc"][-1])
        fields[field] = labels.get(field, "Проверьте значение")
    return JSONResponse({"detail": "Проверьте поля формы", "fields": fields}, status_code=422)


@app.get("/api/health")
def health(db: DB):
    db.execute("SELECT 1")
    return {"status": "ok"}


@app.api_route(
    "/api/{path:path}", methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    include_in_schema=False,
)
def missing_api(path: str):
    raise HTTPException(404, "Маршрут API не найден")


if (DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")


@app.get("/{path:path}", include_in_schema=False)
def frontend(path: str):
    if path == "api" or path.startswith("api/") or path.startswith("assets/"):
        raise HTTPException(404, "Страница не найдена")
    index = DIST / "index.html"
    if not index.is_file():
        raise HTTPException(503, "Соберите React командой npm run build в папке frontend")
    return FileResponse(index, headers={"Cache-Control": "no-cache"})
