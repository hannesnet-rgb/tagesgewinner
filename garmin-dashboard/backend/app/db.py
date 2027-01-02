"""SQLite-Schema und Schreibzugriffe."""

import sqlite3
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

SCHEMA = """
CREATE TABLE IF NOT EXISTS daily_summary (
    date TEXT PRIMARY KEY,
    steps INTEGER,
    step_goal INTEGER,
    distance_m REAL,
    resting_hr INTEGER,
    min_hr INTEGER,
    max_hr INTEGER,
    stress_avg INTEGER,
    stress_max INTEGER,
    body_battery_min INTEGER,
    body_battery_max INTEGER,
    body_battery_latest INTEGER,
    calories_total INTEGER,
    calories_active INTEGER
);
CREATE TABLE IF NOT EXISTS heart_rate (
    ts INTEGER PRIMARY KEY,          -- Unix-Zeit in Sekunden
    date TEXT NOT NULL,              -- Kalendertag in Ortszeit
    time TEXT NOT NULL,              -- HH:MM in Ortszeit
    bpm INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS heart_rate_date ON heart_rate(date);
CREATE TABLE IF NOT EXISTS sleep (
    date TEXT PRIMARY KEY,           -- Tag des Aufwachens
    start_local TEXT,
    end_local TEXT,
    total_s INTEGER,                 -- ohne Wachphasen
    score INTEGER,
    deep_s INTEGER,
    light_s INTEGER,
    rem_s INTEGER,
    awake_s INTEGER
);
CREATE TABLE IF NOT EXISTS activities (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,              -- run | gym | other
    type_key TEXT,
    name TEXT,
    start_local TEXT NOT NULL,
    date TEXT NOT NULL,
    duration_s REAL,
    distance_m REAL,
    calories REAL,
    avg_hr INTEGER,
    max_hr INTEGER,
    zone1_s REAL, zone2_s REAL, zone3_s REAL, zone4_s REAL, zone5_s REAL,
    hr_loaded INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS activities_date ON activities(date);
CREATE TABLE IF NOT EXISTS activity_heart_rate (
    activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    offset_s INTEGER NOT NULL,
    bpm INTEGER NOT NULL,
    PRIMARY KEY (activity_id, offset_s)
);
CREATE TABLE IF NOT EXISTS activity_exercises (
    activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    category TEXT NOT NULL,
    exercise TEXT,
    sets INTEGER,
    reps INTEGER,
    max_weight_kg REAL,
    volume_kg REAL,
    PRIMARY KEY (activity_id, position)
);
CREATE TABLE IF NOT EXISTS sync_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    last_success TEXT,
    error TEXT
);
INSERT OR IGNORE INTO sync_state (id) VALUES (1);
"""


class Database:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.path = path
        with self.connect() as conn:
            conn.execute("PRAGMA journal_mode = WAL")
            conn.executescript(SCHEMA)

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        """Eine Transaktion: bei Erfolg gespeichert, bei einer Ausnahme verworfen."""
        conn = sqlite3.connect(self.path, timeout=30)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            with conn:
                yield conn
        finally:
            conn.close()


def upsert(conn: sqlite3.Connection, table: str, key: str, rows: Iterable[dict[str, Any]]) -> None:
    """Tabellen- und Spaltennamen kommen nur aus dem eigenen Code, nie von außen."""
    for row in rows:
        cols = list(row)
        updates = ", ".join(f"{c} = excluded.{c}" for c in cols if c != key)
        conn.execute(
            f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))}) "
            f"ON CONFLICT({key}) DO UPDATE SET {updates}",
            [row[c] for c in cols],
        )


def save_exercises(conn: sqlite3.Connection, activity_id: int, exercises: list[dict[str, Any]]) -> None:
    conn.execute("DELETE FROM activity_exercises WHERE activity_id = ?", (activity_id,))
    conn.executemany(
        "INSERT INTO activity_exercises VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [
            (activity_id, i, e["category"], e["exercise"], e["sets"], e["reps"], e["max_weight_kg"], e["volume_kg"])
            for i, e in enumerate(exercises)
        ],
    )


def save_activity_hr(conn: sqlite3.Connection, activity_id: int, series: list[tuple[int, int]]) -> None:
    conn.execute("DELETE FROM activity_heart_rate WHERE activity_id = ?", (activity_id,))
    conn.executemany(
        "INSERT OR REPLACE INTO activity_heart_rate VALUES (?, ?, ?)",
        [(activity_id, offset, bpm) for offset, bpm in series],
    )
    conn.execute("UPDATE activities SET hr_loaded = 1 WHERE id = ?", (activity_id,))


def downsample(series: list[tuple[int, int]], limit: int = 240) -> list[tuple[int, int]]:
    """Fasst benachbarte Messwerte zu Mittelwerten zusammen."""
    size = -(-len(series) // limit)
    if size <= 1:
        return series
    return [
        (chunk[0][0], round(sum(bpm for _, bpm in chunk) / len(chunk)))
        for chunk in (series[i : i + size] for i in range(0, len(series), size))
    ]
