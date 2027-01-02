import datetime as dt

from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from .database import Base


class DailyLog(Base):
    __tablename__ = "daily_logs"

    date: Mapped[dt.date] = mapped_column(primary_key=True)  # damit auch eindeutig
    steps: Mapped[int | None]
    calories_eaten: Mapped[int | None]
    calories_burned: Mapped[int | None]  # leer = wird geschätzt
    water_l: Mapped[float | None]
    note: Mapped[str | None]


class Workout(Base):
    __tablename__ = "workouts"

    id: Mapped[int] = mapped_column(primary_key=True)
    started_at: Mapped[dt.datetime] = mapped_column(index=True)  # Ortszeit ohne Zeitzone
    sport: Mapped[str] = mapped_column(String(20), index=True)
    title: Mapped[str]
    duration_min: Mapped[int]
    distance_m: Mapped[float | None]  # immer Meter, die Anzeige rechnet um
    calories: Mapped[int | None]
    avg_hr: Mapped[int | None]
    muscle_groups: Mapped[str | None]  # nur Gym, mit Komma getrennt
    note: Mapped[str | None]


class Settings(Base):
    """Genau eine Zeile (id=1) mit den persönlichen Zielen."""

    __tablename__ = "settings"

    id: Mapped[int] = mapped_column(primary_key=True)
    step_goal: Mapped[int] = mapped_column(default=10000)
    calorie_goal: Mapped[int] = mapped_column(default=2400)
    water_goal_l: Mapped[float] = mapped_column(default=2.5)
    basal_kcal: Mapped[int] = mapped_column(default=1750)
