"""Base de datos (PostgreSQL en el clúster; SQLite en los tests).

Tablas pequeñas: usuarios (Iniciar sesión con Apple), sesiones de la app,
cuenta de Garmin (tokens cifrados), registro de actividades subidas y los
datos de la app sincronizados (actividades, rutas, entrenos y ajustes).
"""

from __future__ import annotations

import datetime as dt

from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    MetaData,
    String,
    Table,
    create_engine,
)
from sqlalchemy.engine import Engine

metadata = MetaData()


def utcnow() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


users = Table(
    "users",
    metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("apple_sub", String(255), nullable=False, unique=True),
    Column("email", String(320)),
    Column("name", String(200)),
    # pending: esperando aprobación; active; disabled
    Column("status", String(16), nullable=False),
    Column("is_admin", Boolean, nullable=False, default=False),
    Column("created_at", DateTime(timezone=True), nullable=False, default=utcnow),
)

sessions = Table(
    "sessions",
    metadata,
    Column("token_hash", String(64), primary_key=True),
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
    Column("created_at", DateTime(timezone=True), nullable=False, default=utcnow),
    Column("last_used_at", DateTime(timezone=True), nullable=False, default=utcnow),
)

garmin_accounts = Table(
    "garmin_accounts",
    metadata,
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("tokens_enc", LargeBinary, nullable=False),
    Column("display_name", String(200)),
    Column("connected_at", DateTime(timezone=True), nullable=False, default=utcnow),
)

uploads = Table(
    "uploads",
    metadata,
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("external_id", String(80), primary_key=True),
    Column("garmin_activity_id", BigInteger),
    Column("uploaded_at", DateTime(timezone=True), nullable=False, default=utcnow),
)


# Datos de la app: un registro por elemento (JSON comprimido con gzip).
# `updated_at` es la hora del cambio en el móvil (ms): gana el más reciente.
# `rev` es un contador del servidor que crece con cada cambio, para bajar solo
# lo nuevo (`GET /v1/sync?since=<rev>`).
sync_items = Table(
    "sync_items",
    metadata,
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("kind", String(16), primary_key=True),
    Column("item_id", String(120), primary_key=True),
    Column("rev", BigInteger, nullable=False),
    Column("updated_at", BigInteger, nullable=False),
    Column("deleted", Boolean, nullable=False, default=False),
    Column("data", LargeBinary),
    Index("sync_items_user_rev", "user_id", "rev"),
)


# --- Conector de Claude (OAuth 2.1 + MCP) ------------------------------------------
oauth_clients = Table(
    "oauth_clients",
    metadata,
    Column("client_id", String(64), primary_key=True),
    Column("name", String(200)),
    Column("redirect_uris", String(4000), nullable=False),  # JSON
    Column("created_at", DateTime(timezone=True), nullable=False, default=utcnow),
)

# Código de 6 cifras que genera la app para autorizar a Claude (5 minutos, un solo uso).
oauth_link_codes = Table(
    "oauth_link_codes",
    metadata,
    Column("code_hash", String(64), primary_key=True),
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
    Column("expires_at", DateTime(timezone=True), nullable=False),
)

# Código de autorización de OAuth (10 minutos, un solo uso, con PKCE).
oauth_codes = Table(
    "oauth_codes",
    metadata,
    Column("code_hash", String(64), primary_key=True),
    Column("client_id", String(64), nullable=False),
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
    Column("redirect_uri", String(1000), nullable=False),
    Column("code_challenge", String(128), nullable=False),
    Column("expires_at", DateTime(timezone=True), nullable=False),
)

# Tokens de acceso (1 h) y de refresco (90 días): solo su hash.
oauth_tokens = Table(
    "oauth_tokens",
    metadata,
    Column("token_hash", String(64), primary_key=True),
    Column("kind", String(8), nullable=False),  # 'access' | 'refresh'
    Column("client_id", String(64), nullable=False),
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
    Column("created_at", DateTime(timezone=True), nullable=False, default=utcnow),
    Column("expires_at", DateTime(timezone=True), nullable=False),
    Column("last_used_at", DateTime(timezone=True)),
)


def make_engine(url: str) -> Engine:
    kwargs = {"pool_pre_ping": True}
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
    engine = create_engine(url, **kwargs)
    metadata.create_all(engine)
    return engine
