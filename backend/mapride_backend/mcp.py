"""Servidor MCP de MapRide (Streamable HTTP sin estado, respuestas JSON).

Solo lectura: rutas, entrenos, actividades y perfil del ciclista que la app ha
sincronizado con el servidor. Cada petición llega con un token OAuth (ver
`oauth.py`) y todo se filtra por su usuario.

Implementa lo justo del protocolo: `initialize`, `ping`, `tools/list` y
`tools/call`; las notificaciones se aceptan con 202.
"""

from __future__ import annotations

import json
import logging
from collections.abc import Callable
from typing import Any

from . import __version__
from .library import Library, NotFound

log = logging.getLogger("mapride.mcp")

PROTOCOL_VERSIONS = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")

INSTRUCTIONS = (
    "MapRide es la app de rodillo del ciclista (rutas en el mapa con simulación de pendiente y "
    "entrenos estructurados en ERG). Estas herramientas leen sus datos: actividades hechas en el "
    "rodillo, rutas importadas, entrenos propios y su perfil (FTP, peso, FC). Fechas en su zona "
    "horaria. Para analizar una sesión: list_activities y luego get_activity. Los entrenos se "
    "planifican en Trainiq, no aquí."
)

DATE = {"type": "string", "pattern": r"^\d{4}-\d{2}-\d{2}$"}
READ_ONLY = {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False}


def _tool(name: str, title: str, description: str, properties: dict[str, Any] | None = None, required: list[str] | None = None) -> dict[str, Any]:
    schema: dict[str, Any] = {"type": "object", "properties": properties or {}, "additionalProperties": False}
    if required:
        schema["required"] = required
    return {"name": name, "title": title, "description": description, "inputSchema": schema, "annotations": {"title": title, **READ_ONLY}}


TOOLS = [
    _tool(
        "get_profile",
        "Perfil del ciclista",
        "Perfil del ciclista en MapRide: FTP, peso, W/kg, FC máxima y en reposo, ajustes del rodillo, "
        "totales (actividades, km, horas) y récords de potencia (5 s, 1, 5, 20 y 60 min). Incluye la fecha de hoy.",
    ),
    _tool(
        "list_activities",
        "Actividades",
        "Actividades hechas en el rodillo con MapRide, de la más reciente a la más antigua: fecha, ruta o entreno, "
        "duración, distancia, desnivel, potencia media/normalizada/máxima, TSS, IF, FC, cadencia, mejores potencias "
        "y si se subió a Garmin.",
        {
            "from_date": {**DATE, "description": "Desde (YYYY-MM-DD), incluido."},
            "to_date": {**DATE, "description": "Hasta (YYYY-MM-DD), incluido."},
            "limit": {"type": "integer", "minimum": 1, "maximum": 200, "default": 20},
        },
    ),
    _tool(
        "get_activity",
        "Detalle de una actividad",
        "Una actividad completa: resumen, vueltas (rutas en circuito), tiempo en zonas de potencia, bloques del "
        "entreno con objetivo y cumplimiento (si fue un entreno estructurado propio) y la serie reducida de "
        "potencia, FC, cadencia, velocidad, pendiente y altitud.",
        {
            "activity_id": {"type": "string", "description": "id de list_activities."},
            "points": {"type": "integer", "minimum": 20, "maximum": 2000, "default": 300, "description": "Puntos de la serie."},
        },
        ["activity_id"],
    ),
    _tool(
        "get_power_curve",
        "Curva de potencia",
        "Mejores potencias (5 s, 1, 5, 20 y 60 min) de los últimos N días, con la fecha y la actividad de cada una, "
        "junto a los récords absolutos.",
        {"days": {"type": "integer", "minimum": 1, "maximum": 3650, "default": 90}},
    ),
    _tool(
        "list_routes",
        "Rutas",
        "Rutas importadas en MapRide: distancia, desnivel, altitud y pendiente máximas, región y favoritas.",
    ),
    _tool(
        "get_route",
        "Detalle de una ruta",
        "Una ruta: distancia, desnivel, altitudes, subidas detectadas (inicio, longitud, desnivel, pendiente media) "
        "y el perfil de altitud y pendiente.",
        {
            "route_id": {"type": "string", "description": "id de list_routes."},
            "points": {"type": "integer", "minimum": 20, "maximum": 1000, "default": 150},
        },
        ["route_id"],
    ),
    _tool(
        "list_workouts",
        "Entrenos",
        "Entrenos estructurados propios en MapRide (creados en la app o importados): nombre, categoría y duración.",
    ),
    _tool(
        "get_workout",
        "Detalle de un entreno",
        "Los bloques de un entreno: duración, objetivo (% de FTP o vatios, y los vatios con el FTP actual), "
        "intensidad, cadencia y repeticiones.",
        {"workout_id": {"type": "string", "description": "id de list_workouts."}},
        ["workout_id"],
    ),
]


