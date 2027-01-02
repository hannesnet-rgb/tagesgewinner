import io
import zipfile
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from garmin_fit_sdk import Encoder, Profile
from garmin_personal_api import HttpError

from app import garmin, muscles
from app.auth import Auth
from app.config import Settings
from app.db import Database
from app.demo import DemoSource
from app.main import create_app, streak
from app.sync import Syncer

TZ = ZoneInfo("Europe/Berlin")


@pytest.fixture
def settings(tmp_path):
    return Settings(True, "", TZ, 30, 90, 14, tmp_path)


@pytest.fixture
def client(settings):
    with TestClient(create_app(settings)) as c:
        yield c


def http_error(code):
    return HttpError(status_code=code, method="GET", url="https://example.test", response_text="geheim")


def garmin_activity(activity_id=7, **extra):
    return {
        "activityId": activity_id, "activityName": "Push", "startTimeLocal": "2026-12-30 18:05:00",
        "activityType": {"typeKey": "strength_training"}, "duration": 3600.5, "distance": 0.0,
        "averageHR": 118.0, "maxHR": 160.0, "calories": 400.0, "hrTimeInZone_1": 900.0, "hrTimeInZone_3": 60.5,
        "summarizedExerciseSets": [
            {"category": "BENCH_PRESS", "subCategory": "BARBELL_BENCH_PRESS", "reps": 30, "sets": 4,
             "maxWeight": 80000, "volume": 2400000},
        ],
        **extra,
    }


class FakeClient:
    """Steht für GarminPersonalApiClient und antwortet im dokumentierten Format."""

    def __init__(self):
        self.activities = [garmin_activity()]
        self.fail = {}

    def _check(self, name):
        if name in self.fail:
            raise http_error(self.fail[name])

    def get_daily_summaries(self, start, end):
        self._check("daily")
        return {"data": [{
            "calendarDate": end.isoformat(),
            "movement": {"steps": {"value": 8123, "goal": 9000, "distanceInMeters": 6100.0}},
            "heartRate": {"restingValue": 51, "minValue": 48, "maxValue": 160},
            "stress": {"avgLevel": 30, "maxLevel": 90},
            "bodyBattery": {"minValue": 20, "maxValue": 88, "latestValue": 40},
            "calories": {"burnedTotal": 2500, "burnedActive": 700},
        }]}

    def get_daily_sleep_summaries(self, start, end):
        assert (end - start).days < 31
        return [{"calendarDate": end.isoformat(), "sleepTimeSeconds": 27000, "deepSleepSeconds": 5000,
                 "lightSleepSeconds": 16000, "remSleepSeconds": 6000, "awakeSleepSeconds": 900,
                 "sleepStartTimestampLocal": "2026-12-29T23:10:00.0", "sleepEndTimestampLocal": "2026-12-30T06:55:00.0",
                 "sleepScores": {"overall": {"value": 81}}}]

    def get_daily_heart_rate(self, day):
        midnight = datetime(day.year, day.month, day.day, tzinfo=UTC) - timedelta(hours=1)
        ms = int(midnight.timestamp() * 1000)
        return {"startTimestampGMT": midnight.strftime("%Y-%m-%dT%H:%M:%S.0"),
                "startTimestampLocal": f"{day}T00:00:00.0",
                "heartRateValueDescriptors": [{"key": "timestamp", "index": 0}, {"key": "heartrate", "index": 1}],
                "heartRateValues": [[ms, 55], [ms + 120_000, None], [ms + 240_000, 57]]}

    def search_activities(self, *, start, limit, start_date, end_date):
        return self.activities[start : start + limit]

    def download_activity(self, activity_id):
        self._check("download")
        return fit_zip([90, 120, 150])

    def close(self):
        pass


def fit_zip(values):
    enc = Encoder()
    start = datetime(2026, 12, 30, 17, 5, tzinfo=UTC)
    enc.on_mesg(Profile["mesg_num"]["FILE_ID"], {"type": "activity", "time_created": start})
    for i, bpm in enumerate(values):
        enc.on_mesg(Profile["mesg_num"]["RECORD"], {"timestamp": start + timedelta(seconds=i), "heart_rate": bpm})
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("7_ACTIVITY.fit", bytes(enc.close()))
    return buf.getvalue()


@pytest.fixture
def live(settings, monkeypatch):
    fake = FakeClient()
    monkeypatch.setattr(garmin, "GarminPersonalApiClient", lambda token: fake)
    monkeypatch.setattr(garmin.GarminSource, "_token", lambda self, force=False: "token")
    live_settings = replace(settings, demo_mode=False, api_key="key")
    monkeypatch.setattr(Settings, "now", lambda self: datetime(2026, 12, 30, 20, 0))
    db = Database(live_settings.db_path)
    return fake, Syncer(live_settings, db), db


def rows(db, sql):
    with db.connect() as conn:
        return [dict(r) for r in conn.execute(sql)]


