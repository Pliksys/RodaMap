from __future__ import annotations

import json
import os
from typing import Any

import pytest
from fastapi.testclient import TestClient
from garminconnect import GarminConnectAuthenticationError
from sqlalchemy import create_engine, text

from mapride_backend.app import create_app
from mapride_backend.apple import AppleIdentity, InvalidAppleToken
from mapride_backend.config import Settings, normalize_db_url

SECRET = "s" * 40


class FakeTokens:
    def __init__(self, owner: "FakeGarmin") -> None:
        self.owner = owner

    def dumps(self) -> str:
        return json.dumps({"email": self.owner.email, "gen": self.owner.gen})


class FakeGarmin:
    """Imita la parte de `garminconnect.Garmin` que usa el backend."""

    mfa_emails: set[str] = set()
    uploads: list[str] = []
    upload_error: Exception | None = None
    scheduled: dict[str, Any] = {}
    workouts: dict[int, dict[str, Any]] = {}
    logins_with_tokens: list[str] = []

    def __init__(self, email: str | None = None, password: str | None = None, return_on_mfa: bool = False) -> None:
        self.email, self.password = email, password
        self.gen = 0
        self.display_name = None
        self.full_name = None
        self.client = FakeTokens(self)

    def login(self, tokenstore: str | None = None) -> tuple[str | None, Any]:
        if tokenstore:
            FakeGarmin.logins_with_tokens.append(tokenstore)
            data = json.loads(tokenstore)
            self.email, self.gen = data["email"], data["gen"]
        elif self.password != "buena":
            raise GarminConnectAuthenticationError("credenciales")
        elif self.email in FakeGarmin.mfa_emails:
            return "needs_mfa", {"cookies": "x"}
        self.full_name = f"Ciclista {self.email}"
        return None, None

    def resume_login(self, client_state: dict[str, Any], mfa_code: str) -> tuple[Any, Any]:
        if mfa_code != "123456":
            raise GarminConnectAuthenticationError("código")
        self.full_name = f"Ciclista {self.email}"
        return None, None

    def upload_activity(self, activity_path: str) -> Any:
        if FakeGarmin.upload_error:
            raise FakeGarmin.upload_error
        with open(activity_path, "rb") as f:
            FakeGarmin.uploads.append(f.read()[8:12].decode())
        self.gen += 1  # la librería ha renovado los tokens
        return {"detailedImportResult": {"successes": [{"internalId": 777}]}}

    def get_courses(self) -> list[dict[str, Any]]:
        return [{"courseId": 5, "courseName": "Coll de Rates", "distanceInMeters": 6300.0, "elevationGainInMeters": 360.0}]

    def download_course(self, course_id: int | str, fmt: str = "gpx") -> bytes:
        return b"<gpx></gpx>"

    def get_scheduled_workouts(self, year: int, month: int) -> dict[str, Any]:
        return FakeGarmin.scheduled

    def get_workout_by_id(self, workout_id: int | str) -> dict[str, Any]:
        return FakeGarmin.workouts[int(workout_id)]


def fake_apple(identity_token: str) -> AppleIdentity:
    """Token de prueba: "apple:<sub>:<email>"."""
    if not identity_token.startswith("apple:"):
        raise InvalidAppleToken("token")
    _, sub, email = identity_token.split(":", 2)
    return AppleIdentity(sub=sub, email=email.strip() or None)


def apple_token(sub: str, email: str = "") -> str:
    return f"apple:{sub}:{email}".ljust(24, " ")


@pytest.fixture()
def db_url(tmp_path) -> str:
    """SQLite por defecto; PostgreSQL real si MAPRIDE_TEST_DATABASE_URL está definida (CI)."""
    url = os.environ.get("MAPRIDE_TEST_DATABASE_URL")
    if not url:
        return f"sqlite:///{tmp_path / 'test.db'}"
    url = normalize_db_url(url)
    engine = create_engine(url)
    with engine.begin() as c:
        c.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public;"))
    engine.dispose()
    return url


def make_client(db_url: str) -> TestClient:
    settings = Settings(database_url=db_url, encryption_secret=SECRET)
    return TestClient(create_app(settings, factory=FakeGarmin, apple_verifier=fake_apple))


@pytest.fixture()
def client(db_url: str) -> TestClient:
    FakeGarmin.mfa_emails = {"mfa@x.es"}
    FakeGarmin.uploads = []
    FakeGarmin.upload_error = None
    FakeGarmin.scheduled = {}
    FakeGarmin.workouts = {}
    FakeGarmin.logins_with_tokens = []
    return make_client(db_url)


def sign_in(client: TestClient, sub: str = "ana", email: str = "ana@x.es", name: str | None = "Ana") -> tuple[dict[str, str], dict[str, Any]]:
    r = client.post("/v1/auth/apple", json={"identityToken": apple_token(sub, email), "fullName": name})
    assert r.status_code == 200, r.text
    body = r.json()
    return {"Authorization": f"Bearer {body['sessionToken']}"}, body["user"]


FIT = b"\x0e\x10\x00\x00\x00\x00\x00\x00.FIT" + b"\x00" * 20
