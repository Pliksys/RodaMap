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
    """Usuarios y tokens de acceso de la app: `nombre:token`, uno por línea o
    separados por comas o punto y coma (un campo de 1Password es de una sola línea).

    Las entradas vacías y las que empiezan por `#` se ignoran. Devuelve token → usuario.
    """
    out: dict[str, str] = {}
    names: set[str] = set()
    for n, line in enumerate(re.split(r"[\n;,]", raw), 1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if ":" not in line:
            raise ConfigError(f"MAPRIDE_USERS entrada {n}: falta ':' (formato nombre:token)")
        name, token = (p.strip() for p in line.split(":", 1))
        if not USER_RE.match(name):
            raise ConfigError(f"MAPRIDE_USERS entrada {n}: nombre no válido (a-z, 0-9, - y _)")
        if len(token) < MIN_TOKEN_LEN:
            raise ConfigError(f"MAPRIDE_USERS entrada {n}: el token debe tener al menos {MIN_TOKEN_LEN} caracteres")
        if name in names:
            raise ConfigError(f"MAPRIDE_USERS entrada {n}: usuario repetido")
        if token in out:
            raise ConfigError(f"MAPRIDE_USERS entrada {n}: token repetido")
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
