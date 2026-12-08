# Backend de MapRide

Puente entre la app y **Garmin Connect** (librería
[`garminconnect`](https://github.com/cyberjunky/python-garminconnect)):

- **Iniciar sesión con Apple** en la app: el servidor verifica el token con las claves
  públicas de Apple y da a la app su propia sesión.
  - El **primer usuario** queda activo y como administrador.
  - Los siguientes quedan **pendientes** hasta que un administrador los apruebe.
- **Conectar la cuenta de Garmin** una vez (correo y contraseña; código de
  verificación si Garmin lo pide). La contraseña **no se guarda**: solo los tokens de
  sesión, **cifrados** (AES-256-GCM) en la base de datos.
- **Subir actividades** (`.fit`) a Garmin, sin duplicados.
- **Recorridos** de Garmin (lista y GPX) para importarlos como rutas.
- **Entreno del día** del calendario de Garmin, en el formato de MapRide.
- **Copia de los datos de la app** (actividades, rutas importadas, entrenos, ajustes,
  favoritas), para recuperarlos al reinstalar o cambiar de móvil.

Datos en **PostgreSQL** (usuarios, sesiones, cuenta de Garmin cifrada, subidas y los
datos de la app comprimidos con gzip). Las
sesiones se guardan por su hash.

## API

Todas las rutas (salvo `/health` y `/v1/auth/apple`) piden `Authorization: Bearer <sesión>`.
Las de Garmin exigen además un usuario **activo** (aprobado).

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/health` | Estado y versión |
| POST | `/v1/auth/apple` | `{identityToken, fullName?}` (de Iniciar sesión con Apple) → `{sessionToken, user}` |
| POST | `/v1/auth/logout` | Cierra la sesión |
| GET | `/v1/me` | Usuario (estado, admin) y si Garmin está conectado |
| GET | `/v1/admin/users` | (admin) Usuarios |
| POST | `/v1/admin/users/{id}/approve` · `/disable` | (admin) Aprobar o desactivar |
| GET | `/v1/sync?since=<cursor>` | Cambios de los datos de la app desde `cursor` → `{items, cursor, more}` |
| POST | `/v1/sync` | `{items: [{kind, id, updatedAt, deleted, data}]}` (actividad, ruta, entreno, ajuste, favorita); gana el `updatedAt` más reciente |
| POST | `/v1/garmin/login` | `{email, password}` → `connected` o `mfa_required` + `mfaSession` |
| POST | `/v1/garmin/mfa` | `{mfaSession, code}` → `connected` |
| DELETE | `/v1/garmin/session` | Desconectar Garmin (borra los tokens) |
| POST | `/v1/garmin/activities` | Multipart `file` (.fit) + `externalId` → `uploaded` / `duplicate` |
| GET | `/v1/garmin/courses` | Recorridos del usuario |
| GET | `/v1/garmin/courses/{id}/gpx` | GPX de un recorrido |
| GET | `/v1/garmin/workouts/scheduled?date=AAAA-MM-DD` | Entrenos de ciclismo del calendario ese día |

| POST | `/v1/claude/link-code` | Código de 6 cifras (5 min, un solo uso) para autorizar el conector de Claude |
| GET | `/v1/claude/connections` | Conexiones de Claude activas (y la URL del MCP) |
| DELETE | `/v1/claude/connections/{clientId}` | Revoca una conexión (borra sus tokens) |

Errores: `{"detail": {"code": "...", "message": "..."}}`. Cuenta: `unauthorized`,
`apple_invalid`, `pending_approval`, `disabled`, `forbidden`. Garmin:
`garmin_not_connected`, `garmin_reauth` (volver a conectar), `garmin_bad_credentials`,
`mfa_bad_code`, `mfa_expired`, `garmin_rate_limited`, `garmin_unavailable`.

## Conector de Claude (MCP)

Lo único publicado a internet (por Cloudflare; el resto de la API es solo interna):

| Ruta | Qué hace |
|---|---|
| `GET /.well-known/oauth-protected-resource` | Metadata del recurso (RFC 9728). `/mcp` sin token responde 401 con `WWW-Authenticate: Bearer resource_metadata=…` |
| `GET /.well-known/oauth-authorization-server` | Metadata del servidor OAuth (RFC 8414) |
| `POST /oauth/register` | Registro dinámico de clientes públicos (RFC 7591); `redirect_uri` https o http en localhost |
| `GET/POST /oauth/authorize` | Página donde se escribe el código de 6 cifras de la app (Perfil → Conectar con Claude) |
| `POST /oauth/token` | `authorization_code` con PKCE S256 y `refresh_token` (rota en cada uso) |
| `POST /mcp` | MCP (Streamable HTTP sin estado, respuestas JSON) |

- Token de acceso `mrt_…` de 1 hora y de refresco `mrr_…` de 90 días; en la base de datos solo su hash.
- Límites por IP (`cf-connecting-ip`): 10 intentos de código por minuto, 30 peticiones de token por minuto y 20 registros por hora.
- Herramientas (todas de solo lectura, sobre los datos que la app sincroniza): `get_profile`,
  `list_activities`, `get_activity` (bloques del entreno con cumplimiento, zonas, serie reducida),
  `get_power_curve`, `list_routes`, `get_route` (subidas y perfil), `list_workouts`, `get_workout`.
  Las rutas y entrenos del catálogo de la app no se sincronizan, así que no aparecen.

Para conectarlo: claude.ai → Ajustes → Conectores → Añadir conector personalizado →
`https://mapride.pliksys.com/mcp`.

## Configuración

| Variable | Defecto | |
|---|---|---|
| `MAPRIDE_DATABASE_URL` | — | PostgreSQL (`postgresql://…`, p. ej. el `uri` del Secret de CloudNativePG) |
| `MAPRIDE_ENCRYPTION_SECRET` | — | **Secreto** (≥ 32 caracteres) del que se deriva la clave de cifrado de los tokens de Garmin. Si se pierde, hay que volver a conectar Garmin. |
| `MAPRIDE_APPLE_AUDIENCE` | `com.pliksys.mapride` | Bundle id de la app (audiencia del token de Apple) |
| `MAPRIDE_SESSION_DAYS` | `180` | Días sin usar la app tras los que caduca la sesión |
| `MAPRIDE_PUBLIC_URL` | (de la petición) | URL pública que se anuncia en la metadata OAuth, p. ej. `https://mapride.pliksys.com` |
| `MAPRIDE_TIMEZONE` | `Europe/Madrid` | Zona horaria de las fechas que ve Claude |

Puerto 8080. Una sola réplica (las sesiones de verificación en dos pasos de Garmin
están en memoria). Las tablas se crean solas al arrancar.

## Desarrollo

```bash
cd backend
python -m venv .venv && .venv/bin/pip install -e '.[dev]'
.venv/bin/pytest                        # tests (SQLite, Garmin y Apple simulados)
MAPRIDE_DATABASE_URL=sqlite:///dev.db MAPRIDE_ENCRYPTION_SECRET="$(openssl rand -hex 32)" .venv/bin/python -m mapride_backend
# tests contra PostgreSQL: MAPRIDE_TEST_DATABASE_URL=postgresql://usuario:clave@localhost/db .venv/bin/pytest
```

La imagen la publica la CI (`.github/workflows/backend.yml`) en
`ghcr.io/pliksys/mapride-backend:<versión de pyproject.toml>` (linux/amd64). Para
publicar una versión nueva, sube `version` en `pyproject.toml` y en
`mapride_backend/__init__.py`.
