"""Einstellungen aus Umgebungsvariablen und backend/.env."""

import os
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIST = BACKEND_DIR.parent / "frontend" / "dist"


def _int(name: str, default: int, low: int, high: int) -> int:
    raw = os.environ.get(name, "").strip()
    return max(low, min(high, int(raw))) if raw else default


@dataclass(frozen=True)
class Settings:
    demo_mode: bool
    api_key: str
    timezone: ZoneInfo
    sync_interval_minutes: int
    backfill_days: int
    hr_backfill_days: int
    data_dir: Path
    password: str = ""
    require_login: bool = False

    @property
    def db_path(self) -> Path:
        # Getrennte Dateien, damit Demo-Werte nie zwischen echten Daten landen.
        return self.data_dir / ("demo.db" if self.demo_mode else "garmin.db")

    def now(self) -> datetime:
        """Ortszeit ohne Zeitzonenangabe."""
        return datetime.now(self.timezone).replace(tzinfo=None)

    def today(self) -> date:
        return self.now().date()


def _bool(name: str, default: str) -> bool:
    return os.environ.get(name, default).strip().lower() in ("1", "true", "yes", "on")


def load_settings() -> Settings:
    load_dotenv(BACKEND_DIR / ".env")
    return Settings(
        demo_mode=_bool("DEMO_MODE", "true"),
        api_key=os.environ.get("GARMIN_PERSONAL_API_KEY", "").strip(),
        timezone=ZoneInfo(os.environ.get("TIMEZONE", "").strip() or "Europe/Berlin"),
        sync_interval_minutes=_int("SYNC_INTERVAL_MINUTES", 30, 5, 1440),
        backfill_days=_int("BACKFILL_DAYS", 90, 1, 365),
        hr_backfill_days=_int("HR_BACKFILL_DAYS", 14, 1, 365),
        data_dir=Path(os.environ.get("DATA_DIR", "").strip() or BACKEND_DIR / "data"),
        password=os.environ.get("APP_PASSWORD", "").strip(),
        require_login=_bool("REQUIRE_LOGIN", "false"),
    )
