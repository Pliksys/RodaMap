"""API HTTP de MapRide (FastAPI).

Autenticación: Iniciar sesión con Apple (`/v1/auth/apple`) devuelve un token de
sesión que la app manda en `Authorization: Bearer <token>`. Los datos de la app
van bajo /v1/sync y todo lo de Garmin bajo /v1/garmin.
"""


import base64
import binascii
import datetime as dt
import json
import logging
import re
import tempfile
from pathlib import Path
from typing import Annotated, Any

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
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
from .library import Library
from .mcp import McpServer
from .oauth import OAuth, OAuthError, RateLimiter
from .oauth_pages import authorize_page, error_page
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


class FitUploadBody(BaseModel):
    externalId: str
    fitBase64: str = Field(max_length=MAX_FIT_BYTES * 4 // 3 + 8)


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
    oauth = OAuth(engine)
    mcp = McpServer(Library(engine, settings.timezone))
    limit_auth = RateLimiter(10, 60)  # intentos de código por IP y minuto
    limit_token = RateLimiter(30, 60)
    limit_register = RateLimiter(20, 3600)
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
        return upload_fit(user, externalId, await file.read(MAX_FIT_BYTES + 1))

    @app.post("/v1/garmin/activities/fit")
    def upload_activity_json(user: Active, body: FitUploadBody) -> dict[str, Any]:
        """Lo mismo, con el .fit en base64 dentro de un JSON (lo que usa la app)."""
        if not EXTERNAL_ID_RE.match(body.externalId):
            raise HTTPException(422, detail={"code": "bad_external_id", "message": "externalId no válido"})
        try:
            data = base64.b64decode(body.fitBase64, validate=True)
        except (binascii.Error, ValueError):
            raise HTTPException(422, detail={"code": "bad_fit", "message": "El archivo no es un .fit válido"})
        return upload_fit(user, body.externalId, data)

    def upload_fit(user: User, externalId: str, data: bytes) -> dict[str, Any]:
        with engine.connect() as c:
            done = c.execute(select(uploads).where(uploads.c.user_id == user.id, uploads.c.external_id == externalId)).first()
        if done:
            return {"status": "duplicate", "garminActivityId": done.garmin_activity_id, "uploadedAt": done.uploaded_at.isoformat()}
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

    # --- conector de Claude: OAuth 2.1 + MCP (lo único publicado a internet) -----------
    def client_ip(request: Request) -> str:
        return request.headers.get("cf-connecting-ip") or (request.client.host if request.client else "?")

    def base_url(request: Request) -> str:
        if settings.public_url:
            return settings.public_url
        proto = request.headers.get("x-forwarded-proto") or request.url.scheme
        host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
        return f"{proto}://{host}"

    def oauth_error(e: OAuthError) -> JSONResponse:
        return JSONResponse(e.body(), status_code=e.status, headers={"Cache-Control": "no-store"})

    def resource_metadata(request: Request) -> dict[str, Any]:
        base = base_url(request)
        return {
            "resource": f"{base}/mcp",
            "authorization_servers": [base],
            "scopes_supported": ["mapride:read"],
            "bearer_methods_supported": ["header"],
            "resource_name": "MapRide",
        }

    @app.get("/.well-known/oauth-protected-resource")
    @app.get("/.well-known/oauth-protected-resource/mcp")
    def well_known_resource(request: Request) -> dict[str, Any]:
        return resource_metadata(request)

    @app.get("/.well-known/oauth-authorization-server")
    def well_known_auth_server(request: Request) -> dict[str, Any]:
        base = base_url(request)
        return {
            "issuer": base,
            "authorization_endpoint": f"{base}/oauth/authorize",
            "token_endpoint": f"{base}/oauth/token",
            "registration_endpoint": f"{base}/oauth/register",
            "response_types_supported": ["code"],
            "grant_types_supported": ["authorization_code", "refresh_token"],
            "code_challenge_methods_supported": ["S256"],
            "token_endpoint_auth_methods_supported": ["none"],
            "scopes_supported": ["mapride:read"],
        }

    @app.post("/oauth/register", status_code=201)
    async def oauth_register(request: Request) -> Any:
        if not limit_register.allow(client_ip(request)):
            return JSONResponse({"error": "too_many_requests", "error_description": "Demasiados registros"}, status_code=429)
        try:
            meta = await request.json()
        except ValueError:
            return oauth_error(OAuthError("invalid_client_metadata", "JSON no válido"))
        if not isinstance(meta, dict):
            return oauth_error(OAuthError("invalid_client_metadata", "JSON no válido"))
        try:
            return JSONResponse(oauth.register_client(meta), status_code=201)
        except OAuthError as e:
            return oauth_error(e)

    AUTH_FIELDS = ("client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "scope", "resource")

    def check_authorize(p: dict[str, str]) -> tuple[Any, str | None]:
        """Valida la petición. Devuelve (cliente, error que se redirige) o lanza ValueError (error sin redirección)."""
        client = oauth.client(p.get("client_id", ""))
        if client is None:
            raise ValueError("Cliente desconocido: vuelve a añadir el conector en Claude.")
        if p.get("redirect_uri") not in client.redirect_uris:
            raise ValueError("La dirección de vuelta no está registrada para este cliente.")
        if p.get("response_type", "code") != "code":
            return client, "unsupported_response_type"
        if not p.get("code_challenge") or p.get("code_challenge_method") != "S256":
            return client, "invalid_request"
        return client, None

    def redirect_with(uri: str, params: dict[str, str]) -> RedirectResponse:
        from urllib.parse import urlencode

        sep = "&" if "?" in uri else "?"
        return RedirectResponse(uri + sep + urlencode({k: v for k, v in params.items() if v}), status_code=303)

    @app.get("/oauth/authorize")
    def oauth_authorize_form(request: Request) -> Response:
        p = dict(request.query_params)
        try:
            client, err = check_authorize(p)
        except ValueError as e:
            return HTMLResponse(error_page(str(e)), status_code=400)
        if err:
            return redirect_with(p["redirect_uri"], {"error": err, "state": p.get("state", "")})
        hidden = {k: p[k] for k in AUTH_FIELDS if p.get(k)}
        return HTMLResponse(authorize_page(client.name or "Claude", hidden), headers={"Cache-Control": "no-store", "X-Frame-Options": "DENY"})

    @app.post("/oauth/authorize")
    async def oauth_authorize_submit(request: Request) -> Response:
        form = await request.form()
        p = {k: str(v) for k, v in form.items() if isinstance(v, str)}
        try:
            client, err = check_authorize(p)
        except ValueError as e:
            return HTMLResponse(error_page(str(e)), status_code=400)
        if err:
            return redirect_with(p["redirect_uri"], {"error": err, "state": p.get("state", "")})
        hidden = {k: p[k] for k in AUTH_FIELDS if p.get(k)}
        headers = {"Cache-Control": "no-store", "X-Frame-Options": "DENY"}
        if not limit_auth.allow(client_ip(request)):
            return HTMLResponse(authorize_page(client.name or "Claude", hidden, "Demasiados intentos: espera un minuto."), status_code=429, headers=headers)
        user_id = oauth.use_link_code(p.get("link_code", ""))
        user = accounts.get(user_id) if user_id is not None else None
        if user is None or user.status != "active":
            return HTMLResponse(
                authorize_page(client.name or "Claude", hidden, "El código no es válido o ha caducado. Genera otro en la app."),
                status_code=400,
                headers=headers,
            )
        code = oauth.new_auth_code(client.client_id, user.id, p["redirect_uri"], p["code_challenge"])
        log.info("Claude conectado: usuario %s, cliente %s", user.id, client.client_id)
        return redirect_with(p["redirect_uri"], {"code": code, "state": p.get("state", "")})

    @app.post("/oauth/token")
    async def oauth_token(request: Request) -> Response:
        if not limit_token.allow(client_ip(request)):
            return JSONResponse({"error": "too_many_requests", "error_description": "Demasiadas peticiones"}, status_code=429)
        form = await request.form()
        f = {k: str(v) for k, v in form.items() if isinstance(v, str)}
        client_id = f.get("client_id", "")
        if oauth.client(client_id) is None:
            return oauth_error(OAuthError("invalid_client", "Cliente desconocido", 401))
        try:
            if f.get("grant_type") == "authorization_code":
                tokens = oauth.exchange_code(client_id, f.get("code", ""), f.get("redirect_uri", ""), f.get("code_verifier", ""))
            elif f.get("grant_type") == "refresh_token":
                tokens = oauth.refresh(client_id, f.get("refresh_token", ""))
            else:
                raise OAuthError("unsupported_grant_type", "grant_type no soportado")
        except OAuthError as e:
            return oauth_error(e)
        return JSONResponse(tokens, headers={"Cache-Control": "no-store"})

    def mcp_unauthorized(request: Request, description: str) -> JSONResponse:
        meta = f"{base_url(request)}/.well-known/oauth-protected-resource"
        return JSONResponse(
            {"error": "invalid_token", "error_description": description},
            status_code=401,
            headers={"WWW-Authenticate": f'Bearer resource_metadata="{meta}", error="invalid_token"'},
        )

    @app.post("/mcp")
    async def mcp_endpoint(request: Request) -> Response:
        token = (request.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        owner = oauth.verify_access(token) if token else None
        if owner is None:
            return mcp_unauthorized(request, "Hace falta autorizar el conector")
        user = accounts.get(owner.user_id)
        if user is None or user.status != "active":
            return mcp_unauthorized(request, "La cuenta de MapRide no está activa")
        try:
            msg = await request.json()
        except ValueError:
            return JSONResponse({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "JSON no válido"}}, status_code=400)
        if isinstance(msg, list):
            return JSONResponse({"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "No se admiten lotes"}}, status_code=400)
        reply = mcp.handle(user.id, msg)
        if reply is None:
            return Response(status_code=202)
        return JSONResponse(reply)

    @app.get("/mcp")
    @app.delete("/mcp")
    def mcp_no_stream() -> Response:
        # Sin estado: no hay canal de eventos del servidor ni sesiones que cerrar.
        return Response(status_code=405, headers={"Allow": "POST"})

    # --- conector de Claude desde la app ----------------------------------------------
    @app.post("/v1/claude/link-code")
    def claude_link_code(user: Active) -> dict[str, Any]:
        code, expires = oauth.new_link_code(user.id)
        return {"code": code, "expiresAt": expires.isoformat()}

    @app.get("/v1/claude/connections")
    def claude_connections(user: Active) -> dict[str, Any]:
        return {"connections": oauth.connections(user.id), "mcpUrl": f"{settings.public_url or 'https://mapride.pliksys.com'}/mcp"}

    @app.delete("/v1/claude/connections/{client_id}")
    def claude_revoke(client_id: str, user: Active) -> dict[str, Any]:
        if not oauth.revoke(user.id, client_id):
            raise HTTPException(404, detail={"code": "not_found", "message": "Conexión no encontrada"})
        return {"status": "revoked"}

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
