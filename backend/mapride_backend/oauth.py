"""Servidor de autorización OAuth 2.1 para el conector de Claude (MCP).

claude.ai (y la app de Claude) se conectan así:

1. Leen la metadata (`/.well-known/oauth-protected-resource` y
   `/.well-known/oauth-authorization-server`) y se registran como cliente público
   (`POST /oauth/register`, RFC 7591).
2. Abren `/oauth/authorize` en el navegador. No hay contraseñas: el ciclista escribe
   el código de 6 cifras que le da la app (Perfil → Conectar con Claude), válido 5
   minutos y de un solo uso.
3. Cambian el código de autorización por tokens en `/oauth/token` (PKCE S256). El de
   acceso dura 1 hora y el de refresco 90 días (rota en cada uso).

En la base de datos solo se guardan hashes. Las conexiones se ven y se revocan desde
la app.
"""

from __future__ import annotations

import base64
import datetime as dt
import hashlib
import json
import secrets
import threading
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.engine import Engine

from .crypto import token_hash
from .db import oauth_clients, oauth_codes, oauth_link_codes, oauth_tokens, utcnow

LINK_CODE_TTL = dt.timedelta(minutes=5)
AUTH_CODE_TTL = dt.timedelta(minutes=10)
ACCESS_TTL = dt.timedelta(hours=1)
REFRESH_TTL = dt.timedelta(days=90)
ACCESS_PREFIX = "mrt_"
REFRESH_PREFIX = "mrr_"
MAX_REDIRECT_URIS = 10


class OAuthError(Exception):
    """Error de OAuth con su código estándar (`invalid_grant`, `invalid_request`…)."""

    def __init__(self, error: str, description: str, status: int = 400) -> None:
        super().__init__(description)
        self.error = error
        self.description = description
        self.status = status

    def body(self) -> dict[str, str]:
        return {"error": self.error, "error_description": self.description}


@dataclass(frozen=True)
class Client:
    client_id: str
    name: str | None
    redirect_uris: list[str]


@dataclass(frozen=True)
class TokenOwner:
    user_id: int
    client_id: str


def aware(d: dt.datetime) -> dt.datetime:
    """SQLite devuelve las fechas sin zona: son UTC."""
    return d if d.tzinfo else d.replace(tzinfo=dt.UTC)


def valid_redirect_uri(uri: str) -> bool:
    """https, o http solo en localhost (clientes de escritorio)."""
    try:
        u = urlsplit(uri)
    except ValueError:
        return False
    if u.fragment or not u.hostname:
        return False
    if u.scheme == "https":
        return True
    return u.scheme == "http" and u.hostname in ("localhost", "127.0.0.1", "::1")


