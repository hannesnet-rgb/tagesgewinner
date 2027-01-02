import datetime as dt
import os
import sys
import tempfile
from pathlib import Path

import pytest

os.environ["DASHBOARD_DB"] = str(Path(tempfile.mkdtemp()) / "test.db")
os.environ["DEMO_MODE"] = "false"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient  # noqa: E402

from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import DailyLog, Workout  # noqa: E402
from app.seed import seed_demo  # noqa: E402

RUN = {"started_at": "2027-01-02T07:10", "sport": "running", "title": "Morgenlauf",
       "duration_min": 30, "distance_m": 5000, "calories": 360}


@pytest.fixture
def client():
    Base.metadata.drop_all(engine)
    with TestClient(app) as c:
        yield c


def test_starts_empty_without_demo_mode(client):
    assert client.get("/api/days").json() == []
    assert client.get("/api/settings").json()["step_goal"] == 10000


def test_demo_data_only_on_first_start(monkeypatch):
    monkeypatch.setenv("DEMO_MODE", "true")
    Base.metadata.drop_all(engine)
    with TestClient(app) as c:
        assert len(c.get("/api/days").json()) == 30
        for w in c.get("/api/workouts").json():
            c.delete(f"/api/workouts/{w['id']}")
        for d in c.get("/api/days").json():
            c.delete(f"/api/daily-logs/{d['date']}")
    with TestClient(app) as c:
        assert c.get("/api/days").json() == []


def test_daily_log_is_replaced_not_duplicated(client):
    client.put("/api/daily-logs/2027-01-02", json={"steps": 5000, "calories_eaten": 1800})
    client.put("/api/daily-logs/2027-01-02", json={"steps": 6000, "water_l": 1.5, "note": " ok "})
    (day,) = client.get("/api/days").json()
    assert (day["steps"], day["calories_eaten"], day["water_l"], day["note"]) == (6000, None, 1.5, "ok")
    assert client.delete("/api/daily-logs/2027-01-02").status_code == 204
    assert client.delete("/api/daily-logs/2027-01-02").status_code == 404


def test_burned_calories_estimate_and_override(client):
    client.post("/api/workouts", json=RUN)
    client.put("/api/daily-logs/2027-01-02", json={"steps": 10000})
    (day,) = client.get("/api/days").json()
    # 1750 Grundumsatz + (10000 - 5 km * 1200) * 0.04 + 360 Training
    assert day["burned_effective"] == 2270 and day["burned_is_estimate"]
    client.put("/api/daily-logs/2027-01-02", json={"calories_burned": 0})
    (day,) = client.get("/api/days").json()
    assert day["burned_effective"] == 0 and not day["burned_is_estimate"]


def test_workout_crud_and_filters(client):
    run = client.post("/api/workouts", json=RUN)
    assert run.status_code == 201
    gym = {**RUN, "sport": "gym", "title": "Oberkörper B", "started_at": "2027-01-01T23:59",
           "muscle_groups": "Brust"}
    gym_out = client.post("/api/workouts", json=gym).json()
    assert gym_out["distance_m"] is None and gym_out["muscle_groups"] == "Brust"
    assert [w["sport"] for w in client.get("/api/workouts").json()] == ["running", "gym"]
    assert len(client.get("/api/workouts?sport=gym").json()) == 1
    assert len(client.get("/api/workouts?from=2027-01-01&to=2027-01-01").json()) == 1

    url = f"/api/workouts/{run.json()['id']}"
    assert client.put(url, json={**RUN, "duration_min": 45}).json()["duration_min"] == 45
    assert client.delete(url).status_code == 204
    assert client.put(url, json=RUN).status_code == 404


@pytest.mark.parametrize("bad", [
    {"sport": "yoga"}, {"duration_min": 0}, {"title": "  "}, {"distance_m": -1},
    {"avg_hr": 400}, {"started_at": "2027-01-02T07:10:00Z"},
])
def test_invalid_workouts_are_rejected(client, bad):
    assert client.post("/api/workouts", json={**RUN, **bad}).status_code == 422


def test_settings_are_saved(client):
    goals = {"step_goal": 8000, "calorie_goal": 2200, "water_goal_l": 3, "basal_kcal": 1600}
    assert client.put("/api/settings", json=goals).status_code == 200
    assert client.get("/api/settings").json() == goals


@pytest.mark.parametrize("now", [dt.datetime(2027, 1, 2, 0, 5), dt.datetime(2027, 1, 4, 20, 0)])
def test_seed_covers_30_days_and_all_sports(client, now):
    with SessionLocal() as db:
        seed_demo(db, now)
        db.flush()
        workouts = db.query(Workout).all()
        assert db.query(DailyLog).count() == 30
        assert {w.sport for w in workouts} == {"running", "swimming", "gym", "cycling"}
        assert all(w.started_at <= now for w in workouts)
        assert any(w.started_at.date() == now.date() for w in workouts)
