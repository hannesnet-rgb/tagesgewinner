"""Erfundene Beispieldaten in derselben Form, die GarminSource liefert.

Jeder Tag wird aus seinem Datum erzeugt, ein erneuter Abruf ergibt also dieselben Werte.
Vom heutigen Tag erscheint nur, was bis zur aktuellen Uhrzeit passiert sein kann.
"""

import math
import random
from datetime import date, datetime, timedelta
from typing import Any

from .db import downsample

MAX_HR = 190
ZONE_FLOORS = (95, 114, 133, 152, 171)
STEP_GOAL = 9000

# (Kategorie, Übung, Sätze, Wiederholungen je Satz, Gewicht in kg)
GYM_PLANS: list[tuple[str, list[tuple[str, str, int, int, float]]]] = [
    ("Push", [
        ("BENCH_PRESS", "BARBELL_BENCH_PRESS", 4, 8, 77.5),
        ("SHOULDER_PRESS", "DUMBBELL_SHOULDER_PRESS", 3, 10, 24),
        ("FLYE", "CABLE_CROSSOVER", 3, 12, 17.5),
        ("LATERAL_RAISE", "DUMBBELL_LATERAL_RAISE", 4, 14, 10),
        ("TRICEPS_EXTENSION", "TRICEPS_PRESSDOWN", 3, 12, 30),
    ]),
    ("Pull", [
        ("DEADLIFT", "BARBELL_DEADLIFT", 3, 5, 120),
        ("PULL_UP", "WIDE_GRIP_LAT_PULLDOWN", 4, 10, 65),
        ("ROW", "SEATED_CABLE_ROW", 3, 10, 60),
        ("CURL", "DUMBBELL_BICEPS_CURL", 3, 12, 14),
    ]),
    ("Beine", [
        ("SQUAT", "BARBELL_BACK_SQUAT", 4, 6, 97.5),
        ("SQUAT", "LEG_PRESS", 3, 12, 160),
        ("LEG_CURL", "LEG_CURL", 3, 12, 45),
        ("CALF_RAISE", "STANDING_CALF_RAISE", 4, 15, 70),
        ("LEG_RAISE", "HANGING_LEG_RAISE", 3, 12, 0),
    ]),
]
# (Name, Typ, Kilometer, Sekunden je km, mittlerer Puls)
RUNS = [
    ("Lockerer Dauerlauf", "running", 7.5, 345, 142),
    ("Intervalle 6 x 800 m", "running", 9.0, 305, 158),
    ("Langer Lauf", "trail_running", 15.0, 362, 146),
]

Row = dict[str, Any]


def _trend(day: date, period: float, size: float) -> float:
    return size * math.sin(day.toordinal() * 2 * math.pi / period)


