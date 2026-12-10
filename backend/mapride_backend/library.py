"""Lectura de los datos sincronizados de la app para el MCP (solo lectura).

La app sube cada fila de su base de datos tal cual (`sync_items`, JSON comprimido):
actividades con su serie a 1 Hz, rutas importadas con el perfil procesado, entrenos
creados o importados y los ajustes. Aquí se convierten en respuestas compactas y en
unidades legibles para Claude (km, %, W, ppm, fechas locales).

Las rutas y los entrenos que vienen con la app (catálogo) no se sincronizan: no
aparecen aquí, aunque las actividades hechas con ellos sí (con su nombre).
"""

from __future__ import annotations

import datetime as dt
import gzip
import json
import math
import threading
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.engine import Engine

from .db import sync_items

RECORD_WINDOWS = {5: "5s", 60: "1min", 300: "5min", 1200: "20min", 3600: "60min"}


class NotFound(LookupError):
    pass


def _split(s: dict[str, Any]) -> int:
    """Vuelta de una muestra: la automática por distancia (`split`) o la del circuito (`lap`)."""
    return int(s.get("split") or s.get("lap") or 1)


def _loads(value: Any) -> Any:
    """Columnas JSON guardadas como texto en la app."""
    if isinstance(value, str):
        try:
            return json.loads(value)
        except ValueError:
            return None
    return value


def _r(x: Any, nd: int = 0) -> Any:
    if x is None or (isinstance(x, float) and not math.isfinite(x)):
        return None
    v = round(float(x), nd)
    return int(v) if nd == 0 else v


def _mean(xs: list[float]) -> float | None:
    return sum(xs) / len(xs) if xs else None


