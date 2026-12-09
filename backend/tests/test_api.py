from __future__ import annotations

from garminconnect import GarminConnectAuthenticationError
from sqlalchemy import create_engine, select

from mapride_backend.db import garmin_accounts, sessions

from .conftest import FIT, FakeGarmin, make_client, sign_in


def test_health(client):
    assert client.get("/health").json()["status"] == "ok"


def test_sin_sesion(client):
    assert client.get("/v1/me").status_code == 401
    assert client.get("/v1/me", headers={"Authorization": "Bearer inventado"}).status_code == 401


def test_apple_invalido(client):
    r = client.post("/v1/auth/apple", json={"identityToken": "x" * 30})
    assert r.status_code == 401 and r.json()["detail"]["code"] == "apple_invalid"


def test_primer_usuario_admin_y_el_resto_pendiente(client):
    h1, u1 = sign_in(client, "ana")
    assert u1["status"] == "active" and u1["isAdmin"] is True
    h2, u2 = sign_in(client, "bea", "bea@x.es", "Bea")
    assert u2["status"] == "pending" and u2["isAdmin"] is False
    # el pendiente no puede usar Garmin
    r = client.post("/v1/garmin/login", json={"email": "bea@x.es", "password": "buena"}, headers=h2)
    assert r.status_code == 403 and r.json()["detail"]["code"] == "pending_approval"
    # ni administrar
    assert client.get("/v1/admin/users", headers=h2).status_code == 403
    # el admin lo aprueba
    users = client.get("/v1/admin/users", headers=h1).json()
    assert [u["status"] for u in users] == ["active", "pending"]
    assert client.post(f"/v1/admin/users/{u2['id']}/approve", headers=h1).json()["status"] == "active"
    assert client.get("/v1/me", headers=h2).json()["user"]["status"] == "active"


def test_desactivar_cierra_sus_sesiones(client):
    h1, _ = sign_in(client, "ana")
    h2, u2 = sign_in(client, "bea")
    client.post(f"/v1/admin/users/{u2['id']}/disable", headers=h1)
    assert client.get("/v1/me", headers=h2).status_code == 401
    assert client.post(f"/v1/admin/users/{u2['id']}/nada", headers=h1).status_code == 404


def test_volver_a_entrar_no_duplica_y_conserva_nombre(client):
    sign_in(client, "ana", "ana@x.es", "Ana")
    _, u = sign_in(client, "ana", "", None)  # Apple no repite nombre ni correo
    assert u["name"] == "Ana" and u["email"] == "ana@x.es" and u["isAdmin"] is True


def test_cerrar_sesion(client):
    h, _ = sign_in(client)
    assert client.post("/v1/auth/logout", headers=h).json()["status"] == "signed_out"
    assert client.get("/v1/me", headers=h).status_code == 401


def test_sesiones_guardadas_por_hash(client, db_url):
    h, _ = sign_in(client)
    token = h["Authorization"].removeprefix("Bearer ")
    with create_engine(db_url).connect() as c:
        stored = c.execute(select(sessions.c.token_hash)).scalars().all()
    assert token not in stored and len(stored[0]) == 64


def test_login_garmin_directo_y_me(client):
    h, _ = sign_in(client)
    r = client.post("/v1/garmin/login", json={"email": "ana@x.es", "password": "buena"}, headers=h)
    assert r.json() == {"status": "connected", "displayName": "Ciclista ana@x.es"}
    assert client.get("/v1/me", headers=h).json()["garmin"] == {"connected": True, "displayName": "Ciclista ana@x.es"}


def test_tokens_garmin_cifrados(client, db_url):
    h, _ = sign_in(client)
    client.post("/v1/garmin/login", json={"email": "ana@x.es", "password": "buena"}, headers=h)
    with create_engine(db_url).connect() as c:
        blob = c.execute(select(garmin_accounts.c.tokens_enc)).scalar()
    assert b"ana@x.es" not in bytes(blob)


def test_login_garmin_mal(client):
    h, _ = sign_in(client)
    r = client.post("/v1/garmin/login", json={"email": "ana@x.es", "password": "mala"}, headers=h)
    assert r.status_code == 401 and r.json()["detail"]["code"] == "garmin_bad_credentials"


def test_login_garmin_con_codigo(client):
    h, _ = sign_in(client)
    h2, u2 = sign_in(client, "bea")
    client.post(f"/v1/admin/users/{u2['id']}/approve", headers=h)
    body = client.post("/v1/garmin/login", json={"email": "mfa@x.es", "password": "buena"}, headers=h).json()
    assert body["status"] == "mfa_required"
    assert client.post("/v1/garmin/mfa", json={"mfaSession": body["mfaSession"], "code": "000000"}, headers=h).status_code == 401
    # la sesión de código es solo de quien la empezó
    assert client.post("/v1/garmin/mfa", json={"mfaSession": body["mfaSession"], "code": "123456"}, headers=h2).status_code == 410
    ok = client.post("/v1/garmin/mfa", json={"mfaSession": body["mfaSession"], "code": "123456"}, headers=h)
    assert ok.json()["status"] == "connected"