def test_live_sync_stores_everything(live):
    _, syncer, db = live
    assert syncer.run()
    state = rows(db, "SELECT * FROM sync_state")[0]
    assert state["error"] is None and state["last_success"] == "2026-12-30T20:00:00"
    day = rows(db, "SELECT * FROM daily_summary")[0]
    assert (day["steps"], day["resting_hr"], day["body_battery_latest"]) == (8123, 51, 40)
    night = rows(db, "SELECT * FROM sleep ORDER BY date DESC")[0]
    assert (night["score"], night["end_local"]) == (81, "2026-12-30T06:55")
    hr = rows(db, "SELECT * FROM heart_rate WHERE date = '2026-12-30' ORDER BY ts")
    assert [(r["time"], r["bpm"]) for r in hr] == [("00:00", 55), ("00:04", 57)]
    assert len(rows(db, "SELECT DISTINCT date FROM heart_rate")) == 14
    activity = rows(db, "SELECT * FROM activities")[0]
    assert (activity["kind"], activity["zone3_s"], activity["distance_m"]) == ("gym", 60.5, None)
    exercise = rows(db, "SELECT * FROM activity_exercises")[0]
    assert (exercise["max_weight_kg"], exercise["volume_kg"]) == (80, 2400)
    assert [r["bpm"] for r in rows(db, "SELECT bpm FROM activity_heart_rate ORDER BY offset_s")] == [90, 120, 150]


def test_partial_failure_keeps_other_data_and_is_reported(live):
    fake, syncer, db = live
    fake.fail["daily"] = 500
    syncer.run()
    state = rows(db, "SELECT * FROM sync_state")[0]
    assert "HTTP 500" in state["error"] and "geheim" not in state["error"]
    assert state["last_success"] is None  # der nächste Lauf holt wieder den vollen Zeitraum
    assert rows(db, "SELECT * FROM sleep") and rows(db, "SELECT * FROM activities")


def test_rate_limit_stops_the_run(live):
    fake, syncer, db = live
    fake.fail["daily"] = 429
    syncer.run()
    assert rows(db, "SELECT * FROM sleep") == []


def test_deleted_activity_disappears(live):
    fake, syncer, db = live
    syncer.run()
    fake.activities = []
    syncer.run()
    assert rows(db, "SELECT * FROM activities") == []
    assert rows(db, "SELECT * FROM activity_heart_rate") == []


def test_activity_pages_are_followed(live):
    fake, syncer, db = live
    fake.activities = [garmin_activity(i) for i in range(1, 151)]
    syncer.run()
    assert len(rows(db, "SELECT id FROM activities")) == 150
    assert len(rows(db, "SELECT id FROM activities WHERE hr_loaded = 1")) == 25


def test_manual_activity_without_file(live):
    fake, syncer, db = live
    fake.fail["download"] = 404
    syncer.run()
    assert rows(db, "SELECT error FROM sync_state")[0]["error"] is None
    assert rows(db, "SELECT hr_loaded FROM activities")[0]["hr_loaded"] == 1


def test_expired_token_is_renewed_once(monkeypatch):
    calls, tokens = [], []

    class Client(FakeClient):
        def get_daily_summaries(self, start, end):
            calls.append(1)
            if len(calls) == 1:
                raise http_error(401)
            return {"data": []}

        def update_bearer_token(self, token):
            tokens.append(token)

    monkeypatch.setattr(garmin, "GarminPersonalApiClient", lambda token: Client())
    monkeypatch.setattr(garmin.GarminSource, "_token", lambda self, force=False: "neu" if force else "alt")
    assert garmin.GarminSource("key").daily(date(2026, 1, 1), date(2026, 1, 2)) == []
    assert tokens == ["neu"]


def test_missing_key_is_reported(settings):
    with TestClient(create_app(replace(settings, demo_mode=False))) as c:
        # Der Abruf beim Start kann noch laufen, dann startet dieser keinen zweiten.
        while not (result := c.post("/api/sync").json())["started"]:
            assert result["running"] or result["error"]
        assert "GARMIN_PERSONAL_API_KEY" in result["error"]
        overview = c.get("/api/overview").json()
        assert overview["day"] is None and overview["heart_rate"] == []


@pytest.mark.parametrize(("key", "kind"), [
    ("running", "run"), ("trail_running", "run"), ("ultra_run", "run"), ("strength_training", "gym"),
    ("cycling", "other"), (None, "other"),
])
def test_classify(key, kind):
    assert garmin.classify(key) == kind


def test_demo_endpoints(client):
    status = client.get("/api/status").json()
    assert status["demo"] and status["last_sync"] and status["error"] is None
    assert len(client.get("/api/daily?days=90").json()) == 90
    assert len(client.get("/api/sleep?days=30").json()) >= 29
    for kind in ("run", "gym"):
        items = client.get(f"/api/activities?kind={kind}").json()
        assert len(items) > 20 and {i["kind"] for i in items} == {kind}
        detail = client.get(f"/api/activities/{items[0]['id']}").json()
        assert len(detail["heart_rate"]) > 100
        assert bool(detail["muscles"]["primary"]) == (kind == "gym")
    assert client.get("/api/activities/1").status_code == 404
    assert client.get("/api/heart-rate/kein-datum").status_code == 422
    assert client.get("/api/daily?days=9999").status_code == 422
    assert client.get("/api/calendar").json()["days"][0]["date"] <= client.get("/api/overview").json()["date"]


