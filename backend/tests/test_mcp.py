"""Conector de Claude: OAuth 2.1 (registro, código de la app, PKCE, refresco) y MCP."""

from __future__ import annotations

import base64
import hashlib
import json
import re
import secrets
from typing import Any
from urllib.parse import parse_qs, urlsplit

from fastapi.testclient import TestClient

from .conftest import sign_in

REDIRECT = "https://claude.ai/api/mcp/auth_callback"
T0 = 1_765_000_000_000  # 6-dic-2025, ms


def pkce() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return verifier, challenge


def register(client: TestClient) -> str:
    r = client.post("/oauth/register", json={"client_name": "Claude", "redirect_uris": [REDIRECT], "token_endpoint_auth_method": "none"})
    assert r.status_code == 201, r.text
    return r.json()["client_id"]


def link_code(client: TestClient, headers: dict[str, str]) -> str:
    r = client.post("/v1/claude/link-code", headers=headers)
    assert r.status_code == 200, r.text
    code = r.json()["code"]
    assert re.fullmatch(r"\d{6}", code)
    return code


def authorize(client: TestClient, client_id: str, code: str, challenge: str) -> Any:
    return client.post(
        "/oauth/authorize",
        data={
            "client_id": client_id,
            "redirect_uri": REDIRECT,
            "state": "xyz",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "link_code": code,
        },
        follow_redirects=False,
    )


def connect(client: TestClient, headers: dict[str, str]) -> tuple[str, dict[str, Any]]:
    """Flujo completo: devuelve el client_id y los tokens."""
    client_id = register(client)
    verifier, challenge = pkce()
    r = authorize(client, client_id, link_code(client, headers), challenge)
    assert r.status_code == 303, r.text
    loc = urlsplit(r.headers["location"])
    q = parse_qs(loc.query)
    assert f"{loc.scheme}://{loc.netloc}{loc.path}" == REDIRECT and q["state"] == ["xyz"]
    r = client.post(
        "/oauth/token",
        data={"grant_type": "authorization_code", "client_id": client_id, "code": q["code"][0], "redirect_uri": REDIRECT, "code_verifier": verifier},
    )
    assert r.status_code == 200, r.text
    tokens = r.json()
    assert tokens["access_token"].startswith("mrt_") and tokens["refresh_token"].startswith("mrr_")
    return client_id, tokens


def rpc(client: TestClient, token: str, method: str, params: dict[str, Any] | None = None, mid: int = 1) -> Any:
    r = client.post("/mcp", headers={"Authorization": f"Bearer {token}"}, json={"jsonrpc": "2.0", "id": mid, "method": method, "params": params or {}})
    assert r.status_code == 200, r.text
    return r.json()


def call(client: TestClient, token: str, name: str, args: dict[str, Any] | None = None) -> Any:
    res = rpc(client, token, "tools/call", {"name": name, "arguments": args or {}})["result"]
    assert not res.get("isError"), res
    return json.loads(res["content"][0]["text"])


# --- datos de prueba (como los sube la app) ------------------------------------------


def samples(n: int, power: int = 200) -> list[dict[str, Any]]:
    return [
        {
            "elapsedS": i,
            "timestampMs": T0 + i * 1000,
            "lat": 0,
            "lon": 0,
            "eleM": 100 + i * 0.1,
            "distanceM": i * 8.0,
            "speedMs": 8.0,
            "powerW": power if i < n // 2 else power + 100,
            "cadenceRpm": 90,
            "heartRateBpm": 140,
            "grade": 0.02,
            "lap": 1,
        }
        for i in range(n)
    ]