class DemoSource:
    def __init__(self, now: datetime):
        self.now = now

    def close(self) -> None:
        pass

    def _rng(self, day: date, topic: str) -> random.Random:
        return random.Random(f"{day}-{topic}")

    def _resting(self, day: date) -> int:
        return round(52 + _trend(day, 75, 2.5) + self._rng(day, "rhr").gauss(0, 0.9))

    def _plan(self, day: date) -> tuple[str, int] | None:
        """Mo/Mi/Fr Gym, Di/Do/So Laufen, Sa frei. Etwa jede siebte Einheit fällt aus."""
        if self._rng(day, "skip").random() < 0.14:
            return None
        return {0: ("gym", 0), 2: ("gym", 1), 4: ("gym", 2), 1: ("run", 0), 3: ("run", 1), 6: ("run", 2)}.get(
            day.weekday()
        )

    def _activity(self, day: date) -> tuple[Row, list[Row], list[tuple[int, int]]] | None:
        plan = self._plan(day)
        if not plan:
            return None
        kind, index = plan
        rng = self._rng(day, "activity")
        hour = 10 if kind == "run" and index == 2 else 18 if kind == "gym" else 17
        start = datetime(day.year, day.month, day.day, hour, rng.randrange(60))
        exercises: list[Row] = []
        if kind == "run":
            name, type_key, km, pace, target = RUNS[index]
            km = round(km * rng.uniform(0.88, 1.12), 2)
            duration = km * pace * rng.uniform(0.97, 1.03)
            series = self._run_hr(rng, int(duration), target, intervals=index == 1)
            calories = km * 68
        else:
            title, plan_rows = GYM_PLANS[index]
            name, type_key, km = f"Krafttraining {title}", "strength_training", 0
            duration = rng.uniform(52, 78) * 60
            series = self._gym_hr(rng, int(duration))
            calories = duration / 60 * 6.4
            for category, exercise, sets, reps, weight in plan_rows:
                total = sum(max(1, reps + rng.choice((-1, 0, 0, 1))) for _ in range(sets))
                load = round(weight * rng.choice((0.95, 1, 1, 1.05)) * 2) / 2
                exercises.append({
                    "category": category, "exercise": exercise, "sets": sets, "reps": total,
                    "max_weight_kg": load or None, "volume_kg": round(load * total, 1) or None,
                })
        if start + timedelta(seconds=duration) > self.now:
            return None
        zones = [0.0] * 5
        for _, bpm in series:
            zone = sum(bpm >= floor for floor in ZONE_FLOORS)
            if zone:
                zones[zone - 1] += 10
        values = [bpm for _, bpm in series]
        row = {
            "id": int(day.strftime("%Y%m%d")), "kind": kind, "type_key": type_key, "name": name,
            "start_local": start.isoformat(timespec="minutes"), "date": day.isoformat(),
            "duration_s": round(duration), "distance_m": km * 1000 or None, "calories": round(calories),
            "avg_hr": round(sum(values) / len(values)), "max_hr": max(values),
            **{f"zone{i + 1}_s": seconds for i, seconds in enumerate(zones)},
        }
        return row, exercises, series

    @staticmethod
    def _run_hr(rng: random.Random, duration: int, target: int, intervals: bool) -> list[tuple[int, int]]:
        bpm, series = 92.0, []
        for t in range(0, duration, 10):
            share = t / duration
            goal = target + 9 * share + 5 * math.sin(t / 190)
            if intervals and 0.18 < share < 0.85:
                goal = 176 if (t // 180) % 2 == 0 else 145
            elif share > 0.95:
                goal = target - 14
            bpm += (goal - bpm) * 0.13 + rng.gauss(0, 1.1)
            series.append((t, round(min(bpm, MAX_HR))))
        return series

    @staticmethod
    def _gym_hr(rng: random.Random, duration: int) -> list[tuple[int, int]]:
        bpm, series, peak = 84.0, [], 135.0
        for t in range(0, duration, 10):
            phase = t % 170
            if phase < 10:
                peak = rng.uniform(128, 160)
            goal = peak if phase < 60 else 101
            bpm += (goal - bpm) * 0.2 + rng.gauss(0, 1.3)
            series.append((t, round(min(bpm, MAX_HR))))
        return series

    def _bed(self, day: date) -> tuple[datetime, datetime]:
        """Einschlafen und Aufwachen der Nacht, die am Morgen von day endet."""
        rng = self._rng(day, "bed")
        weekend = day.weekday() >= 5
        midnight = datetime(day.year, day.month, day.day)
        start = midnight + timedelta(minutes=rng.gauss(20 if weekend else -50, 22))
        end = midnight + timedelta(minutes=rng.gauss(490 if weekend else 405, 20))
        return start.replace(second=0, microsecond=0), end.replace(second=0, microsecond=0)

    def _days(self, start: date, end: date) -> list[date]:
        return [start + timedelta(days=i) for i in range((end - start).days + 1)]

    def _elapsed(self, day: date) -> float:
        """Anteil des wachen Tages (7 bis 22 Uhr), der schon vorbei ist."""
        if day < self.now.date():
            return 1.0
        return min(1.0, max(0.0, (self.now.hour + self.now.minute / 60 - 7) / 15))

    def daily(self, start: date, end: date) -> list[Row]:
        rows = []
        for day in self._days(start, end):
            rng, done = self._rng(day, "daily"), self._elapsed(day)
            activity = self._activity(day)
            run_m = (activity[0]["distance_m"] or 0) if activity else 0
            steps = round(max(2200, rng.gauss(7600, 1900)) * done + run_m * 0.95)
            bpm = [r["bpm"] for r in self.heart_rate(day, None)]
            charged = min(100, max(45, round(rng.gauss(82, 9))))
            low = max(5, round(rng.gauss(24, 8)))
            active = (activity[0]["calories"] if activity else 0) + round(steps * 0.035)
            day_share = 1.0 if day < self.now.date() else (self.now.hour * 60 + self.now.minute) / 1440
            latest = round(charged - (charged - low) * done)
            rows.append({
                "date": day.isoformat(), "steps": steps, "step_goal": STEP_GOAL, "distance_m": round(steps * 0.76),
                "resting_hr": self._resting(day), "min_hr": min(bpm, default=None), "max_hr": max(bpm, default=None),
                "stress_avg": min(70, max(14, round(rng.gauss(33, 7) + _trend(day, 40, 4)))),
                "stress_max": round(rng.uniform(78, 98)),
                "body_battery_min": min(low, latest) if done == 1 else latest, "body_battery_max": charged,
                "body_battery_latest": latest,
                "calories_total": round(1780 * day_share) + active, "calories_active": active,
            })
        return rows

    def heart_rate(self, day: date, tz: Any) -> list[Row]:
        rng, resting = self._rng(day, "hr"), self._resting(day)
        midnight = datetime(day.year, day.month, day.day)
        _, wake = self._bed(day)
        bed_tonight, _ = self._bed(day + timedelta(days=1))
        activity = self._activity(day)
        workout: dict[datetime, list[int]] = {}  # Pulswerte je Fünf-Minuten-Block
        if activity:
            base = datetime.fromisoformat(activity[0]["start_local"])
            for offset, bpm in activity[2]:
                at = base + timedelta(seconds=offset)
                workout.setdefault(at.replace(minute=at.minute // 5 * 5, second=0), []).append(bpm)
            finish = base + timedelta(seconds=activity[0]["duration_s"])
        rows, level = [], float(resting + 4)
        for minute in range(0, 1440, 5):
            t = midnight + timedelta(minutes=minute)
            if t > self.now:
                break
            block = workout.get(t)
            if block:
                level = sum(block) / len(block)
            else:
                awake = wake <= t < bed_tonight
                goal = resting + (22 + 9 * math.sin(minute / 55) if awake else 3 + 3 * math.sin(minute / 28))
                if workout and timedelta(0) <= t - finish < timedelta(minutes=50):
                    goal += 16
                level += (goal - level) * 0.45 + rng.gauss(0, 3.6 if awake else 1.0)
                if awake and rng.random() < 0.04:
                    level += rng.uniform(12, 30)
            rows.append({
                "ts": int((t - datetime(1970, 1, 1)).total_seconds()), "date": day.isoformat(),
                "time": t.strftime("%H:%M"), "bpm": max(resting - 2, round(level)),
            })
        return rows

    def sleep(self, start: date, end: date) -> list[Row]:
        nights = []
        for day in self._days(start, end):
            fell, woke = self._bed(day)
            if woke > self.now:
                continue
            rng = self._rng(day, "sleep")
            window = int((woke - fell).total_seconds())
            awake = round(window * rng.uniform(0.02, 0.08) / 60) * 60
            total = window - awake
            deep = round(total * min(0.26, max(0.1, rng.gauss(0.18, 0.03))) / 60) * 60
            rem = round(total * min(0.29, max(0.12, rng.gauss(0.22, 0.03))) / 60) * 60
            score = 42 + min(total / 3600, 8) * 4.2 + deep / total * 50 + rem / total * 35 - awake / window * 120
            nights.append({
                "date": day.isoformat(), "start_local": fell.isoformat(timespec="minutes"),
                "end_local": woke.isoformat(timespec="minutes"), "total_s": total, "score": min(100, round(score)),
                "deep_s": deep, "light_s": total - deep - rem, "rem_s": rem, "awake_s": awake,
            })
        return nights

    def activities(self, start: date, end: date) -> list[tuple[Row, list[Row]]]:
        return [a[:2] for a in map(self._activity, self._days(start, end)) if a]

    def activity_heart_rate(self, activity_id: int) -> list[tuple[int, int]]:
        activity = self._activity(datetime.strptime(str(activity_id), "%Y%m%d").date())
        return downsample(activity[2]) if activity else []
