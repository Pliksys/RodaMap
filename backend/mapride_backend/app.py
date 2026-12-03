"""API HTTP de MapRide (FastAPI).

Autenticación: Iniciar sesión con Apple (`/v1/auth/apple`) devuelve un token de
sesión que la app manda en `Authorization: Bearer <token>`. Los datos de la app
van bajo /v1/sync y todo lo de Garmin bajo /v1/garmin.
"""


import datetime as dt
import json
import logging
import re
import tempfile
from pathlib import Path
from typing import Annotated, Any

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import Response
from garminconnect import GarminConnectAuthenticationError, GarminConnectConnectionError, GarminConnectTooManyRequestsError
from pydantic import BaseModel, Field

from . import __version__
from sqlalchemy import insert, select

from .accounts import Accounts, User
from .apple import AppleTokenVerifier, AppleVerifier, InvalidAppleToken
from .config import Settings
from .crypto import Cipher
from .db import make_engine, uploads, utcnow
from .sync import KINDS, MAX_ITEM_BYTES, Item, Sync
from .garmin import ClientFactory, GarminConnector, MfaSessionNotFound, NotConnected, default_factory
from .workouts import WorkoutConversionError, convert_workout, is_cycling

log = logging.getLogger("mapride")
MAX_FIT_BYTES = 20 * 1024 * 1024
EXTERNAL_ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,80}$")
ITEM_ID_RE = re.compile(r"^[A-Za-z0-9_.:@-]{1,120}$")


class AppleBody(BaseModel):
    identityToken: str = Field(min_length=20, max_length=5000)
    # Apple solo da el nombre la primera vez (lo manda la app).
    fullName: str | None = Field(default=None, max_length=200)


class LoginBody(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=1, max_length=200)


class SyncItemBody(BaseModel):
    kind: str
    id: str
    updatedAt: int = Field(ge=0)
    deleted: bool = False
    data: Any = None


class PushBody(BaseModel):
    items: list[SyncItemBody] = Field(max_length=500)


class MfaBody(BaseModel):
    mfaSession: str = Field(min_length=10, max_length=100)
    code: str = Field(min_length=4, max_length=12)