def seed(client: TestClient, headers: dict[str, str]) -> None:
    profile = {"ftpW": 250, "riderMassKg": 70, "maxHr": 185, "restHr": 50, "riderName": "Ana"}
    activity = {
        "id": "act-1",
        "route_id": None,
        "route_name": "Umbral 2x10",
        "started_at": T0,
        "elapsed_s": 1200,
        "distance_m": 9600,
        "ascent_m": 120,
        "avg_power_w": 250,
        "max_power_w": 300,
        "avg_speed_ms": 8,
        "avg_hr": 140,
        "max_hr": 160,
        "avg_cadence": 90,
        "samples": json.dumps(samples(1200)),
        "workout_id": "wk-1",
        "workout_name": "Umbral 2x10",
        "np_w": 255,
        "tss": 34.7,
        "bests": json.dumps({"5": 300, "60": 300, "300": 300, "1200": 250}),
        "garmin_status": "uploaded",
    }
    workout = {
        "id": "wk-1",
        "name": "Umbral 2x10",
        "description": "Dos bloques",
        "format": "mapride",
        "origin": "created",
        "category": "umbral",
        "duration_s": 1200,
        "steps": json.dumps(
            [
                {"durationS": 600, "target": {"kind": "ftp", "start": 0.8, "end": 0.8}, "intensity": "active", "label": "Bloque 1"},
                {"durationS": 600, "target": {"kind": "ftp", "start": 1.2, "end": 1.2}, "intensity": "active", "label": "Bloque 2"},
            ]
        ),
        "favorite": 0,
        "created_at": T0,
    }
    n = 200
    dist = [i * 50.0 for i in range(n)]
    ele = [100 + (i - 50) * 4 if 50 <= i < 100 else (100 if i < 50 else 300) for i in range(n)]  # sube 200 m en 2,5 km
    route = {
        "id": "rt-1",
        "name": "Puerto de prueba",
        "category": "imported",
        "origin": "imported",
        "distance_m": dist[-1],
        "ascent_m": 200,
        "max_ele_m": 300,
        "max_grade": 0.08,
        "favorite": 1,
        "created_at": T0,
        "data": json.dumps(
            {
                "version": 1,
                "stepM": 50,
                "lat": [40.0] * n,
                "lon": [-0.5] * n,
                "ele": ele,
                "dist": dist,
                "grade": [0.08 if 50 <= i < 100 else 0 for i in range(n)],
                "totalDistanceM": dist[-1],
                "totalAscentM": 200,
                "totalDescentM": 0,
                "minEleM": 100,
                "maxEleM": 300,
                "hasElevation": True,
                "bbox": [0, 0, 0, 0],
            }
        ),
    }
    items = [
        {"kind": "setting", "id": "appSettings", "updatedAt": 1, "data": {"value": json.dumps(profile)}},
        {"kind": "activity", "id": "act-1", "updatedAt": 1, "data": activity},
        {"kind": "workout", "id": "wk-1", "updatedAt": 1, "data": workout},
        {"kind": "route", "id": "rt-1", "updatedAt": 1, "data": route},
    ]
    r = client.post("/v1/sync", headers=headers, json={"items": items})
    assert r.status_code == 200, r.text


# --- tests ----------------------------------------------------------------------------


def test_metadata_and_unauthorized(client: TestClient) -> None:
    r = client.get("/.well-known/oauth-authorization-server")
    meta = r.json()
    assert meta["code_challenge_methods_supported"] == ["S256"]
    assert meta["token_endpoint"].endswith("/oauth/token")
    res = client.get("/.well-known/oauth-protected-resource").json()
    assert res["resource"].endswith("/mcp")
    r = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
    assert r.status_code == 401
    assert 'resource_metadata="' in r.headers["www-authenticate"]
    assert client.get("/mcp").status_code == 405


def test_register_rejects_bad_redirects(client: TestClient) -> None:
    for uris in (["http://evil.example/cb"], ["javascript:alert(1)"], []):
        r = client.post("/oauth/register", json={"redirect_uris": uris})
        assert r.status_code == 400, uris
    assert client.post("/oauth/register", json={"redirect_uris": ["http://localhost:3333/cb"]}).status_code == 201


