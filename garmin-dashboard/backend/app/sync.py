"""Holt Daten von der Quelle und speichert sie. Läuft nie zweimal gleichzeitig."""

import logging
import threading
from collections.abc import Callable
from datetime import date, datetime, timedelta

from garmin_personal_api import HttpError

from .config import Settings
from .db import Database, save_activity_hr, save_exercises, upsert
from .demo import DemoSource
from .garmin import GarminSource

log = logging.getLogger(__name__)

# Uhren laden verspätet hoch, deshalb werden die letzten Tage jedes Mal erneut geholt.
OVERLAP_DAYS = 3
# Jeder Pulsverlauf ist ein Datei-Download. Der Rest folgt beim nächsten Lauf.
MAX_FILES_PER_SYNC = 25


def describe(exc: Exception) -> str:
    """Kurze Meldung für die Oberfläche, ohne Antworttext und ohne Key."""
    if isinstance(exc, HttpError):
        reasons = {
            401: "Garmin lehnt den API-Key ab",
            403: "Der API-Key darf diese Daten nicht lesen",
            429: "Garmin meldet zu viele Anfragen",
        }
        return f"{reasons.get(exc.status_code, 'Garmin antwortet mit einem Fehler')} (HTTP {exc.status_code})"
    return f"Abruf fehlgeschlagen ({type(exc).__name__})"


class Syncer:
    def __init__(self, settings: Settings, db: Database):
        self.settings = settings
        self.db = db
        self._lock = threading.Lock()

    @property
    def running(self) -> bool:
        return self._lock.locked()

    def _source(self) -> DemoSource | GarminSource:
        if self.settings.demo_mode:
            return DemoSource(self.settings.now())
        return GarminSource(self.settings.api_key)

    def run(self) -> bool:
        """Gibt False zurück, wenn bereits ein Abruf läuft."""
        if not self._lock.acquire(blocking=False):
            return False
        try:
            error = self._sync()
            with self.db.connect() as conn:
                if error is None:
                    now = self.settings.now().isoformat(timespec="seconds")
                    conn.execute("UPDATE sync_state SET last_success = ?, error = NULL", (now,))
                else:
                    conn.execute("UPDATE sync_state SET error = ?", (error,))
            return True
        finally:
            self._lock.release()

    def _sync(self) -> str | None:
        if not self.settings.demo_mode and not self.settings.api_key:
            return "GARMIN_PERSONAL_API_KEY fehlt in backend/.env"
        today = self.settings.today()
        with self.db.connect() as conn:
            last = conn.execute("SELECT last_success FROM sync_state").fetchone()[0]
        start = today - timedelta(days=self.settings.backfill_days - 1)
        hr_start = today - timedelta(days=self.settings.hr_backfill_days - 1)
        if self.settings.demo_mode:
            hr_start = start
        if last:
            resume = datetime.fromisoformat(last).date() - timedelta(days=OVERLAP_DAYS)
            start, hr_start = max(start, resume), max(hr_start, resume)

        try:
            source = self._source()
        except Exception as exc:
            log.exception("Anmeldung fehlgeschlagen")
            return describe(exc)

        steps: list[Callable[[], None]] = [
            lambda: self._daily(source, start, today),
            lambda: self._sleep(source, start, today),
            lambda: self._activities(source, start, today),
            lambda: self._heart_rate(source, hr_start, today),
            lambda: self._activity_heart_rate(source),
        ]
        errors: list[str] = []
        try:
            for step in steps:
                try:
                    step()
                except Exception as exc:  # ein Teilfehler soll die übrigen Daten nicht blockieren
                    log.exception("Teilabruf fehlgeschlagen")
                    errors.append(describe(exc))
                    if isinstance(exc, HttpError) and exc.status_code in (401, 429):
                        break
        finally:
            source.close()
        return ", ".join(dict.fromkeys(errors)) or None

    def _daily(self, source: DemoSource | GarminSource, start: date, end: date) -> None:
        rows = source.daily(start, end)
        with self.db.connect() as conn:
            upsert(conn, "daily_summary", "date", rows)

    def _sleep(self, source: DemoSource | GarminSource, start: date, end: date) -> None:
        rows = source.sleep(start, end)
        with self.db.connect() as conn:
            upsert(conn, "sleep", "date", rows)

    def _activities(self, source: DemoSource | GarminSource, start: date, end: date) -> None:
        found = source.activities(start, end)
        with self.db.connect() as conn:
            upsert(conn, "activities", "id", [activity for activity, _ in found])
            for activity, exercises in found:
                save_exercises(conn, activity["id"], exercises)
            # In Garmin gelöschte Einheiten verschwinden auch hier.
            keep = {activity["id"] for activity, _ in found}
            stored = conn.execute("SELECT id FROM activities WHERE date BETWEEN ? AND ?", (str(start), str(end)))
            gone = [(row["id"],) for row in stored.fetchall() if row["id"] not in keep]
            conn.executemany("DELETE FROM activities WHERE id = ?", gone)

    def _heart_rate(self, source: DemoSource | GarminSource, start: date, end: date) -> None:
        day = start
        while day <= end:
            rows = source.heart_rate(day, self.settings.timezone)
            with self.db.connect() as conn:
                upsert(conn, "heart_rate", "ts", rows)
            day += timedelta(days=1)

    def _activity_heart_rate(self, source: DemoSource | GarminSource) -> None:
        limit = -1 if self.settings.demo_mode else MAX_FILES_PER_SYNC
        with self.db.connect() as conn:
            pending = conn.execute(
                "SELECT id FROM activities WHERE hr_loaded = 0 AND avg_hr IS NOT NULL ORDER BY date DESC LIMIT ?",
                (limit,),
            ).fetchall()
        for row in pending:
            series = source.activity_heart_rate(row["id"])
            with self.db.connect() as conn:
                save_activity_hr(conn, row["id"], series)