def create_app(
    settings: Settings | None = None,
    factory: ClientFactory = default_factory,
    apple_verifier: AppleVerifier | None = None,
) -> FastAPI:
    settings = settings or Settings.from_env()
    engine = make_engine(settings.database_url)
    accounts = Accounts(engine, settings.session_days)
    garmin = GarminConnector(engine, Cipher(settings.encryption_secret), factory)
    verify_apple = apple_verifier or AppleTokenVerifier(settings.apple_audience)
    sync = Sync(engine)
    app = FastAPI(title="MapRide backend", version=__version__)
    app.add_middleware(GZipMiddleware, minimum_size=2048)

    def bearer(authorization: Annotated[str | None, Header()] = None) -> str:
        return (authorization or "").removeprefix("Bearer ").strip()

    def current_user(token: Annotated[str, Depends(bearer)]) -> User:
        user = accounts.by_token(token) if token else None
        if user is None:
            raise HTTPException(401, detail={"code": "unauthorized", "message": "Inicia sesión de nuevo"})
        return user

    def active_user(user: Annotated[User, Depends(current_user)]) -> User:
        if user.status == "pending":
            raise HTTPException(403, detail={"code": "pending_approval", "message": "Tu cuenta está pendiente de aprobación"})
        if user.status != "active":
            raise HTTPException(403, detail={"code": "disabled", "message": "Tu cuenta está desactivada"})
        return user

    def admin_user(user: Annotated[User, Depends(active_user)]) -> User:
        if not user.is_admin:
            raise HTTPException(403, detail={"code": "forbidden", "message": "Solo para administradores"})
        return user

    Me = Annotated[User, Depends(current_user)]
    Active = Annotated[User, Depends(active_user)]
    Admin = Annotated[User, Depends(admin_user)]

    def garmin_call(user: User, fn):  # noqa: ANN001, ANN202
        """Ejecuta una llamada a Garmin traduciendo los errores a respuestas claras."""
        try:
            result = fn(garmin.session(user.id))
            garmin.persist(user.id)
            return result
        except NotConnected:
            raise HTTPException(409, detail={"code": "garmin_not_connected", "message": "Conecta tu cuenta de Garmin desde la app"})
        except GarminConnectAuthenticationError:
            garmin.forget(user.id)
            raise HTTPException(409, detail={"code": "garmin_reauth", "message": "La sesión de Garmin ha caducado: vuelve a conectarla"})
        except GarminConnectTooManyRequestsError:
            raise HTTPException(429, detail={"code": "garmin_rate_limited", "message": "Garmin pide esperar un poco"})
        except GarminConnectConnectionError as e:
            log.warning("Error de conexión con Garmin: %s", type(e).__name__)
            raise HTTPException(502, detail={"code": "garmin_unavailable", "message": "No se pudo hablar con Garmin"})

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "version": __version__}

    # --- sesión de la app -------------------------------------------------------
    @app.post("/v1/auth/apple")
    def auth_apple(body: AppleBody) -> dict[str, Any]:
        try:
            ident = verify_apple(body.identityToken)
        except InvalidAppleToken:
            raise HTTPException(401, detail={"code": "apple_invalid", "message": "No se pudo verificar el inicio de sesión con Apple"})
        token, user = accounts.sign_in(ident, (body.fullName or "").strip() or None)
        return {"sessionToken": token, "user": user.public()}

    @app.post("/v1/auth/logout")
    def auth_logout(user: Me, token: Annotated[str, Depends(bearer)]) -> dict[str, str]:
        accounts.sign_out(token)
        return {"status": "signed_out"}

    @app.get("/v1/me")
    def me(user: Me) -> dict[str, Any]:
        acc = garmin.account(user.id) if user.status == "active" else None
        return {"user": user.public(), "garmin": {"connected": acc is not None, "displayName": acc["displayName"] if acc else None}}

    # --- datos de la app (copia en el servidor) ------------------------------------
    @app.get("/v1/sync")
    def sync_pull(user: Active, since: Annotated[int, Query(ge=0)] = 0) -> dict[str, Any]:
        return sync.pull(user.id, since)

    @app.post("/v1/sync")
    def sync_push(body: PushBody, user: Active) -> dict[str, Any]:
        items = []
        for it in body.items:
            if it.kind not in KINDS or not ITEM_ID_RE.match(it.id):
                raise HTTPException(422, detail={"code": "bad_item", "message": f"Elemento no válido: {it.kind}/{it.id}"})
            if not it.deleted and (it.data is None or len(json.dumps(it.data)) > MAX_ITEM_BYTES):
                raise HTTPException(422, detail={"code": "bad_item", "message": f"Datos no válidos: {it.kind}/{it.id}"})
            items.append(Item(it.kind, it.id, it.updatedAt, it.deleted, it.data))
        return sync.push(user.id, items)

    # --- administración ---------------------------------------------------------
    @app.get("/v1/admin/users")
    def admin_users(admin: Admin) -> list[dict[str, Any]]:
        return accounts.list_users()

    @app.post("/v1/admin/users/{user_id}/{action}")
    def admin_set(user_id: int, action: str, admin: Admin) -> dict[str, str]:
        status = {"approve": "active", "disable": "disabled"}.get(action)
        if status is None:
            raise HTTPException(404, detail={"code": "not_found", "message": "Acción desconocida"})
        if user_id == admin.id:
            raise HTTPException(422, detail={"code": "self", "message": "No puedes cambiar tu propia cuenta"})
        if not accounts.set_status(user_id, status):
            raise HTTPException(404, detail={"code": "not_found", "message": "Usuario no encontrado"})
        return {"status": status}

    # --- conexión con Garmin ----------------------------------------------------
    @app.post("/v1/garmin/login")
    def garmin_login(body: LoginBody, user: Active) -> dict[str, Any]:
        try:
            return garmin.start_login(user.id, body.email, body.password)
        except GarminConnectAuthenticationError:
            raise HTTPException(401, detail={"code": "garmin_bad_credentials", "message": "Correo o contraseña de Garmin incorrectos"})
        except GarminConnectTooManyRequestsError:
            raise HTTPException(429, detail={"code": "garmin_rate_limited", "message": "Garmin pide esperar antes de volver a intentarlo"})
        except GarminConnectConnectionError:
            raise HTTPException(502, detail={"code": "garmin_unavailable", "message": "No se pudo hablar con Garmin"})

    @app.post("/v1/garmin/mfa")
    def garmin_mfa(body: MfaBody, user: Active) -> dict[str, Any]:
        try:
            return garmin.finish_login(user.id, body.mfaSession, body.code.strip())
        except MfaSessionNotFound:
            raise HTTPException(410, detail={"code": "mfa_expired", "message": "El código ha caducado: vuelve a iniciar sesión"})
        except GarminConnectAuthenticationError:
            raise HTTPException(401, detail={"code": "mfa_bad_code", "message": "Código incorrecto"})

    @app.delete("/v1/garmin/session")
    def garmin_logout(user: Active) -> dict[str, str]:
        garmin.logout(user.id)
        return {"status": "disconnected"}

    # --- actividades --------------------------------------------------------------
    @app.post("/v1/garmin/activities")
    async def upload_activity(
        user: Active,
        file: Annotated[UploadFile, File()],
        externalId: Annotated[str, Form()],
    ) -> dict[str, Any]:
        if not EXTERNAL_ID_RE.match(externalId):
            raise HTTPException(422, detail={"code": "bad_external_id", "message": "externalId no válido"})
        with engine.connect() as c:
            done = c.execute(select(uploads).where(uploads.c.user_id == user.id, uploads.c.external_id == externalId)).first()
        if done:
            return {"status": "duplicate", "garminActivityId": done.garmin_activity_id, "uploadedAt": done.uploaded_at.isoformat()}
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
        now = utcnow()
        with engine.begin() as c:
            c.execute(insert(uploads).values(user_id=user.id, external_id=externalId, garmin_activity_id=activity_id, uploaded_at=now))
        return {
            "status": "uploaded" if result is not None else "duplicate",
            "garminActivityId": activity_id,
            "uploadedAt": now.isoformat(timespec="seconds"),
        }

    # --- recorridos -----------------------------------------------------------------
    @app.get("/v1/garmin/courses")
    def courses(user: Active) -> list[dict[str, Any]]:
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
    def course_gpx(course_id: int, user: Active) -> Response:
        data = garmin_call(user, lambda s: s.download_course(course_id, "gpx"))
        return Response(content=data, media_type="application/gpx+xml")

    # --- entreno del día -------------------------------------------------------------
    @app.get("/v1/garmin/workouts/scheduled")
    def scheduled(user: Active, date: Annotated[dt.date | None, Query()] = None) -> list[dict[str, Any]]:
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