def pkce_s256(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


class RateLimiter:
    """Límite simple por clave (IP) en memoria: `limit` peticiones por `window` segundos."""

    def __init__(self, limit: int, window: float) -> None:
        self.limit, self.window = limit, window
        self._hits: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            hits = [t for t in self._hits.get(key, []) if now - t < self.window]
            if len(hits) >= self.limit:
                self._hits[key] = hits
                return False
            hits.append(now)
            self._hits[key] = hits
            if len(self._hits) > 10_000:  # que no crezca sin límite
                self._hits = {k: v for k, v in self._hits.items() if v and now - v[-1] < self.window}
            return True


class OAuth:
    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    # --- clientes (registro dinámico) ---------------------------------------------
    def register_client(self, meta: dict[str, Any]) -> dict[str, Any]:
        uris = meta.get("redirect_uris")
        if not isinstance(uris, list) or not uris or len(uris) > MAX_REDIRECT_URIS:
            raise OAuthError("invalid_redirect_uri", "Hace falta al menos una redirect_uri")
        if not all(isinstance(u, str) and len(u) <= 1000 and valid_redirect_uri(u) for u in uris):
            raise OAuthError("invalid_redirect_uri", "Las redirect_uri tienen que ser https (o http en localhost)")
        method = meta.get("token_endpoint_auth_method", "none")
        if method != "none":
            raise OAuthError("invalid_client_metadata", "Solo se admiten clientes públicos (token_endpoint_auth_method=none)")
        name = meta.get("client_name")
        name = name.strip()[:200] if isinstance(name, str) and name.strip() else None
        client_id = "mrc_" + secrets.token_urlsafe(24)
        now = utcnow()
        with self.engine.begin() as c:
            c.execute(insert(oauth_clients).values(client_id=client_id, name=name, redirect_uris=json.dumps(uris), created_at=now))
        return {
            "client_id": client_id,
            "client_id_issued_at": int(now.timestamp()),
            "client_name": name,
            "redirect_uris": uris,
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "none",
        }

    def client(self, client_id: str) -> Client | None:
        with self.engine.connect() as c:
            row = c.execute(select(oauth_clients).where(oauth_clients.c.client_id == client_id)).first()
        if row is None:
            return None
        return Client(row.client_id, row.name, json.loads(row.redirect_uris))

    # --- código de la app -----------------------------------------------------------
    def new_link_code(self, user_id: int) -> tuple[str, dt.datetime]:
        """Código de 6 cifras para autorizar a Claude. Sustituye al anterior del usuario."""
        now = utcnow()
        expires = now + LINK_CODE_TTL
        with self.engine.begin() as c:
            c.execute(delete(oauth_link_codes).where((oauth_link_codes.c.user_id == user_id) | (oauth_link_codes.c.expires_at < now)))
            while True:
                code = f"{secrets.randbelow(1_000_000):06d}"
                h = token_hash("link:" + code)
                if c.execute(select(oauth_link_codes.c.code_hash).where(oauth_link_codes.c.code_hash == h)).first() is None:
                    break
            c.execute(insert(oauth_link_codes).values(code_hash=h, user_id=user_id, expires_at=expires))
        return code, expires

    def use_link_code(self, code: str) -> int | None:
        """Consume el código (un solo uso). Devuelve el usuario o None si no vale."""
        code = "".join(ch for ch in code if ch.isdigit())
        if len(code) != 6:
            return None
        h = token_hash("link:" + code)
        with self.engine.begin() as c:
            row = c.execute(select(oauth_link_codes).where(oauth_link_codes.c.code_hash == h)).first()
            if row is None:
                return None
            c.execute(delete(oauth_link_codes).where(oauth_link_codes.c.code_hash == h))
        return row.user_id if aware(row.expires_at) > utcnow() else None

    # --- autorización y tokens ---------------------------------------------------------
    def new_auth_code(self, client_id: str, user_id: int, redirect_uri: str, code_challenge: str) -> str:
        code = secrets.token_urlsafe(32)
        with self.engine.begin() as c:
            c.execute(delete(oauth_codes).where(oauth_codes.c.expires_at < utcnow()))
            c.execute(
                insert(oauth_codes).values(
                    code_hash=token_hash(code),
                    client_id=client_id,
                    user_id=user_id,
                    redirect_uri=redirect_uri,
                    code_challenge=code_challenge,
                    expires_at=utcnow() + AUTH_CODE_TTL,
                )
            )
        return code

    def exchange_code(self, client_id: str, code: str, redirect_uri: str, verifier: str) -> dict[str, Any]:
        h = token_hash(code)
        with self.engine.begin() as c:
            row = c.execute(select(oauth_codes).where(oauth_codes.c.code_hash == h)).first()
            # Un solo uso: se borra aunque luego falle la comprobación.
            c.execute(delete(oauth_codes).where(oauth_codes.c.code_hash == h))
        if row is None or aware(row.expires_at) < utcnow():
            raise OAuthError("invalid_grant", "El código no es válido o ha caducado")
        if row.client_id != client_id or row.redirect_uri != redirect_uri:
            raise OAuthError("invalid_grant", "El código no corresponde a este cliente")
        if not verifier or not 43 <= len(verifier) <= 128 or pkce_s256(verifier) != row.code_challenge:
            raise OAuthError("invalid_grant", "code_verifier no válido")
        return self._issue(row.user_id, client_id)

    def refresh(self, client_id: str, refresh_token: str) -> dict[str, Any]:
        h = token_hash(refresh_token)
        with self.engine.begin() as c:
            row = c.execute(select(oauth_tokens).where(oauth_tokens.c.token_hash == h, oauth_tokens.c.kind == "refresh")).first()
            if row is not None:
                c.execute(delete(oauth_tokens).where(oauth_tokens.c.token_hash == h))  # rota en cada uso
        if row is None or aware(row.expires_at) < utcnow() or row.client_id != client_id:
            raise OAuthError("invalid_grant", "El token de refresco no es válido o ha caducado")
        return self._issue(row.user_id, client_id)

    def _issue(self, user_id: int, client_id: str) -> dict[str, Any]:
        access = ACCESS_PREFIX + secrets.token_urlsafe(32)
        refresh = REFRESH_PREFIX + secrets.token_urlsafe(32)
        now = utcnow()
        with self.engine.begin() as c:
            c.execute(delete(oauth_tokens).where(oauth_tokens.c.user_id == user_id, oauth_tokens.c.expires_at < now))
            c.execute(
                insert(oauth_tokens),
                [
                    {"token_hash": token_hash(access), "kind": "access", "client_id": client_id, "user_id": user_id, "created_at": now, "expires_at": now + ACCESS_TTL},
                    {"token_hash": token_hash(refresh), "kind": "refresh", "client_id": client_id, "user_id": user_id, "created_at": now, "expires_at": now + REFRESH_TTL},
                ],
            )
        return {
            "access_token": access,
            "token_type": "Bearer",
            "expires_in": int(ACCESS_TTL.total_seconds()),
            "refresh_token": refresh,
            "scope": "mapride:read",
        }

    def verify_access(self, token: str) -> TokenOwner | None:
        if not token.startswith(ACCESS_PREFIX):
            return None
        h = token_hash(token)
        now = utcnow()
        with self.engine.begin() as c:
            row = c.execute(select(oauth_tokens).where(oauth_tokens.c.token_hash == h, oauth_tokens.c.kind == "access")).first()
            if row is None or aware(row.expires_at) < now:
                return None
            c.execute(update(oauth_tokens).where(oauth_tokens.c.token_hash == h).values(last_used_at=now))
        return TokenOwner(row.user_id, row.client_id)

    # --- conexiones (para la app) ----------------------------------------------------------
    def connections(self, user_id: int) -> list[dict[str, Any]]:
        now = utcnow()
        with self.engine.connect() as c:
            rows = c.execute(
                select(
                    oauth_tokens.c.client_id,
                    oauth_clients.c.name,
                    func.min(oauth_tokens.c.created_at).label("since"),
                    func.max(oauth_tokens.c.last_used_at).label("last_used"),
                )
                .join(oauth_clients, oauth_clients.c.client_id == oauth_tokens.c.client_id)
                .where(oauth_tokens.c.user_id == user_id, oauth_tokens.c.kind == "refresh", oauth_tokens.c.expires_at > now)
                .group_by(oauth_tokens.c.client_id, oauth_clients.c.name)
            ).all()
            used = dict(
                c.execute(
                    select(oauth_tokens.c.client_id, func.max(oauth_tokens.c.last_used_at))
                    .where(oauth_tokens.c.user_id == user_id)
                    .group_by(oauth_tokens.c.client_id)
                ).all()
            )
        out = []
        for r in rows:
            last = used.get(r.client_id)
            out.append(
                {
                    "clientId": r.client_id,
                    "name": r.name or "Cliente sin nombre",
                    "connectedAt": aware(r.since).isoformat(),
                    "lastUsedAt": aware(last).isoformat() if last else None,
                }
            )
        return sorted(out, key=lambda x: x["connectedAt"], reverse=True)

    def revoke(self, user_id: int, client_id: str) -> bool:
        with self.engine.begin() as c:
            n = c.execute(delete(oauth_tokens).where(oauth_tokens.c.user_id == user_id, oauth_tokens.c.client_id == client_id)).rowcount
            c.execute(delete(oauth_codes).where(oauth_codes.c.user_id == user_id, oauth_codes.c.client_id == client_id))
        return n > 0
