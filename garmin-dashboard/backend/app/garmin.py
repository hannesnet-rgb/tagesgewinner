"""Abruf über Garmins Personal API und Umwandlung in die Tabellenform.

Feldnamen und Einheiten folgen Garmins OpenAPI-Beschreibung: Dauer in Sekunden, Distanz in
Metern, Gewichte in Gramm, Herzfrequenzreihen als Paare aus Unix-Millisekunden und Puls.
"""

import io
import re
import zipfile
from datetime import UTC, date, datetime, timedelta
from typing import Any

from garmin_fit_sdk import Decoder, Stream
from garmin_personal_api import GarminPersonalApiClient, HttpError, PersonalApiAuthenticator

from .db import downsample

SLEEP_WINDOW_DAYS = 31  # Obergrenze des Endpunkts
PAGE_SIZE = 100
GYM_TYPES = {"strength_training", "functional_strength_training", "fitness_equipment", "hiit", "indoor_cardio"}

Row = dict[str, Any]


def classify(type_key: str | None) -> str:
    key = type_key or ""
    if key in GYM_TYPES:
        return "gym"
    return "run" if re.search(r"(^|_)run(ning)?($|_)", key) else "other"


def _int(value: Any) -> int | None:
    return round(value) if isinstance(value, int | float) and value >= 0 else None


def _time(value: Any) -> datetime | None:
    """Garmin lässt bei GMT- und Ortszeiten den Versatz weg; ein vorhandener wird ignoriert."""
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value).replace(tzinfo=None)
    except ValueError:
        return None


def map_daily(item: Row) -> Row:
    steps = (item.get("movement") or {}).get("steps") or {}
    heart = item.get("heartRate") or {}
    stress = item.get("stress") or {}
    battery = item.get("bodyBattery") or {}
    calories = item.get("calories") or {}
    return {
        "date": item["calendarDate"],
        "steps": _int(steps.get("value")),
        "step_goal": _int(steps.get("goal")),
        "distance_m": steps.get("distanceInMeters"),
        "resting_hr": _int(heart.get("restingValue")),
        "min_hr": _int(heart.get("minValue")),
        "max_hr": _int(heart.get("maxValue")),
        "stress_avg": _int(stress.get("avgLevel")),
        "stress_max": _int(stress.get("maxLevel")),
        "body_battery_min": _int(battery.get("minValue")),
        "body_battery_max": _int(battery.get("maxValue")),
        "body_battery_latest": _int(battery.get("latestValue")),
        "calories_total": _int(calories.get("burnedTotal")),
        "calories_active": _int(calories.get("burnedActive")),
    }