@pytest.mark.parametrize("hour", [0, 5, 9, 13, 23])
def test_demo_never_shows_the_future(hour):
    now = datetime(2026, 12, 30, hour, 30)
    source, today = DemoSource(now), now.date()
    assert all(r["time"] <= now.strftime("%H:%M") for r in source.heart_rate(today, None))
    assert all(n["end_local"] <= now.isoformat() for n in source.sleep(today, today))
    assert all(a["start_local"] < now.isoformat() for a, _ in source.activities(today, today))
    assert source.daily(today, today)[0]["steps"] >= 0


def test_demo_values_add_up():
    source, end = DemoSource(datetime(2026, 12, 30, 23, 59)), date(2026, 12, 30)
    start = end - timedelta(days=89)
    for night in source.sleep(start, end):
        assert night["deep_s"] + night["light_s"] + night["rem_s"] == night["total_s"]
        assert 0 <= night["score"] <= 100
    for activity, _ in source.activities(start, end):
        assert sum(activity[f"zone{z}_s"] for z in range(1, 6)) <= activity["duration_s"] + 10
        assert activity["avg_hr"] < activity["max_hr"] <= 190


def test_streak():
    def days(*hits):
        return [{"activities": h, "goal": False} for h in hits]

    assert streak(days(1, 0, 1, 1)) == 2
    assert streak(days(0, 1, 1, 0)) == 2  # heute noch offen
    assert streak(days(1, 0, 0)) == 0
    assert streak([]) == 0


def test_every_muscle_is_known_to_the_frontend():
    drawn = {"chest", "shoulders", "biceps", "triceps", "forearms", "abs", "obliques", "quads", "hamstrings",
             "glutes", "calves", "lats", "traps", "lower_back", "adductors"}
    used = {m for _, main, extra in muscles.CATEGORIES.values() for m in (*main, *extra)}
    assert used == drawn


PASSWORD = "ein-langes-passwort"


@pytest.fixture
def locked(settings):
    with TestClient(create_app(replace(settings, password=PASSWORD))) as c:
        yield c


def test_every_data_endpoint_needs_a_login(locked):
    public = {"/api/health", "/api/session"}
    paths = {(m, r.path) for r in locked.app.routes for m in getattr(r, "methods", None) or [] if r.path.startswith("/api")}
    checked = 0
    for method, path in paths:
        if path in public or method == "HEAD":
            continue
        url = path.replace("{day}", "2026-12-30").replace("{activity_id}", "20261230")
        assert locked.request(method, url).status_code == 401, path
        checked += 1
    assert checked >= 9
    assert locked.get("/api/health").json() == {"ok": True}
    assert locked.get("/openapi.json").status_code == 404
    assert locked.get("/docs").status_code == 404


def test_login_and_logout(locked):
    assert locked.post("/api/session", json={"password": "falsch"}).status_code == 401
    response = locked.post("/api/session", json={"password": PASSWORD})
    assert "HttpOnly" in response.headers["set-cookie"]
    overview = locked.get("/api/overview")
    assert overview.status_code == 200 and overview.headers["cache-control"] == "no-store"
    locked.delete("/api/session")
    assert locked.get("/api/overview").status_code == 401


def test_repeated_failures_lock_the_login_but_not_the_session(settings):
    with TestClient(create_app(replace(settings, password=PASSWORD))) as c:
        token = c.post("/api/session", json={"password": PASSWORD}).cookies["session"]
        c.cookies.clear()
        for _ in range(10):
            assert c.post("/api/session", json={"password": "falsch"}).status_code == 401
        assert c.post("/api/session", json={"password": PASSWORD}).status_code == 429
        c.cookies.set("session", token)
        assert c.get("/api/overview").status_code == 200


def test_tokens(tmp_path, monkeypatch):
    path = tmp_path / "session.key"
    auth = Auth(PASSWORD, path)
    token = auth.issue()
    assert auth.valid(token) and Auth(PASSWORD, path).valid(token)  # übersteht einen Neustart
    assert not Auth("anderes-passwort", path).valid(token)
    expires, signature = token.split(".")
    for bad in (None, "", ".", "x", f"{int(expires) + 1}.{signature}", f"{expires}.", f"{expires}.ä", f"².{signature}"):
        assert not auth.valid(bad)
    monkeypatch.setattr("app.auth.time.time", lambda: int(expires) + 1)
    assert not auth.valid(token)


def test_server_refuses_to_start_without_a_good_password(settings):
    with pytest.raises(RuntimeError, match="fehlt"):
        create_app(replace(settings, require_login=True))
    with pytest.raises(RuntimeError, match="mindestens"):
        create_app(replace(settings, password="kurz"))
    with TestClient(create_app(replace(settings, require_login=True, password=PASSWORD))) as c:
        assert "Secure" in c.post("/api/session", json={"password": PASSWORD}).headers["set-cookie"]
