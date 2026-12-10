from calendar import monthrange
from datetime import date, datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from pydantic import BaseModel, EmailStr, Field, StringConstraints

MOSCOW = ZoneInfo("Europe/Moscow")
Mileage = Annotated[int, Field(strict=True, ge=0, le=999_999_999)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Identifier = Annotated[str, StringConstraints(min_length=1, max_length=80)]


class LoginInput(BaseModel):
    email: EmailStr
    password: Annotated[str, Field(min_length=1, max_length=128)]


class RegisterInput(LoginInput):
    password: Annotated[str, Field(min_length=10, max_length=128)]


class MileageInput(BaseModel):
    mileage: Mileage


class CarInput(MileageInput):
    vehicle_config_id: Identifier | None = None
    make: Name | None = None
    model: Name | None = None
    model_year: Annotated[int, Field(strict=True, ge=1886, le=2200)] | None = None
    engine: Name | None = None
    monthly_mileage: Annotated[int, Field(strict=True, gt=0, le=1_000_000)]


class WorkInput(BaseModel):
    work_type_id: Identifier | None = None
    title: Name
    track_date: bool
    track_mileage: bool
    interval_months: Annotated[int, Field(strict=True, gt=0, le=1200)] | None = None
    interval_km: Annotated[int, Field(strict=True, gt=0, le=100_000_000)] | None = None
    planned_date: date | None = None
    planned_mileage: Annotated[int, Field(strict=True, ge=0, le=1_099_999_999)] | None = None
    last_date: date | None = None
    last_mileage: Mileage | None = None


class GuestWorkInput(WorkInput):
    awaiting_deadline: bool = False


class GuestPlanInput(BaseModel):
    car: CarInput
    works: list[GuestWorkInput]
    replace_car_id: Annotated[int, Field(strict=True, gt=0)] | None = None


def today() -> date:
    return datetime.now(MOSCOW).date()


def plus_months(value: date, months: int) -> date:
    year_offset, month_index = divmod(value.month - 1 + months, 12)
    year, month = value.year + year_offset, month_index + 1
    return date(year, month, min(value.day, monthrange(year, month)[1]))
