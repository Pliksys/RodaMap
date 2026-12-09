"""Entrenos de Garmin Connect → formato de entreno de MapRide.

El formato de destino es el de `packages/core/src/workout/model.ts`:
`{name, format, steps: [{durationS, target, intensity, label?, cadenceRpm?, repeat?}]}`
con las repeticiones ya expandidas.
"""

from __future__ import annotations

from typing import Any

# Zonas de potencia de Garmin (1–7) → fracción de FTP (centro de la zona de Coggan).
ZONE_FTP = {1: 0.5, 2: 0.65, 3: 0.83, 4: 0.98, 5: 1.13, 6: 1.35, 7: 1.6}

INTENSITY = {
    "warmup": "warmup",
    "cooldown": "cooldown",
    "recovery": "rest",
    "rest": "rest",
    "interval": "active",
    "active": "active",
    "other": "active",
}

LABEL = {
    "warmup": "Calentamiento",
    "cooldown": "Vuelta a la calma",
    "recovery": "Recuperación",
    "rest": "Descanso",
    "interval": "Intervalo",
}

# Pasos sin duración fija (vuelta manual, distancia…): se les da una duración razonable.
DEFAULT_OPEN_S = 300


class WorkoutConversionError(ValueError):
    pass


def _key(obj: Any, field: str) -> str:
    if isinstance(obj, dict):
        v = obj.get(field)
        return str(v).lower() if v else ""
    return ""


def _target(step: dict[str, Any]) -> dict[str, Any]:
    ttype = _key(step.get("targetType"), "workoutTargetTypeKey")
    if ttype not in ("power.zone", "power"):
        return {"kind": "free"}
    zone = step.get("zoneNumber")
    lo, hi = step.get("targetValueOne"), step.get("targetValueTwo")
    if isinstance(lo, (int, float)) and isinstance(hi, (int, float)) and lo > 0 and hi > 0:
        lo, hi = float(min(lo, hi)), float(max(lo, hi))
        mid = (lo + hi) / 2
        # Garmin Connect guarda la potencia en vatios absolutos (también la de los entrenos
        # en % de FTP, que convierte al guardarlos). Solo con unidad «percent» es % de FTP.
        unit = _key(step.get("targetValueUnit"), "unitKey") if isinstance(step.get("targetValueUnit"), dict) else str(step.get("targetValueUnit") or "").lower()
        if unit == "percent":
            frac = mid / 100 if mid > 3 else mid
            return {"kind": "ftp", "start": round(frac, 3), "end": round(frac, 3)}
        return {"kind": "watts", "start": round(mid), "end": round(mid)}
    if isinstance(zone, int) and zone in ZONE_FTP:
        f = ZONE_FTP[zone]
        return {"kind": "ftp", "start": f, "end": f}
    return {"kind": "free"}


def _duration(step: dict[str, Any]) -> int:
    cond = _key(step.get("endCondition"), "conditionTypeKey")
    value = step.get("endConditionValue")
    if cond == "time" and isinstance(value, (int, float)) and value > 0:
        return int(round(value))
    return DEFAULT_OPEN_S


def _flatten(steps: list[dict[str, Any]], out: list[dict[str, Any]], repeat: dict[str, int] | None = None) -> None:
    for st in sorted(steps, key=lambda s: s.get("stepOrder", 0)):
        kind = st.get("type", "")
        if kind == "RepeatGroupDTO" or "numberOfIterations" in st and st.get("workoutSteps"):
            n = int(st.get("numberOfIterations") or 1)
            for i in range(1, n + 1):
                _flatten(st.get("workoutSteps") or [], out, {"index": i, "of": n})
            continue
        stype = _key(st.get("stepType"), "stepTypeKey")
        step: dict[str, Any] = {
            "durationS": _duration(st),
            "target": _target(st),
            "intensity": INTENSITY.get(stype, "active"),
        }
        label = (st.get("description") or "").strip() or LABEL.get(stype)
        if label:
            step["label"] = label[:60]
        if _key(st.get("secondaryTargetType"), "workoutTargetTypeKey") == "cadence":
            lo, hi = st.get("secondaryTargetValueOne"), st.get("secondaryTargetValueTwo")
            if isinstance(lo, (int, float)) and isinstance(hi, (int, float)) and lo > 0:
                step["cadenceRpm"] = int(round((lo + hi) / 2))
        if step["target"]["kind"] == "free":
            step["intensity"] = "free" if step["intensity"] == "active" else step["intensity"]
        if repeat:
            step["repeat"] = dict(repeat)
        out.append(step)


def convert_workout(w: dict[str, Any]) -> dict[str, Any]:
    """Convierte la respuesta de `get_workout_by_id` al formato de MapRide."""
    steps: list[dict[str, Any]] = []
    for seg in w.get("workoutSegments") or []:
        _flatten(seg.get("workoutSteps") or [], steps)
    if not steps:
        raise WorkoutConversionError("El entreno no tiene pasos")
    out: dict[str, Any] = {"name": (w.get("workoutName") or "Entreno de Garmin")[:80], "format": "mapride", "steps": steps}
    if w.get("description"):
        out["description"] = str(w["description"])[:500]
    return out


def is_cycling(w: dict[str, Any]) -> bool:
    return _key(w.get("sportType"), "sportTypeKey") in ("cycling", "indoor_cycling", "")
