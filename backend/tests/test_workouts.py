from mapride_backend.config import ConfigError
from mapride_backend.workouts import convert_workout

import pytest


def step(order, kind, secs, target=None, **extra):
    s = {"type": "ExecutableStepDTO", "stepOrder": order, "stepType": {"stepTypeKey": kind}, "endCondition": {"conditionTypeKey": "time"}, "endConditionValue": secs}
    s["targetType"] = {"workoutTargetTypeKey": "power.zone" if target else "no.target"}
    if target:
        s.update(target)
    s.update(extra)
    return s


def test_repeticiones_y_objetivos():
    w = {
        "workoutName": "Sweet spot",
        "workoutSegments": [
            {
                "workoutSteps": [
                    step(1, "warmup", 600, {"zoneNumber": 2}),
                    {
                        "type": "RepeatGroupDTO",
                        "stepOrder": 2,
                        "numberOfIterations": 3,
                        "workoutSteps": [
                            step(1, "interval", 480, {"targetValueOne": 88, "targetValueTwo": 94, "targetValueUnit": {"unitKey": "percent"}}),
                            step(2, "recovery", 120, {"targetValueOne": 150, "targetValueTwo": 170, "targetValueUnit": "watt"}),
                        ],
                    },
                    step(3, "cooldown", 300),
                ]
            }
        ],
    }
    out = convert_workout(w)
    assert out["name"] == "Sweet spot" and out["format"] == "mapride"
    steps = out["steps"]
    assert len(steps) == 1 + 3 * 2 + 1
    assert steps[0]["target"] == {"kind": "ftp", "start": 0.65, "end": 0.65} and steps[0]["intensity"] == "warmup"
    assert steps[1]["target"] == {"kind": "ftp", "start": 0.91, "end": 0.91}
    assert steps[1]["repeat"] == {"index": 1, "of": 3}
    assert steps[2]["target"] == {"kind": "watts", "start": 160, "end": 160} and steps[2]["intensity"] == "rest"
    assert steps[-1]["target"] == {"kind": "free"} and steps[-1]["intensity"] == "cooldown"


def test_vatios_sin_unidad_son_vatios():
    # Así guarda Garmin los entrenos en vatios (p. ej. los que crea Trainiq): sin unidad.
    w = {"workoutSegments": [{"workoutSteps": [step(1, "warmup", 600, {"targetValueOne": 130.0, "targetValueTwo": 150.0, "targetValueUnit": None})]}]}
    assert convert_workout(w)["steps"][0]["target"] == {"kind": "watts", "start": 140, "end": 140}


def test_paso_sin_tiempo_tiene_duracion_por_defecto():
    w = {"workoutSegments": [{"workoutSteps": [{"stepOrder": 1, "stepType": {"stepTypeKey": "interval"}, "endCondition": {"conditionTypeKey": "lap.button"}, "targetType": {"workoutTargetTypeKey": "no.target"}}]}]}
    assert convert_workout(w)["steps"][0]["durationS"] == 300


def test_config():
    from mapride_backend.config import Settings, normalize_db_url

    assert normalize_db_url("postgresql://u:p@h:5432/app") == "postgresql+psycopg://u:p@h:5432/app"
    with pytest.raises(ConfigError):
        Settings(database_url="sqlite://", encryption_secret="corto")


def test_cifrado():
    from mapride_backend.crypto import Cipher

    c = Cipher("x" * 40)
    blob = c.encrypt("hola", "garmin:1")
    assert c.decrypt(blob, "garmin:1") == "hola"
    with pytest.raises(Exception):
        c.decrypt(blob, "garmin:2")  # no sirve en otra fila
    with pytest.raises(Exception):
        Cipher("y" * 40).decrypt(blob, "garmin:1")  # ni con otra clave