def map_heart_rate(raw: Row | None, day: date, fallback_tz: Any) -> list[Row]:
    if not raw:
        return []
    columns = {
        d.get("key"): d.get("index") for d in raw.get("heartRateValueDescriptors") or [] if isinstance(d, dict)
    }
    ts_col = columns.get("timestamp") or 0
    hr_col = columns.get("heartrate")
    hr_col = 1 if hr_col is None else hr_col
    start_gmt, start_local = _time(raw.get("startTimestampGMT")), _time(raw.get("startTimestampLocal"))
    offset = start_local - start_gmt if start_gmt and start_local else None
    rows = []
    for entry in raw.get("heartRateValues") or []:
        ts, bpm = entry[ts_col], entry[hr_col]
        if not isinstance(ts, int | float) or not isinstance(bpm, int | float) or bpm <= 0:
            continue
        utc = datetime.fromtimestamp(ts / 1000, UTC)
        local = utc + offset if offset is not None else utc.astimezone(fallback_tz)
        rows.append({"ts": int(ts // 1000), "date": day.isoformat(), "time": local.strftime("%H:%M"), "bpm": round(bpm)})
    return rows


def _sleep_score(item: Row) -> int | None:
    scores = item.get("sleepScores")
    overall = scores.get("overall") if isinstance(scores, dict) else None
    return _int(overall.get("value")) if isinstance(overall, dict) else None


def map_sleep(item: Row) -> Row | None:
    if not item.get("calendarDate") or not item.get("sleepTimeSeconds"):
        return None
    start, end = _time(item.get("sleepStartTimestampLocal")), _time(item.get("sleepEndTimestampLocal"))
    return {
        "date": item["calendarDate"],
        "start_local": start.isoformat(timespec="minutes") if start else None,
        "end_local": end.isoformat(timespec="minutes") if end else None,
        "total_s": _int(item.get("sleepTimeSeconds")),
        "score": _sleep_score(item),
        "deep_s": _int(item.get("deepSleepSeconds")),
        "light_s": _int(item.get("lightSleepSeconds")),
        "rem_s": _int(item.get("remSleepSeconds")),
        "awake_s": _int(item.get("awakeSleepSeconds")),
    }


def map_activity(item: Row) -> Row:
    type_key = (item.get("activityType") or {}).get("typeKey")
    start = item["startTimeLocal"].replace(" ", "T")[:16]
    return {
        "id": int(item["activityId"]),
        "kind": classify(type_key),
        "type_key": type_key,
        "name": item.get("activityName"),
        "start_local": start,
        "date": start[:10],
        "duration_s": item.get("duration"),
        "distance_m": item.get("distance") or None,
        "calories": item.get("calories"),
        "avg_hr": _int(item.get("averageHR")),
        "max_hr": _int(item.get("maxHR")),
        **{f"zone{z}_s": item.get(f"hrTimeInZone_{z}") for z in range(1, 6)},
    }


def map_exercises(item: Row) -> list[Row]:
    def kg(grams: Any) -> float | None:
        return round(grams / 1000, 1) if isinstance(grams, int | float) and grams > 0 else None

    return [
        {
            "category": s["category"],
            "exercise": s.get("subCategory"),
            "sets": _int(s.get("sets")),
            "reps": _int(s.get("reps")),
            "max_weight_kg": kg(s.get("maxWeight")),
            "volume_kg": kg(s.get("volume")),
        }
        for s in item.get("summarizedExerciseSets") or []
        if s.get("category")
    ]


def parse_fit_heart_rate(archive: bytes) -> list[tuple[int, int]]:
    """Liest den Pulsverlauf aus der FIT-Datei im ZIP. Leer, wenn keine enthalten ist."""
    try:
        with zipfile.ZipFile(io.BytesIO(archive)) as zf:
            name = next((n for n in zf.namelist() if n.lower().endswith(".fit")), None)
            data = zf.read(name) if name else b""
    except zipfile.BadZipFile:
        return []
    if not data:
        return []
    messages, _ = Decoder(Stream.from_byte_array(bytearray(data))).read()
    records = [
        (r["timestamp"], r["heart_rate"])
        for r in messages.get("record_mesgs", [])
        if r.get("timestamp") and r.get("heart_rate")
    ]
    if not records:
        return []
    start = records[0][0]
    return downsample([(int((ts - start).total_seconds()), bpm) for ts, bpm in records])


class GarminSource:
    def __init__(self, api_key: str):
        self._api_key = api_key
        self._client = GarminPersonalApiClient(self._token())

    def _token(self, force: bool = False) -> str:
        with PersonalApiAuthenticator() as auth:
            return auth.obtain_token(self._api_key, force_refresh=force).access_token

    def close(self) -> None:
        self._client.close()

    def _call(self, method: str, *args: Any, **kwargs: Any) -> Any:
        """Ein widerrufenes Token wird einmal erneuert, alles andere geht nach oben."""
        try:
            return getattr(self._client, method)(*args, **kwargs)
        except HttpError as exc:
            if exc.status_code != 401:
                raise
        self._client.update_bearer_token(self._token(force=True))
        return getattr(self._client, method)(*args, **kwargs)

    def daily(self, start: date, end: date) -> list[Row]:
        raw = self._call("get_daily_summaries", start, end) or {}
        return [map_daily(d) for d in raw.get("data") or [] if d.get("calendarDate")]

    def heart_rate(self, day: date, tz: Any) -> list[Row]:
        return map_heart_rate(self._call("get_daily_heart_rate", day), day, tz)

    def sleep(self, start: date, end: date) -> list[Row]:
        nights: list[Row] = []
        while start <= end:
            stop = min(start + timedelta(days=SLEEP_WINDOW_DAYS - 1), end)
            raw = self._call("get_daily_sleep_summaries", start, stop) or []
            nights += [n for n in map(map_sleep, raw) if n]
            start = stop + timedelta(days=1)
        return nights

    def activities(self, start: date, end: date) -> list[tuple[Row, list[Row]]]:
        found: list[Row] = []
        while True:
            page = self._call(
                "search_activities", start=len(found), limit=PAGE_SIZE, start_date=start, end_date=end
            ) or []
            found += page
            if len(page) < PAGE_SIZE:
                return [(map_activity(a), map_exercises(a)) for a in found]

    def activity_heart_rate(self, activity_id: int) -> list[tuple[int, int]]:
        try:
            return parse_fit_heart_rate(self._call("download_activity", activity_id))
        except HttpError as exc:
            if exc.status_code == 404:  # von Hand eingetragene Einheiten haben keine Datei
                return []
            raise
