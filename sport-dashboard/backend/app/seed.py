"""Demo-Daten für die letzten 30 Tage.

Beim ersten Start geschieht das von selbst (DEMO_MODE=true). Von Hand:

    python -m app.seed --reset   alles löschen und Demo-Daten neu anlegen
    python -m app.seed --clear   alles löschen und leer beginnen (Ziele bleiben)
"""
import argparse
import datetime as dt
import random

from sqlalchemy import delete
from sqlalchemy.orm import Session

from .models import DailyLog, Workout

DAYS = 30
NOTES = ["Gut geschlafen", "Viel gesessen", "Abends essen gegangen", "Beine noch müde", "Früh im Bett"]


def _workout(rng: random.Random, kind: str, day: dt.date) -> Workout:
    def at(hour: int) -> dt.datetime:
        return dt.datetime.combine(day, dt.time(hour, rng.choice([0, 10, 15, 30, 45])))

    if kind in ("run", "long_run"):
        km = round(rng.uniform(10, 13) if kind == "long_run" else rng.uniform(5, 7.5), 1)
        return Workout(
            sport="running", title="Langer Lauf" if kind == "long_run" else "Morgenlauf",
            started_at=at(9 if kind == "long_run" else 7), distance_m=km * 1000,
            duration_min=round(km * rng.uniform(5.3, 5.9)), calories=round(km * 72),
            avg_hr=rng.randint(142, 158),
        )
    if kind == "swim":
        metres = rng.choice([1200, 1500, 1800, 2000])
        minutes = round(metres / 100 * rng.uniform(2.1, 2.4))
        return Workout(
            sport="swimming", title="Bahnen im Hallenbad", started_at=at(18), distance_m=metres,
            duration_min=minutes, calories=round(minutes * 9.5), avg_hr=rng.randint(128, 142),
            note="Kraul und Brust im Wechsel",
        )
    if kind == "ride":
        km = round(rng.uniform(28, 48), 1)
        minutes = round(km / rng.uniform(24, 27) * 60)
        return Workout(
            sport="cycling", title="Radtour am Fluss", started_at=at(14), distance_m=km * 1000,
            duration_min=minutes, calories=round(minutes * 8.8), avg_hr=rng.randint(126, 140),
        )
    title, groups, note = {
        "upper": ("Oberkörper B", "Brust, Rücken, Schultern", "Bankdrücken 4x8 mit 70 kg\nRudern 4x10 mit 55 kg\nSchulterdrücken 3x10 mit 18 kg"),
        "lower": ("Beine und Rumpf", "Beine, Gesäß, Bauch", "Kniebeugen 4x8 mit 85 kg\nRumänisches Kreuzheben 3x10 mit 70 kg\nPlank 3x60 s"),
    }[kind]
    minutes = rng.randint(55, 75)
    return Workout(
        sport="gym", title=title, started_at=at(17), duration_min=minutes,
        calories=round(minutes * 6.2), avg_hr=rng.randint(108, 124), muscle_groups=groups, note=note,
    )


def seed_demo(db: Session, now: dt.datetime) -> None:
    """Fügt die Daten hinzu. Das Speichern übernimmt der Aufrufer."""
    rng = random.Random(7)
    plan = ["upper", "run", "swim", "lower", None, "ride", "long_run"]  # Montag bis Sonntag
    for ago in range(DAYS - 1, -1, -1):
        day = now.date() - dt.timedelta(days=ago)
        kind = plan[day.weekday()]
        if ago and rng.random() < 0.12:
            kind = None
        if ago == 0:
            # Heute liegt schon ein Lauf hinter uns, nie in der Zukunft.
            workout = _workout(rng, "run", day)
            latest = now.replace(second=0, microsecond=0) - dt.timedelta(minutes=workout.duration_min)
            workout.started_at = max(min(workout.started_at, latest), dt.datetime.combine(day, dt.time.min))
        else:
            workout = _workout(rng, kind, day) if kind else None
        steps = rng.randint(5200, 11500)
        if workout:
            db.add(workout)
            if workout.sport == "running":
                steps += round(workout.distance_m / 1000 * 900)
        burn = workout.calories if workout else 0
        eaten = round((rng.randint(1950, 2450) + burn * 0.45) / 10) * 10
        if ago == 0:
            steps, eaten = 8420, 1640
        db.add(DailyLog(
            date=day, steps=steps, calories_eaten=eaten,
            water_l=1.5 if ago == 0 else rng.choice([1.75, 2.0, 2.25, 2.5, 2.75, 3.0]),
            note=rng.choice(NOTES) if ago and rng.random() < 0.25 else None,
        ))


def main() -> None:
    from .database import SessionLocal
    from .main import init_db

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--reset", action="store_true", help="löschen und Demo-Daten anlegen")
    group.add_argument("--clear", action="store_true", help="nur löschen")
    args = parser.parse_args()

    init_db()
    with SessionLocal() as db:
        db.execute(delete(DailyLog))
        db.execute(delete(Workout))
        if args.reset:
            seed_demo(db, dt.datetime.now())
        db.commit()
    print("Demo-Daten angelegt." if args.reset else "Alle Einträge gelöscht.")


if __name__ == "__main__":
    main()
