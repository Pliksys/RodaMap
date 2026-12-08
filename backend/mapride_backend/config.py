"""Configuración por variables de entorno (los secretos vienen del clúster, nunca de git)."""

from __future__ import annotations

import os
from dataclasses import dataclass


class ConfigError(ValueError):
    pass


MIN_SECRET_LEN = 32


@dataclass(frozen=True)
class Settings:
    #: URL de PostgreSQL (o sqlite:// en pruebas).
    database_url: str
    #: Secreto del que se deriva la clave de cifrado de las sesiones de Garmin.
    encryption_secret: str
    #: Identificador de la app en Apple (aud del token de "Iniciar sesión con Apple").
    apple_audience: str = "com.pliksys.mapride"
    #: Duración de las sesiones de la app (días sin usarla).
    session_days: int = 180
    #: URL pública con la que se anuncia el servidor OAuth/MCP (si no, se deduce de la petición).
    public_url: str = ""
    #: Zona horaria de las fechas que ve Claude por el MCP.
    timezone: str = "Europe/Madrid"

    def __post_init__(self) -> None:
        if len(self.encryption_secret) < MIN_SECRET_LEN:
            raise ConfigError(f"MAPRIDE_ENCRYPTION_SECRET debe tener al menos {MIN_SECRET_LEN} caracteres")
        if not self.database_url:
            raise ConfigError("Falta MAPRIDE_DATABASE_URL")

    @staticmethod
    def from_env() -> "Settings":
        return Settings(
            database_url=normalize_db_url(os.environ.get("MAPRIDE_DATABASE_URL", "")),
            encryption_secret=os.environ.get("MAPRIDE_ENCRYPTION_SECRET", ""),
            apple_audience=os.environ.get("MAPRIDE_APPLE_AUDIENCE", "com.pliksys.mapride"),
            session_days=int(os.environ.get("MAPRIDE_SESSION_DAYS", "180")),
            public_url=os.environ.get("MAPRIDE_PUBLIC_URL", "").rstrip("/"),
            timezone=os.environ.get("MAPRIDE_TIMEZONE", "Europe/Madrid"),
        )


def normalize_db_url(url: str) -> str:
    """CloudNativePG da `postgresql://…`; SQLAlchemy con psycopg 3 quiere `postgresql+psycopg://`."""
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url
