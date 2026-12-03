from mapride_backend.config import ConfigError, parse_users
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
                            step(1, "interval", 480, {"targetValueOne": 88, "targetValueTwo": 94}),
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


def test_paso_sin_tiempo_tiene_duracion_por_defecto():
    w = {"workoutSegments": [{"workoutSteps": [{"stepOrder": 1, "stepType": {"stepTypeKey": "interval"}, "endCondition": {"conditionTypeKey": "lap.button"}, "targetType": {"workoutTargetTypeKey": "no.target"}}]}]}
    assert convert_workout(w)["steps"][0]["durationS"] == 300


def test_usuarios():
    users = parse_users("# comentario\nana:" + "a" * 30 + "\n\nbea : " + "b" * 30 + "\n")
    assert users == {"a" * 30: "ana", "b" * 30: "bea"}
    # en una sola línea (campo de 1Password)
    assert parse_users("ana:" + "a" * 30 + ", bea:" + "b" * 30) == {"a" * 30: "ana", "b" * 30: "bea"}
    with pytest.raises(ConfigError):
        parse_users("ana:corto")
    with pytest.raises(ConfigError):
        parse_users("Ana Maria:" + "a" * 30)
    with pytest.raises(ConfigError):
        parse_users("ana:" + "a" * 30 + "\nana:" + "b" * 30)