def test_full_flow_and_tools(client: TestClient) -> None:
    headers, _ = sign_in(client)
    seed(client, headers)
    client_id, tokens = connect(client, headers)
    token = tokens["access_token"]

    init = rpc(client, token, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}})
    assert init["result"]["protocolVersion"] == "2025-06-18"
    assert init["result"]["serverInfo"]["name"] == "mapride"
    r = client.post("/mcp", headers={"Authorization": f"Bearer {token}"}, json={"jsonrpc": "2.0", "method": "notifications/initialized"})
    assert r.status_code == 202

    tools = rpc(client, token, "tools/list")["result"]["tools"]
    assert {t["name"] for t in tools} >= {"get_profile", "list_activities", "get_activity", "list_routes", "get_route", "list_workouts", "get_workout"}
    assert all(t["annotations"]["readOnlyHint"] for t in tools)

    prof = call(client, token, "get_profile")
    assert prof["ciclista"]["ftp_w"] == 250 and prof["ciclista"]["w_kg"] == 3.57
    assert prof["totales"]["actividades"] == 1
    assert prof["records_potencia_w"]["20min"]["w"] == 250

    acts = call(client, token, "list_activities", {"limit": 5})
    assert acts["total"] == 1
    a = acts["actividades"][0]
    assert a["id"] == "act-1" and a["tipo"] == "entreno" and a["tss"] == 35 and a["if"] == 1.02
    assert a["fecha"].startswith("2025-12-06")
    assert call(client, token, "list_activities", {"from_date": "2025-12-07"})["total"] == 0

    det = call(client, token, "get_activity", {"activity_id": "act-1", "points": 100})
    assert len(det["serie"]["filas"]) == 100
    b1, b2 = det["bloques"]
    assert b1["objetivo"]["w_medio"] == 200 and b1["potencia_media_w"] == 200 and b1["cumplimiento_pct"] == 100
    assert b2["objetivo"]["w_medio"] == 300 and b2["potencia_media_w"] == 300
    assert det["zonas_potencia"]["minutos"]["Z3"] == 10.0  # 200 W = 80 % FTP

    routes = call(client, token, "list_routes")["rutas"]
    assert routes[0]["nombre"] == "Puerto de prueba" and routes[0]["favorita"]
    route = call(client, token, "get_route", {"route_id": "rt-1", "points": 50})
    assert len(route["perfil"]["filas"]) == 50
    (climb,) = route["subidas"]
    assert climb["desnivel_m"] == 200 and climb["pendiente_media_pct"] == 8.0

    wk = call(client, token, "get_workout", {"workout_id": "wk-1"})
    assert wk["bloques"][1]["objetivo"] == {"tipo": "%FTP", "inicio_pct": 120, "fin_pct": 120, "w_medio": 300}
    assert call(client, token, "list_workouts")["entrenos"][0]["origen"] == "creado en la app"

    curve = call(client, token, "get_power_curve", {"days": 3650})
    assert curve["mejores_w"]["5min"]["w"] == 300

    missing = rpc(client, token, "tools/call", {"name": "get_activity", "arguments": {"activity_id": "nope"}})["result"]
    assert missing["isError"]

    # La conexión aparece en la app y se puede revocar.
    conns = client.get("/v1/claude/connections", headers=headers).json()["connections"]
    assert [c["clientId"] for c in conns] == [client_id] and conns[0]["name"] == "Claude"
    assert client.delete(f"/v1/claude/connections/{client_id}", headers=headers).status_code == 200
    assert client.post("/mcp", headers={"Authorization": f"Bearer {token}"}, json={"jsonrpc": "2.0", "id": 1, "method": "ping"}).status_code == 401
    r = client.post("/oauth/token", data={"grant_type": "refresh_token", "client_id": client_id, "refresh_token": tokens["refresh_token"]})
    assert r.status_code == 400


def test_data_is_per_user(client: TestClient) -> None:
    ana, _ = sign_in(client)
    seed(client, ana)
    # El primer usuario es admin y activo; el segundo hay que aprobarlo.
    bea, bea_user = sign_in(client, sub="bea", email="bea@x.es", name="Bea")
    assert client.post(f"/v1/admin/users/{bea_user['id']}/approve", headers=ana).status_code == 200
    _, tokens = connect(client, bea)
    assert call(client, tokens["access_token"], "list_activities")["total"] == 0
    res = rpc(client, tokens["access_token"], "tools/call", {"name": "get_activity", "arguments": {"activity_id": "act-1"}})["result"]
    assert res["isError"]


