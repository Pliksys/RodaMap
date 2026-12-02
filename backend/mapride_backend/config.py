"""Configuración por variables de entorno (sin secretos en el código)."""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from pathlib import Path

USER_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,31}$")
MIN_TOKEN_LEN = 24


class ConfigError(ValueError):
    pass


def parse_users(raw: str) -> dict[str, str]:
    """Usuarios y tokens de acceso de la app: una línea por usuario, `nombre:token`.

    Las líneas vacías y las que empiezan por `#` se ignoran. Devuelve token → usuario.
    """
    out: dict[str, str] = {}
    names: set[str] = set()
    for n, line in enumerate(raw.splitlines(), 1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if ":" not in line:
            raise ConfigError(f"MAPRIDE_USERS línea {n}: falta ':' (formato nombre:token)")
        name, token = (p.strip() for p in line.split(":", 1))
        if not USER_RE.match(name):
            raise ConfigError(f"MAPRIDE_USERS línea {n}: nombre no válido (a-z, 0-9, - y _)")
        if len(token) < MIN_TOKEN_LEN:
            raise ConfigError(f"MAPRIDE_USERS línea {n}: el token debe tener al menos {MIN_TOKEN_LEN} caracteres")
        if name in names:
            raise ConfigError(f"MAPRIDE_USERS línea {n}: usuario repetido")
        if token in out:
            raise ConfigError(f"MAPRIDE_USERS línea {n}: token repetido")
        names.add(name)
        out[token] = name
    return out


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    users: dict[str, str]

    @staticmethod
    def from_env() -> "Settings":
        data_dir = Path(os.environ.get("MAPRIDE_DATA_DIR", "/data"))
        users = parse_users(os.environ.get("MAPRIDE_USERS", ""))
        return Settings(data_dir=data_dir, users=users)
