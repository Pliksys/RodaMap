"""API HTTP de MapRide (FastAPI).

Autenticación: cabecera `Authorization: Bearer <token>`; cada token es de un
usuario (variable MAPRIDE_USERS). Todo lo de Garmin va bajo /v1/garmin.
"""


import datetime as dt
import hmac
import logging
import re
import tempfile
from pathlib import Path
from typing import Annotated, Any

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.responses import Response
from garminconnect import GarminConnectAuthenticationError, GarminConnectConnectionError, GarminConnectTooManyRequestsError
from pydantic import BaseModel, Field

from . import __version__
from .config import Settings
from .garmin import ClientFactory, GarminConnector, MfaSessionNotFound, NotConnected, default_factory
from .store import UserStore
from .workouts import WorkoutConversionError, convert_workout, is_cycling

log = logging.getLogger("mapride")
MAX_FIT_BYTES = 20 * 1024 * 1024
EXTERNAL_ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,80}$")


class LoginBody(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=1, max_length=200)


class MfaBody(BaseModel):
    mfaSession: str = Field(min_length=10, max_length=100)
    code: str = Field(min_length=4, max_length=12)


def create_app(settings: Settings | None = None, factory: ClientFactory = default_factory) -> FastAPI:
    settings = settings or Settings.from_env()
    garmin = GarminConnector(settings.data_dir, factory)
    app = FastAPI(title="MapRide backend", version=__version__)

    def current_user(authorization: Annotated[str | None, Header()] = None) -> str:
        token = (authorization or "").removeprefix("Bearer ").strip()
        if token:
            for known, user in settings.users.items():
                if hmac.compare_digest(known, token):
                    return user
        raise HTTPException(401, detail={"code": "unauthorized", "message": "Token de acceso no válido"})

    User = Annotated[str, Depends(current_user)]

    def garmin_call(user: str, fn):  # noqa: ANN001, ANN202
        """Ejecuta una llamada a Garmin traduciendo los errores a respuestas claras."""
        try:
            return fn(garmin.session(user))
        except NotConnected:
            raise HTTPException(409, detail={"code": "garmin_not_connected", "message": "Conecta tu cuenta de Garmin desde la app"})
        except GarminConnectAuthenticationError:
            garmin.forget(user)
            raise HTTPException(409, detail={"code": "garmin_reauth", "message": "La sesión de Garmin ha caducado: vuelve a conectarla"})
        except GarminConnectTooManyRequestsError:
            raise HTTPException(429, detail={"code": "garmin_rate_limited", "message": "Garmin pide esperar un poco"})
        except GarminConnectConnectionError as e:
            log.warning("Error de conexión con Garmin: %s", type(e).__name__)
            raise HTTPException(502, detail={"code": "garmin_unavailable", "message": "No se pudo hablar con Garmin"})

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "version": __version__}

    @app.get("/v1/me")
    def me(user: User) -> dict[str, Any]:
        connected = garmin.has_tokens(user)
        name = None
        if connected:
            try:
                s = garmin.session(user)
                name = s.full_name or s.display_name
            except Exception:  # noqa: BLE001  (Garmin caído: no impide responder)
                pass
        return {"user": user, "garmin": {"connected": connected, "displayName": name}}

    # --- conexión con Garmin ----------------------------------------------------
    @app.post("/v1/garmin/login")
    def garmin_login(body: LoginBody, user: User) -> dict[str, Any]:
        try:
            return garmin.start_login(user, body.email, body.password)
        except GarminConnectAuthenticationError:
            raise HTTPException(401, detail={"code": "garmin_bad_credentials", "message": "Correo o contraseña de Garmin incorrectos"})
        except GarminConnectTooManyRequestsError:
            raise HTTPException(429, detail={"code": "garmin_rate_limited", "message": "Garmin pide esperar antes de volver a intentarlo"})
        except GarminConnectConnectionError:
            raise HTTPException(502, detail={"code": "garmin_unavailable", "message": "No se pudo hablar con Garmin"})

    @app.post("/v1/garmin/mfa")
    def garmin_mfa(body: MfaBody, user: User) -> dict[str, Any]:
        try:
            return garmin.finish_login(user, body.mfaSession, body.code.strip())
        except MfaSessionNotFound:
            raise HTTPException(410, detail={"code": "mfa_expired", "message": "El código ha caducado: vuelve a iniciar sesión"})
        except GarminConnectAuthenticationError:
            raise HTTPException(401, detail={"code": "mfa_bad_code", "message": "Código incorrecto"})

    @app.delete("/v1/garmin/session")
    def garmin_logout(user: User) -> dict[str, str]:
        garmin.logout(user)
        return {"status": "disconnected"}

    # --- actividades --------------------------------------------------------------
    @app.post("/v1/garmin/activities")
    async def upload_activity(
        user: User,
        file: Annotated[UploadFile, File()],
        externalId: Annotated[str, Form()],
    ) -> dict[str, Any]:
        if not EXTERNAL_ID_RE.match(externalId):
            raise HTTPException(422, detail={"code": "bad_external_id", "message": "externalId no válido"})
        store = UserStore(settings.data_dir, user)
        done = store.get_upload(externalId)
        if done:
            return {"status": "duplicate", **done}
        data = await file.read(MAX_FIT_BYTES + 1)
        if len(data) > MAX_FIT_BYTES or len(data) < 12 or data[8:12] != b".FIT":
            raise HTTPException(422, detail={"code": "bad_fit", "message": "El archivo no es un .fit válido"})
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / f"{externalId}.fit"
            path.write_bytes(data)
            def do_upload(s):  # noqa: ANN001, ANN202
                try:
                    return s.upload_activity(str(path))
                except (GarminConnectAuthenticationError, GarminConnectTooManyRequestsError):
                    raise
                except Exception as e:  # noqa: BLE001
                    # Garmin responde 409 si ya tiene esa actividad: se da por subida.
                    if "409" in str(e) or "duplicate" in str(e).lower():
                        return None
                    log.warning("Error subiendo actividad: %s", type(e).__name__)
                    raise HTTPException(502, detail={"code": "garmin_upload_failed", "message": "Garmin no aceptó la actividad"})

            result = garmin_call(user, do_upload)
        activity_id = _activity_id(result)
        record = {"garminActivityId": activity_id, "uploadedAt": dt.datetime.now(dt.UTC).isoformat(timespec="seconds")}
        store.put_upload(externalId, record)
        return {"status": "uploaded" if result is not None else "duplicate", **record}

    # --- recorridos -----------------------------------------------------------------
    @app.get("/v1/garmin/courses")
    def courses(user: User) -> list[dict[str, Any]]:
        raw = garmin_call(user, lambda s: s.get_courses()) or []
        out = []
        for c in raw if isinstance(raw, list) else raw.get("coursesForUser", []):
            cid = c.get("courseId") or c.get("id")
            if not cid:
                continue
            out.append(
                {
                    "id": cid,
                    "name": c.get("courseName") or c.get("name") or f"Recorrido {cid}",
                    "distanceM": c.get("distanceInMeters") or c.get("distance"),
                    "elevationGainM": c.get("elevationGainInMeters") or c.get("elevationGain"),
                    "activityType": (c.get("activityType") or {}).get("typeKey") if isinstance(c.get("activityType"), dict) else c.get("activityType"),
                    "createdDate": c.get("createdDate") or c.get("createDate"),
                }
            )
        return out

    @app.get("/v1/garmin/courses/{course_id}/gpx")
    def course_gpx(course_id: int, user: User) -> Response:
        data = garmin_call(user, lambda s: s.download_course(course_id, "gpx"))
        return Response(content=data, media_type="application/gpx+xml")

    # --- entreno del día -------------------------------------------------------------
    @app.get("/v1/garmin/workouts/scheduled")
    def scheduled(user: User, date: Annotated[dt.date | None, Query()] = None) -> list[dict[str, Any]]:
        day = date or dt.date.today()
        month = garmin_call(user, lambda s: s.get_scheduled_workouts(day.year, day.month)) or {}
        items = [
            it
            for it in month.get("calendarItems", [])
            if it.get("itemType") == "workout" and it.get("date") == day.isoformat() and it.get("workoutId")
        ]
        out = []
        for it in items:
            w = garmin_call(user, lambda s, wid=it["workoutId"]: s.get_workout_by_id(wid))
            if not is_cycling(w):
                continue
            try:
                workout = convert_workout(w)
            except WorkoutConversionError:
                continue
            out.append({"scheduledId": it.get("id"), "date": it.get("date"), "title": it.get("title") or workout["name"], "workout": workout})
        return out

    return app


def _activity_id(result: Any) -> int | None:
    """Saca el id de la actividad de la respuesta de subida de Garmin (si viene)."""
    try:
        if hasattr(result, "json"):
            result = result.json()
        imp = (result or {}).get("detailedImportResult") or {}
        ok = imp.get("successes") or []
        if ok:
            return ok[0].get("internalId")
    except Exception:  # noqa: BLE001
        return None
    return None
