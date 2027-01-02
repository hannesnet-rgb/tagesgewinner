import datetime as dt
import os
from collections import defaultdict
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Query, Response
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select
from sqlalchemy.orm import Session

from .database import Base, SessionLocal, engine, get_db
from .models import DailyLog, Settings, Workout
from .schemas import DailyLogIn, DayOut, SettingsIO, Sport, WorkoutIn, WorkoutOut
from .seed import seed_demo

KCAL_PER_STEP = 0.04
STEPS_PER_RUNNING_KM = 1200
DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"


def init_db() -> None:
    """Legt Tabellen und Ziele an. Demo-Daten gibt es nur beim allerersten Start."""
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        if db.get(Settings, 1) is None:
            db.add(Settings(id=1))
            if os.environ.get("DEMO_MODE", "true").lower() in ("1", "true", "yes"):
                seed_demo(db, dt.datetime.now())
            db.commit()


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="Sport-Dashboard", lifespan=lifespan)


def build_day(date: dt.date, log: DailyLog | None, workouts: list[Workout], basal: int) -> DayOut:
    workout_kcal = sum(w.calories or 0 for w in workouts)
    burned = log.calories_burned if log else None
    # Schritte aus Läufen stecken schon in den Trainingskalorien.
    running_km = sum(w.distance_m or 0 for w in workouts if w.sport == "running") / 1000
    other_steps = max(0, ((log.steps if log else None) or 0) - running_km * STEPS_PER_RUNNING_KM)
    estimate = round(basal + other_steps * KCAL_PER_STEP + workout_kcal)
    return DayOut(
        date=date,
        has_log=log is not None,
        steps=log.steps if log else None,
        calories_eaten=log.calories_eaten if log else None,
        calories_burned=burned,
        water_l=log.water_l if log else None,
        note=log.note if log else None,
        burned_effective=estimate if burned is None else burned,
        burned_is_estimate=burned is None,
        workout_count=len(workouts),
        workout_minutes=sum(w.duration_min for w in workouts),
        workout_calories=workout_kcal,
    )


@app.get("/api/days")
def list_days(db: Session = Depends(get_db)) -> list[DayOut]:
    """Alle Tage, zu denen es Tageswerte oder ein Training gibt, aufsteigend."""
    logs = {log.date: log for log in db.scalars(select(DailyLog))}
    workouts: dict[dt.date, list[Workout]] = defaultdict(list)
    for w in db.scalars(select(Workout)):
        workouts[w.started_at.date()].append(w)
    basal = db.get(Settings, 1).basal_kcal
    return [
        build_day(d, logs.get(d), workouts.get(d, []), basal)
        for d in sorted(logs.keys() | workouts.keys())
    ]


@app.put("/api/daily-logs/{date}", status_code=204)
def save_daily_log(date: dt.date, data: DailyLogIn, db: Session = Depends(get_db)) -> Response:
    """Ersetzt die Tageswerte. Gesendet werden immer alle Felder."""
    db.merge(DailyLog(date=date, **data.model_dump()))
    db.commit()
    return Response(status_code=204)


@app.delete("/api/daily-logs/{date}", status_code=204)
def delete_daily_log(date: dt.date, db: Session = Depends(get_db)) -> Response:
    log = db.get(DailyLog, date)
    if log is None:
        raise HTTPException(404, "Für diesen Tag gibt es keinen Eintrag")
    db.delete(log)
    db.commit()
    return Response(status_code=204)


def find_workout(workout_id: int, db: Session) -> Workout:
    workout = db.get(Workout, workout_id)
    if workout is None:
        raise HTTPException(404, "Training nicht gefunden")
    return workout


@app.get("/api/workouts")
def list_workouts(
    sport: Sport | None = None,
    date_from: dt.date | None = Query(None, alias="from"),
    date_to: dt.date | None = Query(None, alias="to"),
    db: Session = Depends(get_db),
) -> list[WorkoutOut]:
    query = select(Workout).order_by(Workout.started_at.desc(), Workout.id.desc())
    if sport:
        query = query.where(Workout.sport == sport)
    if date_from:
        query = query.where(Workout.started_at >= dt.datetime.combine(date_from, dt.time.min))
    if date_to:
        query = query.where(Workout.started_at <= dt.datetime.combine(date_to, dt.time.max))
    return db.scalars(query).all()


@app.post("/api/workouts", status_code=201)
def create_workout(data: WorkoutIn, db: Session = Depends(get_db)) -> WorkoutOut:
    workout = Workout(**data.model_dump())
    db.add(workout)
    db.commit()
    return workout


@app.put("/api/workouts/{workout_id}")
def update_workout(workout_id: int, data: WorkoutIn, db: Session = Depends(get_db)) -> WorkoutOut:
    workout = find_workout(workout_id, db)
    for key, value in data.model_dump().items():
        setattr(workout, key, value)
    db.commit()
    return workout


@app.delete("/api/workouts/{workout_id}", status_code=204)
def delete_workout(workout_id: int, db: Session = Depends(get_db)) -> Response:
    db.delete(find_workout(workout_id, db))
    db.commit()
    return Response(status_code=204)


@app.get("/api/settings")
def read_settings(db: Session = Depends(get_db)) -> SettingsIO:
    return db.get(Settings, 1)


@app.put("/api/settings")
def save_settings(data: SettingsIO, db: Session = Depends(get_db)) -> SettingsIO:
    settings = db.get(Settings, 1)
    for key, value in data.model_dump().items():
        setattr(settings, key, value)
    db.commit()
    return settings


# Nach "npm run build" liefert das Backend auch die Oberfläche aus.
if DIST.is_dir():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="frontend")
