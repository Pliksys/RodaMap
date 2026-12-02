from __future__ import annotations

from garminconnect import GarminConnectAuthenticationError

from .conftest import FIT, TOKEN_B, FakeGarmin, auth


def test_health_sin_token(client):
    assert client.get("/health").json()["status"] == "ok"


def test_token_obligatorio(client):
    assert client.get("/v1/me").status_code == 401
    assert client.get("/v1/me", headers={"Authorization": "Bearer otro-token-cualquiera-xxxx"}).status_code == 401


def test_login_directo_y_me(client):
    r = client.post("/v1/garmin/login", json={"email": "ana@x.es", "password": "buena"}, headers=auth())
    assert r.json() == {"status": "connected", "displayName": "Ciclista ana@x.es"}
    me = client.get("/v1/me", headers=auth()).json()
    assert me == {"user": "ana", "garmin": {"connected": True, "displayName": "Ciclista ana@x.es"}}
    # el otro usuario sigue sin conectar
    assert client.get("/v1/me", headers=auth(TOKEN_B)).json()["garmin"]["connected"] is False


def test_login_mal(client):
    r = client.post("/v1/garmin/login", json={"email": "ana@x.es", "password": "mala"}, headers=auth())
    assert r.status_code == 401
    assert r.json()["detail"]["code"] == "garmin_bad_credentials"


def test_login_con_codigo(client):
    r = client.post("/v1/garmin/login", json={"email": "mfa@x.es", "password": "buena"}, headers=auth())
    body = r.json()
    assert body["status"] == "mfa_required"
    bad = client.post("/v1/garmin/mfa", json={"mfaSession": body["mfaSession"], "code": "000000"}, headers=auth())
    assert bad.status_code == 401
    ok = client.post("/v1/garmin/mfa", json={"mfaSession": body["mfaSession"], "code": "123456"}, headers=auth())
    assert ok.json()["status"] == "connected"
    # la sesión de código es del usuario que la empezó
    again = client.post("/v1/garmin/mfa", json={"mfaSession": body["mfaSession"], "code": "123456"}, headers=auth(TOKEN_B))
    assert again.status_code == 410


def test_tokens_persisten_entre_reinicios(client, tmp_path):
    client.post("/v1/garmin/login", json={"email": "ana@x.es", "password": "buena"}, headers=auth())
    from fastapi.testclient import TestClient

    from mapride_backend.app import create_app
    from mapride_backend.config import Settings

    fresh = TestClient(create_app(Settings(data_dir=tmp_path, users={"a" * 32: "ana"}), factory=FakeGarmin))
    assert fresh.get("/v1/me", headers=auth()).json()["garmin"]["displayName"] == "Ciclista ana@x.es"


def test_logout(client):
    client.post("/v1/garmin/login", json={"email": "ana@x.es", "password": "buena"}, headers=auth())
    assert client.delete("/v1/garmin/session", headers=auth()).json()["status"] == "disconnected"
    assert client.get("/v1/me", headers=auth()).json()["garmin"]["connected"] is False


def _login(client):
    client.post("/v1/garmin/login", json={"email": "ana@x.es", "password": "buena"}, headers=auth())


def test_subir_actividad_y_duplicado(client):
    _login(client)
    up = lambda: client.post(  # noqa: E731
        "/v1/garmin/activities", files={"file": ("a.fit", FIT)}, data={"externalId": "act-1"}, headers=auth()
    )
    r = up()
    assert r.json()["status"] == "uploaded"
    assert r.json()["garminActivityId"] == 777
    r2 = up()
    assert r2.json()["status"] == "duplicate"
    assert FakeGarmin.uploads == [".FIT"]


def test_subir_sin_conectar(client):
    r = client.post("/v1/garmin/activities", files={"file": ("a.fit", FIT)}, data={"externalId": "act-1"}, headers=auth())
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "garmin_not_connected"


def test_subir_archivo_que_no_es_fit(client):
    _login(client)
    r = client.post("/v1/garmin/activities", files={"file": ("a.fit", b"hola")}, data={"externalId": "x"}, headers=auth())
    assert r.status_code == 422


def test_garmin_ya_la_tiene(client):
    _login(client)
    FakeGarmin.upload_error = Exception("409 Conflict: Duplicate Activity")
    r = client.post("/v1/garmin/activities", files={"file": ("a.fit", FIT)}, data={"externalId": "act-2"}, headers=auth())
    assert r.json()["status"] == "duplicate"


def test_sesion_caducada(client):
    _login(client)
    FakeGarmin.upload_error = GarminConnectAuthenticationError("401")
    r = client.post("/v1/garmin/activities", files={"file": ("a.fit", FIT)}, data={"externalId": "act-3"}, headers=auth())
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "garmin_reauth"


def test_recorridos(client):
    _login(client)
    cs = client.get("/v1/garmin/courses", headers=auth()).json()
    assert cs[0]["name"] == "Coll de Rates" and cs[0]["distanceM"] == 6300.0
    gpx = client.get("/v1/garmin/courses/5/gpx", headers=auth())
    assert gpx.headers["content-type"].startswith("application/gpx+xml")


def test_entreno_del_dia(client):
    _login(client)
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
    r = client.get("/v1/garmin/workouts/scheduled?date=2026-12-02", headers=auth()).json()
    assert len(r) == 1
    assert r[0]["title"] == "Umbral" and r[0]["workout"]["steps"][0]["durationS"] == 600
