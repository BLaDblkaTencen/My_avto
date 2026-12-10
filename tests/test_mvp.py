import json
import os
import unittest
from datetime import date, timedelta
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.parse import urlparse
from urllib.request import HTTPCookieProcessor, Request, build_opener
from uuid import uuid4

from app.models import plus_months, today


class Client:
    def __init__(self, base: str):
        self.base = base
        self.opener = build_opener(HTTPCookieProcessor(CookieJar()))
        self.csrf = ""

    def send(self, path, method="GET", body=None, use_csrf=True):
        headers = {"Accept": "application/json", "X-Avtoto-Request": "1"}
        if use_csrf and self.csrf:
            headers["X-CSRF-Token"] = self.csrf
        data = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode()
        request = Request(self.base + "/api" + path, data=data, headers=headers, method=method)
        try:
            response = self.opener.open(request, timeout=8)
        except HTTPError as error:
            response = error
        with response:
            raw = response.read()
            return response.status, json.loads(raw) if raw else None


class CalendarTests(unittest.TestCase):
    def test_end_of_month_and_leap_year(self):
        self.assertEqual(plus_months(date(2024, 1, 31), 1), date(2024, 2, 29))
        self.assertEqual(plus_months(date(2025, 1, 31), 1), date(2025, 2, 28))
        self.assertEqual(plus_months(date(2025, 12, 31), 2), date(2026, 2, 28))