def test_tokens_garmin_persisten_entre_reinicios(client, db_url):
    h, _ = sign_in(client)
    client.post("/v1/garmin/login", json={"email": "ana@x.es", "password": "buena"}, headers=h)
    fresh = make_client(db_url)
    r = fresh.post("/v1/garmin/activities", files={"file": ("a.fit", FIT)}, data={"externalId": "act-1"}, headers=h)
    assert r.json()["status"] == "uploaded"
    assert len(FakeGarmin.logins_with_tokens) == 1
    # los tokens renovados durante la llamada se guardan
    again = make_client(db_url)
    again.get("/v1/garmin/courses", headers=h)
    assert '"gen": 1' in FakeGarmin.logins_with_tokens[-1]


def test_desconectar_garmin(client):
    h, _ = sign_in(client)
    client.post("/v1/garmin/login", json={"email": "ana@x.es", "password": "buena"}, headers=h)
    assert client.delete("/v1/garmin/session", headers=h).json()["status"] == "disconnected"
    assert client.get("/v1/me", headers=h).json()["garmin"]["connected"] is False


def _connected(client):
    h, _ = sign_in(client)
    client.post("/v1/garmin/login", json={"email": "ana@x.es", "password": "buena"}, headers=h)
    return h


def test_subir_actividad_y_duplicado(client):
    h = _connected(client)
    up = lambda: client.post("/v1/garmin/activities", files={"file": ("a.fit", FIT)}, data={"externalId": "act-1"}, headers=h)  # noqa: E731
    r = up()
    assert r.json()["status"] == "uploaded" and r.json()["garminActivityId"] == 777
    assert up().json()["status"] == "duplicate"
    assert FakeGarmin.uploads == [".FIT"]


def test_subir_actividad_en_json(client):
    import base64

    h = _connected(client)
    body = {"externalId": "act-j", "fitBase64": base64.b64encode(FIT).decode()}
    r = client.post("/v1/garmin/activities/fit", json=body, headers=h)
    assert r.json()["status"] == "uploaded" and r.json()["garminActivityId"] == 777
    assert client.post("/v1/garmin/activities/fit", json=body, headers=h).json()["status"] == "duplicate"
    r = client.post("/v1/garmin/activities/fit", json={"externalId": "act-k", "fitBase64": "no es base64!"}, headers=h)
    assert r.status_code == 422


def test_subir_sin_conectar(client):
    h, _ = sign_in(client)
    r = client.post("/v1/garmin/activities", files={"file": ("a.fit", FIT)}, data={"externalId": "act-1"}, headers=h)
    assert r.status_code == 409 and r.json()["detail"]["code"] == "garmin_not_connected"


def test_subir_algo_que_no_es_fit(client):
    h = _connected(client)
    r = client.post("/v1/garmin/activities", files={"file": ("a.fit", b"hola")}, data={"externalId": "x"}, headers=h)
    assert r.status_code == 422


def test_garmin_ya_la_tiene(client):
    h = _connected(client)
    FakeGarmin.upload_error = Exception("409 Conflict: Duplicate Activity")
    r = client.post("/v1/garmin/activities", files={"file": ("a.fit", FIT)}, data={"externalId": "act-2"}, headers=h)
    assert r.json()["status"] == "duplicate"


def test_sesion_garmin_caducada(client):
    h = _connected(client)
    FakeGarmin.upload_error = GarminConnectAuthenticationError("401")
    r = client.post("/v1/garmin/activities", files={"file": ("a.fit", FIT)}, data={"externalId": "act-3"}, headers=h)
    assert r.status_code == 409 and r.json()["detail"]["code"] == "garmin_reauth"


def test_recorridos(client):
    h = _connected(client)
    cs = client.get("/v1/garmin/courses", headers=h).json()
    assert cs[0]["name"] == "Coll de Rates" and cs[0]["distanceM"] == 6300.0
    gpx = client.get("/v1/garmin/courses/5/gpx", headers=h)
    assert gpx.headers["content-type"].startswith("application/gpx+xml")


def test_entreno_del_dia(client):
    h = _connected(client)
    FakeGarmin.scheduled = {
        "calendarItems": [
            {"id": 1, "itemType": "workout", "date": "2026-12-02", "workoutId": 10, "title": "Umbral"},
            {"id": 2, "itemType": "workout", "date": "2026-12-03", "workoutId": 11},
            {"id": 3, "itemType": "activity", "date": "2026-12-02"},
        ]
    }
    FakeGarmin.workouts = {
        10: {
            "workoutName": "Umbral 2x10",
            "sportType": {"sportTypeKey": "cycling"},
            "workoutSegments": [
                {
                    "workoutSteps": [
                        {"type": "ExecutableStepDTO", "stepOrder": 1, "stepType": {"stepTypeKey": "warmup"}, "endCondition": {"conditionTypeKey": "time"}, "endConditionValue": 600, "targetType": {"workoutTargetTypeKey": "no.target"}},
                    ]
                }
            ],
        }
    }
    r = client.get("/v1/garmin/workouts/scheduled?date=2026-12-02", headers=h).json()
    assert len(r) == 1 and r[0]["title"] == "Umbral" and r[0]["workout"]["steps"][0]["durationS"] == 600
