import datetime as dt
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

Sport = Literal["running", "swimming", "gym", "cycling"]
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]


class DailyLogIn(BaseModel):
    steps: int | None = Field(None, ge=0, le=200_000)
    calories_eaten: int | None = Field(None, ge=0, le=20_000)
    calories_burned: int | None = Field(None, ge=0, le=20_000)
    water_l: float | None = Field(None, ge=0, le=20)
    note: Note | None = None


class DayOut(DailyLogIn):
    """Ein Tag mit Tageswerten und den zusammengezählten Trainings."""

    date: dt.date
    has_log: bool
    burned_effective: int
    burned_is_estimate: bool
    workout_count: int
    workout_minutes: int
    workout_calories: int


class WorkoutIn(BaseModel):
    started_at: dt.datetime
    sport: Sport
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    duration_min: int = Field(ge=1, le=1440)
    distance_m: float | None = Field(None, gt=0, le=1_000_000)
    calories: int | None = Field(None, ge=0, le=20_000)
    avg_hr: int | None = Field(None, ge=30, le=250)
    muscle_groups: Note | None = None
    note: Note | None = None

    @field_validator("started_at")
    @classmethod
    def local_time_only(cls, value: dt.datetime) -> dt.datetime:
        if value.tzinfo is not None:
            raise ValueError("Ortszeit ohne Zeitzone erwartet")
        return value

    @model_validator(mode="after")
    def drop_foreign_fields(self):
        if self.sport == "gym":
            self.distance_m = None
        else:
            self.muscle_groups = None
        return self


class WorkoutOut(WorkoutIn):
    model_config = ConfigDict(from_attributes=True)

    id: int


class SettingsIO(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    step_goal: int = Field(ge=1, le=200_000)
    calorie_goal: int = Field(ge=1, le=20_000)
    water_goal_l: float = Field(gt=0, le=20)
    basal_kcal: int = Field(ge=0, le=10_000)