class Library:
    def __init__(self, engine: Engine, timezone: str = "Europe/Madrid") -> None:
        self.engine = engine
        self.tz = ZoneInfo(timezone)
        # Resúmenes de actividades ya leídas: (usuario, id) -> (rev, resumen). Evita
        # descomprimir todas las series a 1 Hz en cada listado.
        self._summaries: dict[tuple[int, str], tuple[int, dict[str, Any]]] = {}
        self._lock = threading.Lock()

    # --- acceso básico ----------------------------------------------------------------
    def _rows(self, user_id: int, kind: str) -> list[Any]:
        with self.engine.connect() as c:
            return c.execute(
                select(sync_items.c.item_id, sync_items.c.rev, sync_items.c.data).where(
                    sync_items.c.user_id == user_id, sync_items.c.kind == kind, sync_items.c.deleted.is_(False)
                )
            ).all()

    def _item(self, user_id: int, kind: str, item_id: str) -> dict[str, Any]:
        with self.engine.connect() as c:
            row = c.execute(
                select(sync_items.c.data).where(
                    sync_items.c.user_id == user_id,
                    sync_items.c.kind == kind,
                    sync_items.c.item_id == item_id,
                    sync_items.c.deleted.is_(False),
                )
            ).first()
        if row is None or row.data is None:
            raise NotFound(f"No existe {kind} con id {item_id}")
        return json.loads(gzip.decompress(row.data))

    @staticmethod
    def _decode(data: bytes | None) -> dict[str, Any] | None:
        return json.loads(gzip.decompress(data)) if data else None

    def settings(self, user_id: int) -> dict[str, Any]:
        try:
            raw = self._item(user_id, "setting", "appSettings")
        except NotFound:
            return {}
        return _loads(raw.get("value")) or {}

    def ftp(self, user_id: int) -> float | None:
        v = self.settings(user_id).get("ftpW")
        return float(v) if isinstance(v, (int, float)) and v > 0 else None

    def local(self, ms: float | None) -> str | None:
        if ms is None:
            return None
        return dt.datetime.fromtimestamp(ms / 1000, self.tz).isoformat(timespec="seconds")

    def today(self) -> str:
        return dt.datetime.now(self.tz).date().isoformat()

    def _day(self, ms: float) -> str:
        return dt.datetime.fromtimestamp(ms / 1000, self.tz).date().isoformat()

    # --- perfil -------------------------------------------------------------------------
    def profile(self, user_id: int) -> dict[str, Any]:
        s = self.settings(user_id)
        acts = self._activity_summaries(user_id)
        records = self._records(acts)
        return {
            "hoy": self.today(),
            "zona_horaria": str(self.tz),
            "ciclista": {
                "nombre": s.get("riderName") or None,
                "ftp_w": s.get("ftpW"),
                "peso_kg": s.get("riderMassKg"),
                "peso_bici_kg": s.get("bikeMassKg"),
                "w_kg": _r(s["ftpW"] / s["riderMassKg"], 2) if s.get("ftpW") and s.get("riderMassKg") else None,
                "fc_maxima_ppm": s.get("maxHr"),
                "fc_reposo_ppm": s.get("restHr"),
                "metodo_zonas_fc": s.get("hrZoneMethod"),
            },
            "rodillo": {
                "dificultad_simulacion_pct": s.get("trainerDifficultyPct"),
                "aplicar_bajadas": s.get("trainerApplyDescents"),
            },
            "totales": {
                "actividades": len(acts),
                "rutas_importadas": len(self._rows(user_id, "route")),
                "entrenos_propios": len(self._rows(user_id, "workout")),
                "km": _r(sum(a["distancia_km"] or 0 for a in acts), 1),
                "horas": _r(sum(a["duracion_min"] or 0 for a in acts) / 60, 1),
            },
            "records_potencia_w": records,
            "nota": "Datos de los ajustes de la app MapRide (rodillo). El IF y el TSS de cada actividad se calcularon con el FTP de ese momento.",
        }

    @staticmethod
    def _records(acts: list[dict[str, Any]]) -> dict[str, Any]:
        out: dict[str, Any] = {}
        for label in RECORD_WINDOWS.values():
            best = max((a for a in acts if (a.get("mejores_w") or {}).get(label)), key=lambda a: a["mejores_w"][label], default=None)
            if best:
                out[label] = {"w": best["mejores_w"][label], "fecha": best["fecha"][:10], "actividad_id": best["id"]}
        return out

    # --- actividades ----------------------------------------------------------------------
    def _summary(self, a: dict[str, Any]) -> dict[str, Any]:
        bests = _loads(a.get("bests")) or {}
        np_w = a.get("np_w")
        elapsed = a.get("elapsed_s") or 0
        tss = a.get("tss")
        # IF a partir del TSS guardado (calculado con el FTP de entonces): TSS = h·IF²·100.
        intensity = math.sqrt(tss / (elapsed / 3600) / 100) if tss and elapsed > 0 else None
        speed = a.get("avg_speed_ms")
        return {
            "id": a["id"],
            "fecha": self.local(a.get("started_at")),
            "nombre": a.get("route_name"),
            "tipo": "entreno" if a.get("workout_id") else ("ruta" if a.get("route_id") else "libre"),
            "entreno": a.get("workout_name"),
            "ruta_id": a.get("route_id"),
            "duracion_min": _r(elapsed / 60, 1),
            "distancia_km": _r((a.get("distance_m") or 0) / 1000, 2),
            "desnivel_m": _r(a.get("ascent_m")),
            "potencia_media_w": _r(a.get("avg_power_w")),
            "potencia_normalizada_w": _r(np_w),
            "potencia_maxima_w": _r(a.get("max_power_w")),
            "tss": _r(tss),
            "if": _r(intensity, 2),
            "fc_media_ppm": _r(a.get("avg_hr")),
            "fc_maxima_ppm": _r(a.get("max_hr")),
            "cadencia_media_rpm": _r(a.get("avg_cadence")),
            "velocidad_media_kmh": _r(speed * 3.6, 1) if speed else None,
            "mejores_w": {RECORD_WINDOWS[int(k)]: v for k, v in bests.items() if str(k).isdigit() and int(k) in RECORD_WINDOWS},
            "garmin": a.get("garmin_status"),
            **({"garmin_error": a.get("garmin_error")} if a.get("garmin_status") == "error" and a.get("garmin_error") else {}),
            "_ms": a.get("started_at") or 0,
        }

    def _activity_summaries(self, user_id: int) -> list[dict[str, Any]]:
        rows = self._rows(user_id, "activity")
        out = []
        for r in rows:
            key = (user_id, r.item_id)
            with self._lock:
                cached = self._summaries.get(key)
            if cached and cached[0] == r.rev:
                out.append(cached[1])
                continue
            a = self._decode(r.data)
            if not a:
                continue
            s = self._summary(a)
            with self._lock:
                self._summaries[key] = (r.rev, s)
            out.append(s)
        out.sort(key=lambda s: s["_ms"], reverse=True)
        return out

    def list_activities(self, user_id: int, from_date: str | None, to_date: str | None, limit: int) -> dict[str, Any]:
        acts = self._activity_summaries(user_id)
        if from_date:
            acts = [a for a in acts if a["fecha"] and a["fecha"][:10] >= from_date]
        if to_date:
            acts = [a for a in acts if a["fecha"] and a["fecha"][:10] <= to_date]
        total = len(acts)
        acts = acts[:limit]
        return {
            "total": total,
            "mostradas": len(acts),
            "actividades": [{k: v for k, v in a.items() if not k.startswith("_")} for a in acts],
        }

    def get_activity(self, user_id: int, activity_id: str, points: int) -> dict[str, Any]:
        a = self._item(user_id, "activity", activity_id)
        summary = {k: v for k, v in self._summary(a).items() if not k.startswith("_")}
        samples = _loads(a.get("samples")) or []
        out: dict[str, Any] = {"resumen": summary}
        if samples:
            out["vueltas"] = self._laps(samples) if len({_split(s) for s in samples}) > 1 else None
            out["zonas_potencia"] = self._power_zones(samples, self.ftp(user_id))
            if a.get("workout_id"):
                out["bloques"] = self._workout_blocks(user_id, a["workout_id"], samples)
            out["serie"] = self._series(samples, points)
        else:
            out["serie"] = None
        return out

    @staticmethod
    def _stats(chunk: list[dict[str, Any]]) -> dict[str, Any]:
        pw = [s["powerW"] for s in chunk if s.get("powerW") is not None]
        hr = [s["heartRateBpm"] for s in chunk if s.get("heartRateBpm")]
        cad = [s["cadenceRpm"] for s in chunk if s.get("cadenceRpm")]
        return {
            "potencia_media_w": _r(_mean(pw)),
            "potencia_maxima_w": _r(max(pw)) if pw else None,
            "fc_media_ppm": _r(_mean(hr)),
            "fc_maxima_ppm": _r(max(hr)) if hr else None,
            "cadencia_media_rpm": _r(_mean(cad)),
        }

    def _laps(self, samples: list[dict[str, Any]]) -> list[dict[str, Any]]:
        laps: dict[int, list[dict[str, Any]]] = {}
        for s in samples:
            laps.setdefault(_split(s), []).append(s)
        out = []
        prev: dict[str, Any] | None = None
        for n, chunk in sorted(laps.items()):
            # Cada vuelta empieza donde terminó la anterior (como en el .fit).
            first = prev or chunk[0]
            prev = chunk[-1]
            t0, t1 = first.get("elapsedS", 0), chunk[-1].get("elapsedS", 0)
            d0, d1 = first.get("distanceM", 0), chunk[-1].get("distanceM", 0)
            out.append({"vuelta": n, "duracion_min": _r((t1 - t0) / 60, 1), "distancia_km": _r((d1 - d0) / 1000, 2), **self._stats(chunk)})
        return out

    @staticmethod
    def _power_zones(samples: list[dict[str, Any]], ftp: float | None) -> dict[str, Any] | None:
        """Tiempo en zonas de Coggan (Z1 < 55 %, Z2 < 75, Z3 < 90, Z4 < 105, Z5 < 120, Z6 < 150, Z7)."""
        if not ftp:
            return None
        bounds = [0.55, 0.75, 0.90, 1.05, 1.20, 1.50]
        secs = [0] * 7
        for s in samples:
            p = s.get("powerW")
            if p is None:
                continue
            z = next((i for i, b in enumerate(bounds) if p < b * ftp), 6)
            secs[z] += 1
        total = sum(secs)
        if not total:
            return None
        return {
            "ftp_w": _r(ftp),
            "minutos": {f"Z{i + 1}": _r(v / 60, 1) for i, v in enumerate(secs)},
            "porcentaje": {f"Z{i + 1}": _r(100 * v / total) for i, v in enumerate(secs)},
        }

    def _workout_blocks(self, user_id: int, workout_id: str, samples: list[dict[str, Any]]) -> list[dict[str, Any]] | str:
        try:
            w = self._item(user_id, "workout", workout_id)
        except NotFound:
            return "El entreno es del catálogo de la app (o se borró): no hay detalle de los bloques en el servidor."
        steps = _loads(w.get("steps")) or []
        ftp = self.ftp(user_id)
        out = []
        t = 0.0
        for i, st in enumerate(steps):
            dur = float(st.get("durationS") or 0)
            chunk = [s for s in samples if t <= s.get("elapsedS", 0) < t + dur]
            t += dur
            if not chunk:
                break
            target = self._target(st.get("target") or {}, ftp)
            stats = self._stats(chunk)
            avg = stats["potencia_media_w"]
            out.append(
                {
                    "bloque": i + 1,
                    "nombre": st.get("label"),
                    "duracion_s": _r(dur),
                    "objetivo": target,
                    **stats,
                    "cumplimiento_pct": _r(100 * avg / target["w_medio"]) if avg is not None and target.get("w_medio") else None,
                }
            )
        return out

    @staticmethod
    def _target(tg: dict[str, Any], ftp: float | None) -> dict[str, Any]:
        kind = tg.get("kind")
        if kind == "free" or kind is None:
            return {"tipo": "libre"}
        start, end = float(tg.get("start", 0)), float(tg.get("end", tg.get("start", 0)))
        if kind == "ftp":
            res: dict[str, Any] = {"tipo": "%FTP", "inicio_pct": _r(start * 100), "fin_pct": _r(end * 100)}
            if ftp:
                res["w_medio"] = _r((start + end) / 2 * ftp)
            return res
        return {"tipo": "vatios", "inicio_w": _r(start), "fin_w": _r(end), "w_medio": _r((start + end) / 2)}

    @staticmethod
    def _series(samples: list[dict[str, Any]], points: int) -> dict[str, Any]:
        n = len(samples)
        step = max(1, math.ceil(n / points))
        # Registro del rodillo (desde la app 0.9): pendiente o vatios que aceptó.
        with_trainer = any(isinstance(s.get("trainer"), dict) for s in samples)
        rows = []
        for i in range(0, n, step):
            chunk = samples[i : i + step]
            pw = [s["powerW"] for s in chunk if s.get("powerW") is not None]
            hr = [s["heartRateBpm"] for s in chunk if s.get("heartRateBpm")]
            cad = [s["cadenceRpm"] for s in chunk if s.get("cadenceRpm")]
            last = chunk[-1]
            row = [
                _r(chunk[0].get("elapsedS")),
                _r(_mean(pw)),
                _r(_mean(hr)),
                _r(_mean(cad)),
                _r((last.get("speedMs") or 0) * 3.6, 1),
                _r((last.get("grade") or 0) * 100, 1),
                _r(last.get("eleM")),
                _r((last.get("distanceM") or 0) / 1000, 2),
            ]
            if with_trainer:
                t = last.get("trainer") if isinstance(last.get("trainer"), dict) else {}
                row += [
                    t.get("mode"),
                    _r(t["grade"] * 100, 2) if isinstance(t.get("grade"), (int, float)) else None,
                    t.get("targetW"),
                    t.get("rejected"),
                ]
            rows.append(row)
        cols = ["t_s", "potencia_w", "fc_ppm", "cadencia_rpm", "velocidad_kmh", "pendiente_pct", "altitud_m", "distancia_km"]
        out: dict[str, Any] = {"segundos_por_punto": step, "columnas": cols, "filas": rows}
        if with_trainer:
            cols += ["rodillo_modo", "rodillo_pendiente_pct", "rodillo_erg_w", "rodillo_rechazos"]
            out["nota_rodillo"] = (
                "rodillo_*: lo último que el rodillo aceptó (pendiente ya con la dificultad aplicada, o vatios en ERG) "
                "y las órdenes que ha rechazado en total."
            )
        return out

    def power_curve(self, user_id: int, days: int | None) -> dict[str, Any]:
        acts = self._activity_summaries(user_id)
        if days:
            since = (dt.datetime.now(self.tz) - dt.timedelta(days=days)).date().isoformat()
            period = [a for a in acts if a["fecha"] and a["fecha"][:10] >= since]
        else:
            period = acts
        return {
            "periodo": f"últimos {days} días" if days else "todo el historial",
            "actividades": len(period),
            "mejores_w": self._records(period),
            "records_absolutos_w": self._records(acts),
        }

    # --- rutas -----------------------------------------------------------------------------
    def list_routes(self, user_id: int) -> dict[str, Any]:
        out = []
        for r in self._rows(user_id, "route"):
            d = self._decode(r.data)
            if not d:
                continue
            out.append(
                {
                    "id": d["id"],
                    "nombre": d.get("name"),
                    "region": d.get("region"),
                    "categoria": d.get("category"),
                    "distancia_km": _r((d.get("distance_m") or 0) / 1000, 1),
                    "desnivel_m": _r(d.get("ascent_m")),
                    "altitud_maxima_m": _r(d.get("max_ele_m")),
                    "pendiente_maxima_pct": _r((d.get("max_grade") or 0) * 100, 1) if d.get("max_grade") is not None else None,
                    "favorita": bool(d.get("favorite")),
                    "importada": self.local(d.get("created_at")),
                }
            )
        out.sort(key=lambda x: x["importada"] or "", reverse=True)
        return {
            "rutas": out,
            "nota": "Solo las rutas importadas (GPX, Garmin…). Las rutas que vienen con la app no se guardan en el servidor.",
        }

    def get_route(self, user_id: int, route_id: str, points: int) -> dict[str, Any]:
        d = self._item(user_id, "route", route_id)
        pr = _loads(d.get("data")) or {}
        dist, ele, grade = pr.get("dist") or [], pr.get("ele") or [], pr.get("grade") or []
        out: dict[str, Any] = {
            "id": d["id"],
            "nombre": d.get("name"),
            "descripcion": d.get("description"),
            "region": d.get("region"),
            "distancia_km": _r((pr.get("totalDistanceM") or d.get("distance_m") or 0) / 1000, 2),
            "desnivel_positivo_m": _r(pr.get("totalAscentM") or d.get("ascent_m")),
            "desnivel_negativo_m": _r(pr.get("totalDescentM")),
            "altitud_min_m": _r(pr.get("minEleM")),
            "altitud_max_m": _r(pr.get("maxEleM")),
            "tiene_altitud": pr.get("hasElevation"),
        }
        if dist and ele:
            out["subidas"] = self._climbs(dist, ele)
            n = len(dist)
            step = max(1, math.ceil(n / points))
            out["perfil"] = {
                "columnas": ["km", "altitud_m", "pendiente_pct"],
                "filas": [
                    [_r(dist[i] / 1000, 2), _r(ele[i]), _r(_mean(grade[i : i + step]) * 100 if grade[i : i + step] else 0, 1)]
                    for i in range(0, n, step)
                ],
            }
            if pr.get("lat") and pr.get("lon"):
                out["inicio"] = {"lat": _r(pr["lat"][0], 5), "lon": _r(pr["lon"][0], 5)}
        return out

    @staticmethod
    def _climbs(dist: list[float], ele: list[float], min_gain: float = 30, min_grade: float = 0.03) -> list[dict[str, Any]]:
        """Subidas: tramos que ganan al menos `min_gain` m con pendiente media ≥ 3 %.

        Se recorre el perfil buscando mínimos y máximos con una tolerancia de 10 m para
        no cortar una subida por un pequeño descanso.
        """
        out = []
        n = len(ele)
        i = 0
        while i < n - 1:
            lo = hi = i
            j = i + 1
            while j < n:
                if ele[j] > ele[hi]:
                    hi = j
                elif ele[hi] - ele[j] > 10:  # bajada de más de 10 m: fin de la subida
                    break
                if ele[j] <= ele[lo] and ele[hi] - ele[lo] < min_gain:
                    lo = hi = j  # aún no se sube: la subida empieza más adelante
                j += 1
            gain = ele[hi] - ele[lo]
            length = dist[hi] - dist[lo]
            if gain >= min_gain and length > 0 and gain / length >= min_grade:
                out.append(
                    {
                        "inicio_km": _r(dist[lo] / 1000, 2),
                        "longitud_km": _r(length / 1000, 2),
                        "desnivel_m": _r(gain),
                        "pendiente_media_pct": _r(100 * gain / length, 1),
                        "altitud_cima_m": _r(ele[hi]),
                    }
                )
            i = max(hi, j, i + 1)
        return out

    # --- entrenos -----------------------------------------------------------------------------
    def list_workouts(self, user_id: int) -> dict[str, Any]:
        out = []
        for r in self._rows(user_id, "workout"):
            d = self._decode(r.data)
            if not d:
                continue
            out.append(
                {
                    "id": d["id"],
                    "nombre": d.get("name"),
                    "descripcion": d.get("description"),
                    "categoria": d.get("category"),
                    "origen": {"created": "creado en la app", "imported": "importado"}.get(d.get("origin"), d.get("origin")),
                    "formato": d.get("format"),
                    "duracion_min": _r((d.get("duration_s") or 0) / 60, 1),
                    "favorito": bool(d.get("favorite")),
                    "creado": self.local(d.get("created_at")),
                }
            )
        out.sort(key=lambda x: x["creado"] or "", reverse=True)
        return {
            "entrenos": out,
            "nota": "Entrenos creados o importados en la app. Los del catálogo que viene con la app no se guardan en el servidor.",
        }

    def get_workout(self, user_id: int, workout_id: str) -> dict[str, Any]:
        d = self._item(user_id, "workout", workout_id)
        ftp = self.ftp(user_id)
        steps = _loads(d.get("steps")) or []
        return {
            "id": d["id"],
            "nombre": d.get("name"),
            "descripcion": d.get("description"),
            "autor": d.get("author"),
            "duracion_min": _r((d.get("duration_s") or 0) / 60, 1),
            "ftp_w": _r(ftp),
            "bloques": [
                {
                    "bloque": i + 1,
                    "nombre": st.get("label"),
                    "duracion_s": _r(st.get("durationS")),
                    "intensidad": st.get("intensity"),
                    "objetivo": self._target(st.get("target") or {}, ftp),
                    "cadencia_rpm": st.get("cadenceRpm"),
                    "repeticion": f"{st['repeat']['index']}/{st['repeat']['of']}" if st.get("repeat") else None,
                }
                for i, st in enumerate(steps)
            ],
        }
