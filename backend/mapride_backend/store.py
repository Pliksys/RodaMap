"""Datos de cada usuario en el volumen: tokens de Garmin y registro de subidas.

Son ficheros pequeños (el volumen es NFS: nada de SQLite). Cada escritura es
atómica (fichero temporal + rename).
"""

from __future__ import annotations

import json
import os
import tempfile
import threading
from pathlib import Path
from typing import Any


class UserStore:
    def __init__(self, data_dir: Path, user: str) -> None:
        self.dir = data_dir / "users" / user
        self.garmin_dir = self.dir / "garmin"
        self._uploads = self.dir / "uploads.json"
        self._lock = threading.Lock()

    def ensure(self) -> None:
        self.garmin_dir.mkdir(parents=True, exist_ok=True)

    # --- subidas ya hechas (para no subir dos veces la misma actividad) ---
    def uploads(self) -> dict[str, Any]:
        try:
            return json.loads(self._uploads.read_text("utf-8"))
        except FileNotFoundError:
            return {}

    def get_upload(self, external_id: str) -> dict[str, Any] | None:
        return self.uploads().get(external_id)

    def put_upload(self, external_id: str, record: dict[str, Any]) -> None:
        with self._lock:
            data = self.uploads()
            data[external_id] = record
            self._write(self._uploads, json.dumps(data, ensure_ascii=False, indent=1))

    def _write(self, path: Path, text: str) -> None:
        self.ensure()
        fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(text)
            os.replace(tmp, path)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
