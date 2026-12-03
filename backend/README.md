# Backend de MapRide

Puente entre la app y **Garmin Connect** (librería
[`garminconnect`](https://github.com/cyberjunky/python-garminconnect)):

- **Conectar la cuenta de Garmin** una vez desde la app (correo y contraseña; si la
  cuenta tiene verificación en dos pasos, se pide el código). La contraseña **no se
  guarda**: solo los tokens de sesión, en el volumen de datos.
- **Subir actividades** (`.fit`) a Garmin, sin duplicados.
- **Recorridos** de Garmin (lista y GPX) para importarlos como rutas.
- **Entreno del día** del calendario de Garmin, convertido al formato de MapRide.

Varios usuarios: cada uno con su token de acceso y su propia cuenta de Garmin.

## API

Todas las rutas (salvo `/health`) piden `Authorization: Bearer <token>`.

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/health` | Estado y versión |
| GET | `/v1/me` | Usuario y si Garmin está conectado |
| POST | `/v1/garmin/login` | `{email, password}` → `connected` o `mfa_required` + `mfaSession` |
| POST | `/v1/garmin/mfa` | `{mfaSession, code}` → `connected` |
| DELETE | `/v1/garmin/session` | Desconectar Garmin (borra los tokens) |
| POST | `/v1/garmin/activities` | Multipart `file` (.fit) + `externalId` → `uploaded` / `duplicate` |
| GET | `/v1/garmin/courses` | Recorridos del usuario |
| GET | `/v1/garmin/courses/{id}/gpx` | GPX de un recorrido |
| GET | `/v1/garmin/workouts/scheduled?date=AAAA-MM-DD` | Entrenos de ciclismo del calendario ese día |

Errores: `{"detail": {"code": "...", "message": "..."}}`. Códigos de Garmin:
`garmin_not_connected`, `garmin_reauth` (volver a conectar), `garmin_bad_credentials`,
`mfa_bad_code`, `mfa_expired`, `garmin_rate_limited`, `garmin_unavailable`.

## Configuración

| Variable | Defecto | |
|---|---|---|
| `MAPRIDE_USERS` | — | `nombre:token` por usuario, uno por línea o separados por comas (token de ≥ 24 caracteres, p. ej. `openssl rand -hex 32`). **Secreto**: viene del gestor de secretos del clúster, nunca de git. |
| `MAPRIDE_DATA_DIR` | `/data` | Volumen persistente: `users/<nombre>/garmin/` (tokens) y `uploads.json` |

Puerto 8080. Una sola réplica (las sesiones de verificación en dos pasos están en memoria).

## Desarrollo

```bash
cd backend
python -m venv .venv && .venv/bin/pip install -e '.[dev]'
.venv/bin/pytest                        # tests con un Garmin simulado
MAPRIDE_USERS="yo:$(openssl rand -hex 32)" MAPRIDE_DATA_DIR=./data .venv/bin/python -m mapride_backend
```

La imagen la publica la CI (`.github/workflows/backend.yml`) en
`ghcr.io/pliksys/mapride-backend:<versión de pyproject.toml>` (linux/amd64). Para
publicar una versión nueva, sube `version` en `pyproject.toml` y en
`mapride_backend/__init__.py`.