class ToolError(Exception):
    pass


def _int(args: dict[str, Any], key: str, default: int, lo: int, hi: int) -> int:
    v = args.get(key, default)
    if not isinstance(v, int) or isinstance(v, bool):
        raise ToolError(f"{key} tiene que ser un número entero")
    return max(lo, min(hi, v))


def _str(args: dict[str, Any], key: str, required: bool = False) -> str | None:
    v = args.get(key)
    if v is None and not required:
        return None
    if not isinstance(v, str) or not v.strip():
        raise ToolError(f"Falta {key}")
    return v.strip()


class McpServer:
    def __init__(self, library: Library) -> None:
        self.lib = library
        self.handlers: dict[str, Callable[[int, dict[str, Any]], Any]] = {
            "get_profile": lambda u, a: self.lib.profile(u),
            "list_activities": lambda u, a: self.lib.list_activities(
                u, _str(a, "from_date"), _str(a, "to_date"), _int(a, "limit", 20, 1, 200)
            ),
            "get_activity": lambda u, a: self.lib.get_activity(u, _str(a, "activity_id", True) or "", _int(a, "points", 300, 20, 2000)),
            "get_power_curve": lambda u, a: self.lib.power_curve(u, _int(a, "days", 90, 1, 3650)),
            "list_routes": lambda u, a: self.lib.list_routes(u),
            "get_route": lambda u, a: self.lib.get_route(u, _str(a, "route_id", True) or "", _int(a, "points", 150, 20, 1000)),
            "list_workouts": lambda u, a: self.lib.list_workouts(u),
            "get_workout": lambda u, a: self.lib.get_workout(u, _str(a, "workout_id", True) or ""),
        }

    def handle(self, user_id: int, msg: Any) -> dict[str, Any] | None:
        """Atiende un mensaje JSON-RPC. None si es una notificación (sin respuesta)."""
        if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0" or not isinstance(msg.get("method"), str):
            return _error(None, -32600, "Petición JSON-RPC no válida")
        mid = msg.get("id")
        if "id" not in msg:
            return None  # notificación (notifications/initialized, cancelled…)
        method = msg["method"]
        params = msg.get("params") or {}
        if method == "initialize":
            requested = params.get("protocolVersion") if isinstance(params, dict) else None
            version = requested if requested in PROTOCOL_VERSIONS else PROTOCOL_VERSIONS[0]
            return _result(
                mid,
                {
                    "protocolVersion": version,
                    "capabilities": {"tools": {"listChanged": False}},
                    "serverInfo": {"name": "mapride", "title": "MapRide", "version": __version__},
                    "instructions": INSTRUCTIONS,
                },
            )
        if method == "ping":
            return _result(mid, {})
        if method == "tools/list":
            return _result(mid, {"tools": TOOLS})
        if method == "tools/call":
            if not isinstance(params, dict) or not isinstance(params.get("name"), str):
                return _error(mid, -32602, "Falta el nombre de la herramienta")
            handler = self.handlers.get(params["name"])
            if handler is None:
                return _error(mid, -32602, f"Herramienta desconocida: {params['name']}")
            args = params.get("arguments") or {}
            if not isinstance(args, dict):
                return _error(mid, -32602, "arguments tiene que ser un objeto")
            try:
                data = handler(user_id, args)
            except (ToolError, NotFound) as e:
                return _result(mid, {"content": [{"type": "text", "text": str(e)}], "isError": True})
            except Exception:  # noqa: BLE001 - nunca filtrar detalles internos
                log.exception("Error en la herramienta %s", params["name"])
                return _result(mid, {"content": [{"type": "text", "text": "Error interno al leer los datos"}], "isError": True})
            text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
            return _result(mid, {"content": [{"type": "text", "text": text}], "structuredContent": data})
        return _error(mid, -32601, f"Método no soportado: {method}")


def _result(mid: Any, result: dict[str, Any]) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": mid, "result": result}


def _error(mid: Any, code: int, message: str) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": mid, "error": {"code": code, "message": message}}
