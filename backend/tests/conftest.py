from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from garminconnect import GarminConnectAuthenticationError

from mapride_backend.app import create_app
from mapride_backend.config import Settings

TOKEN_A = "a" * 32
TOKEN_B = "b" * 32


class FakeTokens:
    def __init__(self, owner: "FakeGarmin") -> None:
        self.owner = owner

    def dump(self, path: str) -> None:
        Path(path, "garmin_tokens.json").write_text(json.dumps({"email": self.owner.email}))


class FakeGarmin:
    """Imita la parte de `garminconnect.Garmin` que usa el backend."""

    mfa_emails: set[str] = set()
    instances: list["FakeGarmin"] = []
    uploads: list[str] = []
    upload_error: Exception | None = None
    scheduled: dict[str, Any] = {}
    workouts: dict[int, dict[str, Any]] = {}

    def __init__(self, email: str | None = None, password: str | None = None, return_on_mfa: bool = False) -> None:
        self.email, self.password = email, password
        self.display_name = None
        self.full_name = None
        self.client = FakeTokens(self)
        FakeGarmin.instances.append(self)

    def login(self, tokenstore: str | None = None) -> tuple[str | None, Any]:
        if tokenstore:
            f = Path(tokenstore, "garmin_tokens.json")
            if not f.exists():
                raise GarminConnectAuthenticationError("sin tokens")
            self.email = json.loads(f.read_text())["email"]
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

    def logout(self, tokenstore: str | None = None) -> None:
        if tokenstore:
            Path(tokenstore, "garmin_tokens.json").unlink(missing_ok=True)

    def upload_activity(self, activity_path: str) -> Any:
        if FakeGarmin.upload_error:
            raise FakeGarmin.upload_error
        FakeGarmin.uploads.append(Path(activity_path).read_bytes()[8:12].decode())
        return {"detailedImportResult": {"successes": [{"internalId": 777}]}}

    def get_courses(self) -> list[dict[str, Any]]:
        return [{"courseId": 5, "courseName": "Coll de Rates", "distanceInMeters": 6300.0, "elevationGainInMeters": 360.0}]

    def download_course(self, course_id: int | str, fmt: str = "gpx") -> bytes:
        return b"<gpx></gpx>"

    def get_scheduled_workouts(self, year: int, month: int) -> dict[str, Any]:
        return FakeGarmin.scheduled

    def get_workout_by_id(self, workout_id: int | str) -> dict[str, Any]:
        return FakeGarmin.workouts[int(workout_id)]


@pytest.fixture()
def client(tmp_path: Path) -> TestClient:
    FakeGarmin.mfa_emails = {"mfa@x.es"}
    FakeGarmin.instances = []
    FakeGarmin.uploads = []
    FakeGarmin.upload_error = None
    FakeGarmin.scheduled = {}
    FakeGarmin.workouts = {}
    settings = Settings(data_dir=tmp_path, users={TOKEN_A: "ana", TOKEN_B: "bea"})
    return TestClient(create_app(settings, factory=FakeGarmin))


def auth(token: str = TOKEN_A) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


FIT = b"\x0e\x10\x00\x00\x00\x00\x00\x00.FIT" + b"\x00" * 20
