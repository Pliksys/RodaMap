"""Sesiones de Garmin Connect por usuario.

- La cuenta se conecta UNA vez desde la app (correo y contraseña; si Garmin pide
  un código de verificación se termina con `finish_login`). La contraseña nunca
  se guarda: solo los tokens de sesión, **cifrados** en la base de datos.
- Cada llamada usa esos tokens; si la librería los renueva, se vuelven a guardar.
"""

from __future__ import annotations

import secrets
import threading
import time
from dataclasses import dataclass
from typing import Any, Callable, Protocol

from garminconnect import Garmin, GarminConnectAuthenticationError
from sqlalchemy import delete, insert, select, update
from sqlalchemy.engine import Engine

from .crypto import Cipher
from .db import garmin_accounts, utcnow

PENDING_TTL_S = 600


class TokenClient(Protocol):
    def dumps(self) -> str: ...


class GarminClient(Protocol):
    display_name: str | None
    full_name: str | None
    client: TokenClient

    def login(self, tokenstore: str | None = None) -> tuple[str | None, Any]: ...
    def resume_login(self, client_state: dict[str, Any], mfa_code: str) -> tuple[Any, Any]: ...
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
    user_id: int
    client: GarminClient
    state: Any
    expires: float


@dataclass
class _Live:
    client: GarminClient
    tokens: str


class GarminConnector:
    def __init__(self, engine: Engine, cipher: Cipher, factory: ClientFactory = default_factory) -> None:
        self.engine = engine
        self.cipher = cipher
        self.factory = factory
        self._live: dict[int, _Live] = {}
        self._pending: dict[str, _Pending] = {}
        self._locks: dict[int, threading.Lock] = {}
        self._global = threading.Lock()

    def _lock(self, user_id: int) -> threading.Lock:
        with self._global:
            return self._locks.setdefault(user_id, threading.Lock())

    # --- estado ---------------------------------------------------------------
    def account(self, user_id: int) -> dict[str, Any] | None:
        with self.engine.connect() as c:
            row = c.execute(select(garmin_accounts.c.display_name, garmin_accounts.c.connected_at).where(garmin_accounts.c.user_id == user_id)).first()
        return {"displayName": row.display_name, "connectedAt": row.connected_at} if row else None

    # --- inicio de sesión -------------------------------------------------------
    def start_login(self, user_id: int, email: str, password: str) -> dict[str, Any]:
        client = self.factory(email=email, password=password, return_on_mfa=True)
        status, state = client.login()
        if status == "needs_mfa":
            self._gc()
            session_id = secrets.token_urlsafe(24)
            self._pending[session_id] = _Pending(user_id, client, state, time.time() + PENDING_TTL_S)
            return {"status": "mfa_required", "mfaSession": session_id}
        return self._connected(user_id, client)

    def finish_login(self, user_id: int, session_id: str, code: str) -> dict[str, Any]:
        self._gc()
        pending = self._pending.get(session_id)
        if not pending or pending.user_id != user_id:
            raise MfaSessionNotFound()
        pending.client.resume_login(pending.state, code)
        self._pending.pop(session_id, None)
        return self._connected(user_id, pending.client)

    def _connected(self, user_id: int, client: GarminClient) -> dict[str, Any]:
        tokens = client.client.dumps()
        name = client.full_name or client.display_name
        blob = self.cipher.encrypt(tokens, context=f"garmin:{user_id}")
        with self.engine.begin() as c:
            c.execute(delete(garmin_accounts).where(garmin_accounts.c.user_id == user_id))
            c.execute(insert(garmin_accounts).values(user_id=user_id, tokens_enc=blob, display_name=name, connected_at=utcnow()))
        with self._lock(user_id):
            self._live[user_id] = _Live(client, tokens)
        return {"status": "connected", "displayName": name}

    def _gc(self) -> None:
        now = time.time()
        for k in [k for k, p in self._pending.items() if p.expires < now]:
            self._pending.pop(k, None)

    def logout(self, user_id: int) -> None:
        with self._lock(user_id):
            self._live.pop(user_id, None)
        with self.engine.begin() as c:
            c.execute(delete(garmin_accounts).where(garmin_accounts.c.user_id == user_id))

    # --- sesión para las llamadas ------------------------------------------------
    def session(self, user_id: int) -> GarminClient:
        with self._lock(user_id):
            live = self._live.get(user_id)
            if live is not None:
                return live.client
            with self.engine.connect() as c:
                blob = c.execute(select(garmin_accounts.c.tokens_enc).where(garmin_accounts.c.user_id == user_id)).scalar()
            if blob is None:
                raise NotConnected()
            tokens = self.cipher.decrypt(blob, context=f"garmin:{user_id}")
            client = self.factory()
            try:
                client.login(tokens)  # tokens en JSON (la librería acepta el JSON directamente)
            except GarminConnectAuthenticationError as e:
                raise NotConnected() from e
            self._live[user_id] = _Live(client, tokens)
            return client

    def persist(self, user_id: int) -> None:
        """Si la librería ha renovado los tokens durante una llamada, los guarda."""
        with self._lock(user_id):
            live = self._live.get(user_id)
            if live is None:
                return
            try:
                current = live.client.client.dumps()
            except Exception:  # noqa: BLE001
                return
            if current == live.tokens:
                return
            live.tokens = current
        blob = self.cipher.encrypt(current, context=f"garmin:{user_id}")
        with self.engine.begin() as c:
            c.execute(update(garmin_accounts).where(garmin_accounts.c.user_id == user_id).values(tokens_enc=blob))

    def forget(self, user_id: int) -> None:
        with self._lock(user_id):
            self._live.pop(user_id, None)
