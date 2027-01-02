"""HTTP-Schnittstelle und Zeitplan. Start: uvicorn app.main:app"""

import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from typing import Annotated, Any, Literal

from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import muscles
from .auth import COOKIE, MIN_PASSWORD_LENGTH, SESSION_SECONDS, Auth
from .config import FRONTEND_DIST, Settings, load_settings
from .db import Database
from .sync import Syncer

# Ohne Anmeldung erreichbar. Alles andere unter /api ist gesperrt, auch neue Endpunkte.
PUBLIC_PATHS = {"/api/health", "/api/session"}

Days = Annotated[int, Query(ge=1, le=365)]


class Login(BaseModel):
    password: str = Field(max_length=500)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or load_settings()
    if settings.password and len(settings.password) < MIN_PASSWORD_LENGTH:
        raise RuntimeError(f"APP_PASSWORD braucht mindestens {MIN_PASSWORD_LENGTH} Zeichen")
    if settings.require_login and not settings.password:
        raise RuntimeError("APP_PASSWORD fehlt. Ohne Passwort startet die App auf einem Server nicht")
    auth = Auth(settings.password, settings.data_dir / "session.key") if settings.password else None
    db = Database(settings.db_path)
    syncer = Syncer(settings, db)

    def fetch(sql: str, *params: Any) -> list[dict[str, Any]]:
        with db.connect() as conn:
            return [dict(row) for row in conn.execute(sql, params).fetchall()]

    def since(days: int) -> str:
        return (settings.today() - timedelta(days=days - 1)).isoformat()

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        if settings.demo_mode:
            syncer.run()  # ohne Netz schnell fertig, die erste Seite hat so gleich Daten
        scheduler = BackgroundScheduler()
        first = {} if settings.demo_mode else {"next_run_time": datetime.now().astimezone()}
        scheduler.add_job(
            syncer.run, "interval", minutes=settings.sync_interval_minutes, max_instances=1, coalesce=True, **first
        )
        scheduler.start()
        yield
        scheduler.shutdown(wait=False)

    docs = {"docs_url": None, "redoc_url": None, "openapi_url": None} if auth else {}
    app = FastAPI(title="Garmin-Dashboard", lifespan=lifespan, **docs)

    def signed_in(request: Request) -> bool:
        return auth is None or auth.valid(request.cookies.get(COOKIE))

    @app.middleware("http")
    async def guard(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
        path = request.url.path
        if not path.startswith("/api"):
            return await call_next(request)
        if path not in PUBLIC_PATHS and not signed_in(request):
            response: Response = JSONResponse({"detail": "Anmeldung nötig"}, 401)
        else:
            response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/api/health")
    def health() -> dict[str, bool]:
        return {"ok": True}

    @app.get("/api/session")
    def session(request: Request) -> dict[str, bool]:
        return {"login_required": auth is not None, "signed_in": signed_in(request)}

    @app.post("/api/session")
    def login(body: Login, response: Response) -> dict[str, bool]:
        if auth:
            result = auth.check_password(body.password)
            if result is None:
                raise HTTPException(429, "Zu viele Versuche. Bitte fünf Minuten warten.")
            if not result:
                raise HTTPException(401, "Das Passwort stimmt nicht.")
            response.set_cookie(
                COOKIE, auth.issue(), max_age=SESSION_SECONDS, httponly=True, samesite="lax",
                secure=settings.require_login,
            )
        return {"login_required": auth is not None, "signed_in": True}

    @app.delete("/api/session")
    def logout(response: Response) -> dict[str, bool]:
        response.delete_cookie(COOKIE)
        return {"login_required": auth is not None, "signed_in": auth is None}

    def status_payload() -> dict[str, Any]:
        state = fetch("SELECT last_success, error FROM sync_state")[0]
        return {
            "demo": settings.demo_mode,
            "running": syncer.running,
            "last_sync": state["last_success"],
            "error": state["error"],
            "interval_minutes": settings.sync_interval_minutes,
        }

    @app.get("/api/status")
    def status() -> dict[str, Any]:
        return status_payload()

    @app.post("/api/sync")
    def sync() -> dict[str, Any]:
        """Wartet auf das Ende des Abrufs. started ist False, wenn schon einer lief."""
        started = syncer.run()
        return {**status_payload(), "started": started}

    @app.get("/api/overview")
    def overview() -> dict[str, Any]:
        today = settings.today()
        # Letzte Nacht oder, falls die Uhr noch nicht synchronisiert hat, die davor.
        nights = fetch("SELECT * FROM sleep WHERE date >= ? ORDER BY date DESC LIMIT 1", since(2))
        day = fetch("SELECT * FROM daily_summary WHERE date = ?", today.isoformat())
        return {
            "date": today.isoformat(),
            "day": day[0] if day else None,
            "sleep": nights[0] if nights else None,
            "heart_rate": fetch("SELECT time, bpm FROM heart_rate WHERE date = ? ORDER BY ts", today.isoformat()),
            "week": fetch("SELECT * FROM daily_summary WHERE date >= ? ORDER BY date", since(7)),
        }

    @app.get("/api/heart-rate/{day}")
    def heart_rate(day: date) -> dict[str, Any]:
        summary = fetch("SELECT resting_hr, min_hr, max_hr FROM daily_summary WHERE date = ?", day.isoformat())
        return {
            "date": day.isoformat(),
            **(summary[0] if summary else {"resting_hr": None, "min_hr": None, "max_hr": None}),
            "points": fetch("SELECT time, bpm FROM heart_rate WHERE date = ? ORDER BY ts", day.isoformat()),
        }

    @app.get("/api/daily")
    def daily(days: Days = 30) -> list[dict[str, Any]]:
        return fetch("SELECT * FROM daily_summary WHERE date >= ? ORDER BY date", since(days))

    @app.get("/api/sleep")
    def sleep(days: Days = 30) -> list[dict[str, Any]]:
        return fetch("SELECT * FROM sleep WHERE date >= ? ORDER BY date", since(days))

    @app.get("/api/calendar")
    def calendar(weeks: Annotated[int, Query(ge=1, le=52)] = 12) -> dict[str, Any]:
        today = settings.today()
        start = today - timedelta(days=today.weekday(), weeks=weeks - 1)
        training = {
            r["date"]: r
            for r in fetch(
                "SELECT date, COUNT(*) AS count, SUM(duration_s) AS seconds FROM activities WHERE date >= ? GROUP BY date",
                str(start),
            )
        }
        goals = {
            r["date"]
            for r in fetch(
                "SELECT date FROM daily_summary WHERE date >= ? AND step_goal > 0 AND steps >= step_goal", str(start)
            )
        }
        days = []
        for offset in range((today - start).days + 1):
            key = (start + timedelta(days=offset)).isoformat()
            entry = training.get(key)
            days.append({
                "date": key,
                "activities": entry["count"] if entry else 0,
                "minutes": round((entry["seconds"] or 0) / 60) if entry else 0,
                "goal": key in goals,
            })
        return {"days": days, "streak": streak(days)}

    @app.get("/api/activities")
    def activities(kind: Literal["all", "run", "gym"] = "all") -> list[dict[str, Any]]:
        where, params = ("", []) if kind == "all" else ("WHERE kind = ?", [kind])
        return fetch(f"SELECT * FROM activities {where} ORDER BY start_local DESC LIMIT 500", *params)

    @app.get("/api/activities/{activity_id}")
    def activity(activity_id: int) -> dict[str, Any]:
        rows = fetch("SELECT * FROM activities WHERE id = ?", activity_id)
        if not rows:
            raise HTTPException(404, "Aktivität nicht gefunden")
        exercises = fetch(
            "SELECT category, exercise, sets, reps, max_weight_kg, volume_kg FROM activity_exercises "
            "WHERE activity_id = ? ORDER BY position",
            activity_id,
        )
        return {
            **rows[0],
            "heart_rate": fetch(
                "SELECT offset_s, bpm FROM activity_heart_rate WHERE activity_id = ? ORDER BY offset_s", activity_id
            ),
            "exercises": [{**e, "label": muscles.label(e["category"])} for e in exercises],
            "muscles": muscles.trained(exercises),
        }

    if FRONTEND_DIST.is_dir():
        app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True))
    return app


def streak(days: list[dict[str, Any]]) -> int:
    """Tage in Folge mit Training oder Schrittziel. Ein noch offener heutiger Tag bricht nichts ab."""
    done = [bool(d["activities"] or d["goal"]) for d in days]
    if done and not done[-1]:
        done.pop()
    count = 0
    for hit in reversed(done):
        if not hit:
            break
        count += 1
    return count


logging.basicConfig(level=logging.INFO)
app = create_app()