@unittest.skipUnless(os.environ.get("AVTOTO_TEST_URL"), "Укажите адрес отдельного локального тестового экземпляра")
class MvpTests(unittest.TestCase):
    def setUp(self):
        self.base = os.environ["AVTOTO_TEST_URL"].rstrip("/")
        if urlparse(self.base).hostname not in ("localhost", "127.0.0.1", "::1"):
            self.fail("Проверка создаёт тестовые аккаунты. Используйте отдельный локальный экземпляр")
        self.owner = Client(self.base)
        self.other = Client(self.base)
        self.email = f"qa-{uuid4().hex}@example.com"
        self.password = "Test account password 1"
        for client, address in ((self.owner, self.email), (self.other, f"qa-{uuid4().hex}@example.com")):
            status, session = client.send("/register", "POST", {"email": address, "password": self.password})
            self.assertEqual(status, 201)
            client.csrf = session["csrf"]

    def test_accounts_vehicles_and_forecast(self):
        self.assertEqual(self.owner.send("/session")[1]["email"], self.email)
        self.assertEqual(self.owner.send("/car"), (200, None))
        duplicate = {"email": self.email.upper(), "password": self.password}
        self.assertEqual(self.other.send("/register", "POST", duplicate)[0], 409)

        preset = {"vehicle_config_id": "mazda3-2024-us-25", "mileage": 50100, "monthly_mileage": 300}
        self.assertEqual(self.owner.send("/car", "POST", preset)[0], 201)
        self.assertEqual(self.owner.send("/car", "POST", preset)[0], 409)
        manual = {"make": "Тест", "model": "Без справочника", "model_year": 2018, "mileage": 1, "monthly_mileage": 1000}
        self.assertEqual(self.other.send("/car", "POST", manual)[0], 201)
        self.assertEqual(self.other.send("/catalog"), (200, []))
        self.assertGreaterEqual(len(self.owner.send("/vehicles")[1]), 3)
        self.assertTrue(all(entry["source_url"].startswith("https://www.mazdausa.com/") for entry in self.owner.send("/catalog")[1]))

        entry = {"title": "Срок по пробегу", "track_date": False, "track_mileage": True, "planned_mileage": 50000}
        status, work = self.owner.send("/works", "POST", entry)
        self.assertEqual((status, work["status"]), (201, "overdue"))
        path = f"/works/{work['id']}"
        for method, extension, body in (("GET", "", None), ("PUT", "", entry), ("DELETE", "", None), ("POST", "/complete", None)):
            self.assertEqual(self.other.send(path + extension, method, body)[0], 404)
        self.assertEqual(self.other.send("/works"), (200, []))
        self.assertEqual(self.owner.send(path + "/complete", "POST", use_csrf=False)[0], 403)

        self.assertEqual(self.owner.send("/car/mileage", "PATCH", {"mileage": 49900})[0], 200)
        work = self.owner.send(path)[1]
        self.assertEqual((work["status"], work["planned_mileage"], work["km_left"]), ("soon", 50000, 100))
        waiting = self.owner.send(path + "/complete", "POST")[1]
        self.assertEqual((waiting["status"], waiting["last_mileage"], waiting["planned_mileage"]), ("awaiting", 49900, None))

        entry.update(last_date=waiting["last_date"], last_mileage=waiting["last_mileage"], planned_mileage=65000)
        self.assertEqual(self.owner.send(path, "PUT", entry)[1]["status"], "planned")
        self.assertEqual(self.owner.send("/logout", "POST")[0], 204)
        self.assertEqual(self.owner.send("/works")[0], 401)
        credentials = {"email": self.email, "password": self.password}
        status, session = self.owner.send("/login", "POST", credentials)
        self.assertEqual(status, 200)
        self.owner.csrf = session["csrf"]
        self.assertEqual(self.owner.send(path, "DELETE")[0], 204)
        self.assertEqual(self.owner.send(path)[0], 404)

    def test_deadline_boundaries_and_date_only_next_cycle(self):
        manual = {"make": "Тест", "model": "Ручной режим", "model_year": 2019, "mileage": 50000, "monthly_mileage": 300}
        self.assertEqual(self.owner.send("/car", "POST", manual)[0], 201)
        for days, km_left, expected in (
            (-1, None, "overdue"), (0, None, "soon"), (0, 0, "overdue"),
            (30, None, "soon"), (31, None, "planned"), (None, 1000, "soon"),
            (None, 1001, "planned"), (None, -1, "overdue"),
        ):
            with self.subTest(days=days, km_left=km_left):
                entry = {"title": f"Граница {days}, {km_left}", "track_date": days is not None,
                         "track_mileage": km_left is not None,
                         "planned_date": (today() + timedelta(days=days)).isoformat() if days is not None else None,
                         "planned_mileage": 50000 + km_left if km_left is not None else None}
                status, result = self.owner.send("/works", "POST", entry)
                self.assertEqual((status, result["status"]), (201, expected))
        status, date_only = self.owner.send("/works", "POST", {
            "title": "Только дата", "track_date": True, "track_mileage": False, "interval_months": 1,
            "interval_km": 8000, "planned_date": today().isoformat(),
        })
        self.assertEqual(status, 201)
        status, next_cycle = self.owner.send(f"/works/{date_only['id']}/complete", "POST")
        self.assertEqual(status, 200)
        self.assertEqual(next_cycle["planned_date"], plus_months(today(), 1).isoformat())
        self.assertIsNone(next_cycle["planned_mileage"])
        self.assertFalse(next_cycle["track_mileage"])

    def test_guest_import_requires_explicit_replacement_and_rolls_back(self):
        car = {"make": "Гостевой", "model": "Автомобиль", "model_year": 2019, "mileage": 1000, "monthly_mileage": 500}
        waiting = {"title": "Без следующего срока", "track_date": True, "track_mileage": False,
                   "last_date": today().isoformat(), "last_mileage": 1000, "awaiting_deadline": True}
        payload = {"car": car, "works": [waiting]}
        self.assertEqual(Client(self.base).send("/guest-plan", "POST", payload)[0], 401)
        code, imported = self.owner.send("/guest-plan", "POST", payload)
        self.assertEqual(code, 201)
        self.assertEqual(self.owner.send("/works")[1][0]["status"], "awaiting")
        self.assertEqual(self.other.send("/works"), (200, []))
        self.assertEqual(self.owner.send("/guest-plan", "POST", payload)[0], 409)

        payload["replace_car_id"] = imported["id"]
        payload["works"] = [{**waiting, "last_date": None}]
        self.assertEqual(self.owner.send("/guest-plan", "POST", payload)[0], 422)
        self.assertEqual(self.owner.send("/car")[1]["id"], imported["id"])
        self.assertEqual(self.owner.send("/works")[1][0]["title"], waiting["title"])
        payload["works"] = []
        status, replaced = self.owner.send("/guest-plan", "POST", payload)
        self.assertEqual(status, 201)
        self.assertNotEqual(replaced["id"], imported["id"])
        self.assertEqual(self.owner.send("/works"), (200, []))
