"""Sesiones de Garmin Connect por usuario.

- El inicio de sesión se hace UNA vez desde la app (correo y contraseña). Si la
  cuenta tiene verificación en dos pasos, Garmin pide un código y se termina con
  `finish_login`. La contraseña nunca se guarda: solo los tokens de sesión, en
  `<datos>/users/<usuario>/garmin/`.
- Después, cada llamada usa esos tokens (y la librería los renueva sola).
"""

from __future__ import annotations

import secrets
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Protocol

from garminconnect import Garmin, GarminConnectAuthenticationError

from .store import UserStore

PENDING_TTL_S = 600


class GarminClient(Protocol):
    display_name: str | None
    full_name: str | None

    def login(self, tokenstore: str | None = None) -> tuple[str | None, Any]: ...
    def resume_login(self, client_state: dict[str, Any], mfa_code: str) -> tuple[Any, Any]: ...
    def logout(self, tokenstore: str | None = None) -> None: ...
    def upload_activity(self, activity_path: str) -> Any: ...
    def get_courses(self) -> list[dict[str, Any]]: ...
    def download_course(self, course_id: int | str, fmt: str = "gpx") -> bytes: ...
    def get_scheduled_workouts(self, year: int, month: int) -> dict[str, Any]: ...
    def get_workout_by_id(self, workout_id: int | str) -> dict[str, Any]: ...


ClientFactory = Callable[..., GarminClient]


def default_factory(email: str | None = None, password: str | None = None, return_on_mfa: bool = False) -> GarminClient:
    return Garmin(email=email, password=password, return_on_mfa=return_on_mfa)  # type: ignore[return-value]


class NotConnected(Exception):
    """El usuario no ha conectado su cuenta de Garmin (o la sesión caducó)."""


class MfaSessionNotFound(Exception):
    pass


@dataclass
class _Pending:
    user: str
    client: GarminClient
    state: Any
    expires: float


class GarminConnector:
    def __init__(self, data_dir: Path, factory: ClientFactory = default_factory) -> None:
        self.data_dir = data_dir
        self.factory = factory
        self._sessions: dict[str, GarminClient] = {}
        self._pending: dict[str, _Pending] = {}
        self._locks: dict[str, threading.Lock] = {}
        self._global = threading.Lock()

    def _lock(self, user: str) -> threading.Lock:
        with self._global:
            return self._locks.setdefault(user, threading.Lock())

    def _tokenstore(self, user: str) -> str:
        store = UserStore(self.data_dir, user)
        store.ensure()
        return str(store.garmin_dir)

    def has_tokens(self, user: str) -> bool:
        return any(Path(self._tokenstore(user)).glob("*.json"))

    # --- inicio de sesión ---------------------------------------------------
    def start_login(self, user: str, email: str, password: str) -> dict[str, Any]:
        client = self.factory(email=email, password=password, return_on_mfa=True)
        status, state = client.login()
        if status == "needs_mfa":
            self._gc()
            session_id = secrets.token_urlsafe(24)
            self._pending[session_id] = _Pending(user, client, state, time.time() + PENDING_TTL_S)
            return {"status": "mfa_required", "mfaSession": session_id}
        return self._connected(user, client)

    def finish_login(self, user: str, session_id: str, code: str) -> dict[str, Any]:
        self._gc()
        pending = self._pending.get(session_id)
        if not pending or pending.user != user:
            raise MfaSessionNotFound()
        pending.client.resume_login(pending.state, code)
        self._pending.pop(session_id, None)
        return self._connected(user, pending.client)

    def _connected(self, user: str, client: GarminClient) -> dict[str, Any]:
        client.client.dump(self._tokenstore(user))  # type: ignore[attr-defined]
        with self._lock(user):
            self._sessions[user] = client
        return {"status": "connected", "displayName": client.full_name or client.display_name}

    def _gc(self) -> None:
        now = time.time()
        for k in [k for k, p in self._pending.items() if p.expires < now]:
            self._pending.pop(k, None)

    def logout(self, user: str) -> None:
        with self._lock(user):
            self._sessions.pop(user, None)
            client = self.factory()
            client.logout(self._tokenstore(user))

    # --- sesión para las llamadas ------------------------------------------
    def session(self, user: str) -> GarminClient:
        with self._lock(user):
            client = self._sessions.get(user)
            if client is not None:
                return client
            if not self.has_tokens(user):
                raise NotConnected()
            client = self.factory()
            try:
                client.login(self._tokenstore(user))
            except GarminConnectAuthenticationError as e:
                raise NotConnected() from e
            self._sessions[user] = client
            return client

    def forget(self, user: str) -> None:
        """Olvida la sesión en memoria (p. ej. tras un 401 de Garmin)."""
        with self._lock(user):
            self._sessions.pop(user, None)
