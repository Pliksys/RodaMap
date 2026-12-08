"""Usuarios (Iniciar sesión con Apple) y sesiones de la app.

- El primer usuario que entra queda **activo y administrador**.
- Los siguientes quedan **pendientes** hasta que un administrador los apruebe.
- La sesión es un token aleatorio; en la base de datos solo se guarda su hash.
"""

from __future__ import annotations

import datetime as dt
import secrets
from dataclasses import dataclass
from typing import Any

from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.engine import Engine

from .apple import AppleIdentity
from .crypto import token_hash
from .db import sessions, users, utcnow


@dataclass(frozen=True)
class User:
    id: int
    email: str | None
    name: str | None
    status: str
    is_admin: bool

    def public(self) -> dict[str, Any]:
        return {"id": self.id, "email": self.email, "name": self.name, "status": self.status, "isAdmin": self.is_admin}


def _user(row: Any) -> User:
    return User(id=row.id, email=row.email, name=row.name, status=row.status, is_admin=bool(row.is_admin))


class Accounts:
    def __init__(self, engine: Engine, session_days: int) -> None:
        self.engine = engine
        self.session_ttl = dt.timedelta(days=session_days)

    def sign_in(self, ident: AppleIdentity, name: str | None) -> tuple[str, User]:
        """Crea el usuario si no existe y abre una sesión nueva."""
        with self.engine.begin() as c:
            row = c.execute(select(users).where(users.c.apple_sub == ident.sub)).first()
            if row is None:
                first = (c.execute(select(func.count()).select_from(users)).scalar() or 0) == 0
                c.execute(
                    insert(users).values(
                        apple_sub=ident.sub,
                        email=ident.email,
                        name=(name or None),
                        status="active" if first else "pending",
                        is_admin=first,
                        created_at=utcnow(),
                    )
                )
                row = c.execute(select(users).where(users.c.apple_sub == ident.sub)).first()
            else:
                # Apple solo manda nombre y correo la primera vez: no se borran si faltan.
                changes = {}
                if name and not row.name:
                    changes["name"] = name
                if ident.email and ident.email != row.email:
                    changes["email"] = ident.email
                if changes:
                    c.execute(update(users).where(users.c.id == row.id).values(**changes))
                    row = c.execute(select(users).where(users.c.id == row.id)).first()
            token = secrets.token_urlsafe(32)
            now = utcnow()
            c.execute(insert(sessions).values(token_hash=token_hash(token), user_id=row.id, created_at=now, last_used_at=now))
        return token, _user(row)

    def by_token(self, token: str) -> User | None:
        h = token_hash(token)
        now = utcnow()
        with self.engine.begin() as c:
            row = c.execute(
                select(users, sessions.c.last_used_at).join(sessions, sessions.c.user_id == users.c.id).where(sessions.c.token_hash == h)
            ).first()
            if row is None:
                return None
            last = row.last_used_at if row.last_used_at.tzinfo else row.last_used_at.replace(tzinfo=dt.UTC)
            if now - last > self.session_ttl:
                c.execute(delete(sessions).where(sessions.c.token_hash == h))
                return None
            # Actualiza "último uso" como mucho una vez por hora.
            if now - last > dt.timedelta(hours=1):
                c.execute(update(sessions).where(sessions.c.token_hash == h).values(last_used_at=now))
        return _user(row)

    def sign_out(self, token: str) -> None:
        with self.engine.begin() as c:
            c.execute(delete(sessions).where(sessions.c.token_hash == token_hash(token)))

    def get(self, user_id: int) -> User | None:
        with self.engine.connect() as c:
            row = c.execute(select(users).where(users.c.id == user_id)).first()
        return _user(row) if row else None

    # --- administración ---------------------------------------------------------
    def list_users(self) -> list[dict[str, Any]]:
        with self.engine.connect() as c:
            rows = c.execute(select(users).order_by(users.c.created_at)).all()
        return [{**_user(r).public(), "createdAt": r.created_at.isoformat()} for r in rows]

    def set_status(self, user_id: int, status: str) -> bool:
        with self.engine.begin() as c:
            res = c.execute(update(users).where(users.c.id == user_id).values(status=status))
            if status != "active":
                c.execute(delete(sessions).where(sessions.c.user_id == user_id))
        return res.rowcount > 0
