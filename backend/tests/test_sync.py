from sqlalchemy import create_engine, select

from mapride_backend.db import sync_items

from .conftest import make_client, sign_in


def _push(client, h, *items):
    r = client.post("/v1/sync", headers=h, json={"items": list(items)})
    assert r.status_code == 200, r.text
    return r.json()


def test_subir_y_bajar(client):
    h, _ = sign_in(client)
    samples = [{"t": i, "powerW": 200} for i in range(3000)]
    out = _push(
        client,
        h,
        {"kind": "activity", "id": "a1", "updatedAt": 10, "data": {"id": "a1", "samples": samples}},
        {"kind": "setting", "id": "appSettings", "updatedAt": 11, "data": {"ftpW": 280}},
    )
    assert out == {"applied": 2, "rev": 2}
    r = client.get("/v1/sync", headers=h)
    body = r.json()
    assert [i["id"] for i in body["items"]] == ["a1", "appSettings"]
    assert body["items"][0]["data"]["samples"] == samples
    assert body["cursor"] == 2 and body["more"] is False
    # Solo lo nuevo a partir del cursor
    assert client.get("/v1/sync?since=2", headers=h).json()["items"] == []


def test_gana_el_cambio_mas_reciente(client):
    h, _ = sign_in(client)
    _push(client, h, {"kind": "workout", "id": "w1", "updatedAt": 100, "data": {"name": "nuevo"}})
    out = _push(client, h, {"kind": "workout", "id": "w1", "updatedAt": 50, "data": {"name": "viejo"}})
    assert out["applied"] == 0
    item = client.get("/v1/sync", headers=h).json()["items"][0]
    assert item["data"] == {"name": "nuevo"}


def test_borrado_llega_como_marca(client):
    h, _ = sign_in(client)
    _push(client, h, {"kind": "route", "id": "imported:x", "updatedAt": 1, "data": {"name": "Ruta"}})
    _push(client, h, {"kind": "route", "id": "imported:x", "updatedAt": 2, "deleted": True})
    items = client.get("/v1/sync?since=1", headers=h).json()["items"]
    assert items == [{"kind": "route", "id": "imported:x", "updatedAt": 2, "deleted": True, "data": None}]


def test_datos_separados_por_usuario(client):
    h_ana, _ = sign_in(client)
    h_bea, bea = sign_in(client, "bea", "bea@x.es", "Bea")
    admin_users = client.get("/v1/admin/users", headers=h_ana).json()
    assert any(u["id"] == bea["id"] for u in admin_users)
    client.post(f"/v1/admin/users/{bea['id']}/approve", headers=h_ana)
    _push(client, h_ana, {"kind": "setting", "id": "appSettings", "updatedAt": 1, "data": {"riderName": "Ana"}})
    assert client.get("/v1/sync", headers=h_bea).json()["items"] == []


def test_pendiente_no_sincroniza(client):
    sign_in(client)
    h, _ = sign_in(client, "bea", "bea@x.es")
    assert client.get("/v1/sync", headers=h).status_code == 403


def test_elemento_no_valido(client):
    h, _ = sign_in(client)
    for bad in (
        {"kind": "otro", "id": "x", "updatedAt": 1, "data": {}},
        {"kind": "activity", "id": "con espacio", "updatedAt": 1, "data": {}},
        {"kind": "activity", "id": "a", "updatedAt": 1},
    ):
        assert client.post("/v1/sync", headers=h, json={"items": [bad]}).status_code == 422


def test_paginas(client, monkeypatch):
    from mapride_backend import sync

    monkeypatch.setattr(sync, "PAGE_ITEMS", 2)
    h, _ = sign_in(client)
    _push(client, h, *({"kind": "workout", "id": f"w{i}", "updatedAt": i, "data": {"i": i}} for i in range(5)))
    seen, since = [], 0
    while True:
        body = client.get(f"/v1/sync?since={since}", headers=h).json()
        seen += [i["id"] for i in body["items"]]
        since = body["cursor"]
        if not body["more"]:
            break
    assert seen == [f"w{i}" for i in range(5)]


def test_guardado_comprimido_y_persiste(client, db_url):
    h, _ = sign_in(client)
    _push(client, h, {"kind": "activity", "id": "a1", "updatedAt": 1, "data": {"x": "y" * 10000}})
    with create_engine(db_url).connect() as c:
        row = c.execute(select(sync_items)).one()
    assert len(row.data) < 1000
    again = make_client(db_url)
    assert again.get("/v1/sync", headers=h).json()["items"][0]["data"] == {"x": "y" * 10000}