def test_codes_are_single_use_and_checked(client: TestClient) -> None:
    headers, _ = sign_in(client)
    client_id = register(client)
    verifier, challenge = pkce()
    assert authorize(client, client_id, "000000", challenge).status_code == 400
    code = link_code(client, headers)
    r = authorize(client, client_id, code, challenge)
    assert r.status_code == 303
    assert authorize(client, client_id, code, challenge).status_code == 400  # ya usado
    auth_code = parse_qs(urlsplit(r.headers["location"]).query)["code"][0]
    bad = client.post(
        "/oauth/token",
        data={"grant_type": "authorization_code", "client_id": client_id, "code": auth_code, "redirect_uri": REDIRECT, "code_verifier": "x" * 50},
    )
    assert bad.status_code == 400 and bad.json()["error"] == "invalid_grant"
    # El código de autorización tampoco vale una segunda vez, ni con el verificador bueno.
    again = client.post(
        "/oauth/token",
        data={"grant_type": "authorization_code", "client_id": client_id, "code": auth_code, "redirect_uri": REDIRECT, "code_verifier": verifier},
    )
    assert again.status_code == 400


def test_refresh_rotates(client: TestClient) -> None:
    headers, _ = sign_in(client)
    client_id, tokens = connect(client, headers)
    r = client.post("/oauth/token", data={"grant_type": "refresh_token", "client_id": client_id, "refresh_token": tokens["refresh_token"]})
    assert r.status_code == 200
    new = r.json()
    assert new["refresh_token"] != tokens["refresh_token"]
    assert rpc(client, new["access_token"], "ping")["result"] == {}
    reuse = client.post("/oauth/token", data={"grant_type": "refresh_token", "client_id": client_id, "refresh_token": tokens["refresh_token"]})
    assert reuse.status_code == 400


def test_authorize_page_validates_client(client: TestClient) -> None:
    r = client.get("/oauth/authorize", params={"client_id": "nope", "redirect_uri": REDIRECT})
    assert r.status_code == 400 and "No se puede conectar" in r.text
    client_id = register(client)
    _, challenge = pkce()
    r = client.get(
        "/oauth/authorize",
        params={"response_type": "code", "client_id": client_id, "redirect_uri": REDIRECT, "code_challenge": challenge, "code_challenge_method": "S256", "state": "s"},
    )
    assert r.status_code == 200 and "Conectar Claude" in r.text and 'name="state" value="s"' in r.text
    r = client.get("/oauth/authorize", params={"client_id": client_id, "redirect_uri": "https://evil.example/cb"})
    assert r.status_code == 400


def test_serie_con_registro_del_rodillo():
    from mapride_backend.library import Library

    samples = [
        {"elapsedS": i, "powerW": 160, "speedMs": 8, "grade": 0.03, "eleM": 10, "distanceM": i * 8, "trainer": {"mode": "sim", "grade": 0.03, "rejected": 0}}
        for i in range(10)
    ]
    out = Library._series(samples, 5)
    assert out["columnas"][-4:] == ["rodillo_modo", "rodillo_pendiente_pct", "rodillo_erg_w", "rodillo_rechazos"]
    assert out["filas"][0][-4:] == ["sim", 3.0, None, 0]
    # Actividades antiguas, sin registro: las columnas de siempre.
    old = Library._series([{k: v for k, v in s.items() if k != "trainer"} for s in samples], 5)
    assert len(old["columnas"]) == 8


def test_vueltas_automaticas():
    from mapride_backend.library import Library

    # 3 vueltas de 1 km (auto lap) en la misma pasada del circuito.
    samples = [{"elapsedS": i, "powerW": 200, "distanceM": i * 10, "lap": 1, "split": i // 100 + 1} for i in range(300)]
    laps = Library._laps(Library.__new__(Library), samples)
    assert [l["vuelta"] for l in laps] == [1, 2, 3]
    assert laps[1]["distancia_km"] == 1.0
    # Actividades antiguas: las vueltas del circuito.
    old = [{k: v for k, v in s.items() if k != "split"} for s in samples]
    assert len(Library._laps(Library.__new__(Library), old)) == 1
