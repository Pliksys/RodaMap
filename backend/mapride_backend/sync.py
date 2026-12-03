"""Copia en el servidor de los datos de la app (para no perderlos al reinstalar).

La app manda cada elemento cambiado (`kind` + `id`) con la hora del cambio;
gana el cambio más reciente (last-write-wins). Los borrados se guardan como
marca (`deleted`) para que lleguen al resto de instalaciones.
"""

from __future__ import annotations

import gzip
import json
from dataclasses import dataclass
from typing import Any

from sqlalchemy import func, insert, select, update
from sqlalchemy.engine import Engine

from .db import sync_items

KINDS = frozenset({"activity", "route", "workout", "setting", "fav"})
MAX_ITEM_BYTES = 20 * 1024 * 1024
# Tamaño aproximado (comprimido) de una página de `pull`.
PAGE_BYTES = 4 * 1024 * 1024
PAGE_ITEMS = 200


@dataclass(frozen=True)
class Item:
    kind: str
    item_id: str
    updated_at: int
    deleted: bool
    data: Any


class Sync:
    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def push(self, user_id: int, items: list[Item]) -> dict[str, Any]:
        """Guarda los cambios; devuelve cuántos se aplicaron y el `rev` actual."""
        applied = 0
        with self.engine.begin() as c:
            rev = c.execute(select(func.coalesce(func.max(sync_items.c.rev), 0)).where(sync_items.c.user_id == user_id)).scalar_one()
            for it in items:
                key = (sync_items.c.user_id == user_id) & (sync_items.c.kind == it.kind) & (sync_items.c.item_id == it.item_id)
                current = c.execute(select(sync_items.c.updated_at).where(key)).first()
                if current is not None and current.updated_at > it.updated_at:
                    continue  # el servidor tiene un cambio más reciente
                rev += 1
                values = {
                    "rev": rev,
                    "updated_at": it.updated_at,
                    "deleted": it.deleted,
                    "data": None if it.deleted else gzip.compress(json.dumps(it.data, separators=(",", ":")).encode(), 6),
                }
                if current is None:
                    c.execute(insert(sync_items).values(user_id=user_id, kind=it.kind, item_id=it.item_id, **values))
                else:
                    c.execute(update(sync_items).where(key).values(**values))
                applied += 1
        return {"applied": applied, "rev": rev}

    def pull(self, user_id: int, since: int) -> dict[str, Any]:
        """Cambios con `rev` > `since`, en orden; `more` si quedan más páginas."""
        out: list[dict[str, Any]] = []
        size = 0
        more = False
        cursor = since
        with self.engine.connect() as c:
            rows = c.execute(
                select(sync_items)
                .where(sync_items.c.user_id == user_id, sync_items.c.rev > since)
                .order_by(sync_items.c.rev)
                .limit(PAGE_ITEMS + 1)
            ).all()
        for r in rows:
            if len(out) >= PAGE_ITEMS or (out and size + len(r.data or b"") > PAGE_BYTES):
                more = True
                break
            size += len(r.data or b"")
            out.append(
                {
                    "kind": r.kind,
                    "id": r.item_id,
                    "updatedAt": r.updated_at,
                    "deleted": r.deleted,
                    "data": None if r.deleted or r.data is None else json.loads(gzip.decompress(r.data)),
                }
            )
            cursor = r.rev
        return {"items": out, "cursor": cursor, "more": more}
