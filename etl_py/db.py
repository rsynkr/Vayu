"""SQLite access for the ETL.

The DDL is a direct copy of `server/db.ts` — the Node API and the Python
pipeline write and read the same tables. `scripts/check_etl.py` asserts the
column sets match so the two cannot drift.
"""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

from .config import DB_PATH

SCHEMA = """
CREATE TABLE IF NOT EXISTS stations (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  city            TEXT NOT NULL,
  state           TEXT NOT NULL,
  lat             REAL NOT NULL,
  lon             REAL NOT NULL,
  station_type    TEXT NOT NULL,
  agency          TEXT NOT NULL,
  source          TEXT NOT NULL,
  source_label    TEXT NOT NULL,
  station_code    TEXT,
  elevation_m     REAL,
  notes           TEXT,
  is_demo         INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stations_state ON stations(state);
CREATE INDEX IF NOT EXISTS idx_stations_source ON stations(source);

CREATE TABLE IF NOT EXISTS raw_observations (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  station_id        TEXT REFERENCES stations(id),
  station_ref       TEXT,
  source            TEXT NOT NULL,
  source_record_id  TEXT,
  observed_at       TEXT,
  ingested_at       TEXT NOT NULL,
  status            TEXT NOT NULL,
  raw_hash          TEXT NOT NULL,
  payload_json      TEXT NOT NULL,
  units_json        TEXT,
  reject_reason     TEXT
);
CREATE INDEX IF NOT EXISTS idx_raw_hash ON raw_observations(raw_hash);
CREATE INDEX IF NOT EXISTS idx_raw_observed ON raw_observations(observed_at);
CREATE INDEX IF NOT EXISTS idx_raw_status ON raw_observations(status);
CREATE INDEX IF NOT EXISTS idx_raw_station ON raw_observations(station_id);

CREATE TABLE IF NOT EXISTS observations (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  station_id        TEXT NOT NULL REFERENCES stations(id),
  observed_at       TEXT NOT NULL,
  pm25              REAL,
  pm10              REAL,
  no2               REAL,
  so2               REAL,
  co                REAL,
  o3                REAL,
  nh3               REAL,
  temperature_c     REAL,
  humidity_pct      REAL,
  wind_speed_ms     REAL,
  aqi_reported      INTEGER,
  aqi_calculated    INTEGER,
  aqi_category      TEXT,
  dominant_pollutant TEXT,
  sub_indices_json  TEXT,
  quality_flag      TEXT NOT NULL,
  raw_id            INTEGER REFERENCES raw_observations(id),
  validated_at      TEXT NOT NULL,
  notes             TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_obs_station_time ON observations(station_id, observed_at);
CREATE INDEX IF NOT EXISTS idx_obs_time ON observations(observed_at);
CREATE INDEX IF NOT EXISTS idx_obs_station_time ON observations(station_id, observed_at);
CREATE INDEX IF NOT EXISTS idx_obs_aqi ON observations(aqi_calculated);

CREATE TABLE IF NOT EXISTS validation_issues (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  raw_id          INTEGER NOT NULL REFERENCES raw_observations(id),
  observation_id  INTEGER,
  station_id      TEXT,
  code            TEXT NOT NULL,
  field           TEXT,
  severity        TEXT NOT NULL,
  message         TEXT NOT NULL,
  original_value  TEXT,
  corrected_value TEXT,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_issues_raw ON validation_issues(raw_id);
CREATE INDEX IF NOT EXISTS idx_issues_code ON validation_issues(code);
CREATE INDEX IF NOT EXISTS idx_issues_created ON validation_issues(created_at);

CREATE TABLE IF NOT EXISTS etl_runs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at   TEXT NOT NULL,
  finished_at  TEXT,
  source       TEXT NOT NULL,
  status       TEXT NOT NULL,
  records_in   INTEGER NOT NULL DEFAULT 0,
  accepted     INTEGER NOT NULL DEFAULT 0,
  rejected     INTEGER NOT NULL DEFAULT 0,
  corrected    INTEGER NOT NULL DEFAULT 0,
  duplicates   INTEGER NOT NULL DEFAULT 0,
  conversions  INTEGER NOT NULL DEFAULT 0,
  duration_ms  INTEGER,
  log_json     TEXT
);

CREATE TABLE IF NOT EXISTS app_meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);
"""

EXPECTED_COLUMNS = {
    "stations": ["id", "name", "city", "state", "lat", "lon", "station_type", "agency", "source",
                 "source_label", "station_code", "elevation_m", "notes", "is_demo", "created_at"],
    "raw_observations": ["id", "station_id", "station_ref", "source", "source_record_id", "observed_at",
                         "ingested_at", "status", "raw_hash", "payload_json", "units_json", "reject_reason"],
    "observations": ["id", "station_id", "observed_at", "pm25", "pm10", "no2", "so2", "co", "o3", "nh3",
                     "temperature_c", "humidity_pct", "wind_speed_ms", "aqi_reported", "aqi_calculated",
                     "aqi_category", "dominant_pollutant", "sub_indices_json", "quality_flag", "raw_id",
                     "validated_at", "notes"],
    "validation_issues": ["id", "raw_id", "observation_id", "station_id", "code", "field", "severity",
                          "message", "original_value", "corrected_value", "created_at"],
    "etl_runs": ["id", "started_at", "finished_at", "source", "status", "records_in", "accepted",
                 "rejected", "corrected", "duplicates", "conversions", "duration_ms", "log_json"],
    "app_meta": ["key", "value"],
}


def connect(path: Optional[Path] = None) -> sqlite3.Connection:
    target = Path(path or DB_PATH)
    target.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(target), timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 30000")
    conn.executescript(SCHEMA)
    # Forward-compatible column addition for DBs created by earlier builds.
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(etl_runs)").fetchall()}
    if "conversions" not in cols:
        conn.execute("ALTER TABLE etl_runs ADD COLUMN conversions INTEGER NOT NULL DEFAULT 0")
    return conn


def now_iso() -> str:
    dt = datetime.now(timezone.utc)
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


def seed_stations(conn: sqlite3.Connection, stations: Iterable[dict]) -> None:
    stmt = """
    INSERT INTO stations (id, name, city, state, lat, lon, station_type, agency, source, source_label,
                          station_code, elevation_m, notes, is_demo, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      city = excluded.city,
      state = excluded.state,
      lat = excluded.lat,
      lon = excluded.lon,
      station_type = excluded.station_type,
      agency = excluded.agency,
      source = excluded.source,
      source_label = excluded.source_label,
      station_code = excluded.station_code,
      elevation_m = COALESCE(excluded.elevation_m, stations.elevation_m),
      notes = excluded.notes,
      is_demo = excluded.is_demo
    """
    created = now_iso()
    rows = [
        (
            s["id"], s["name"], s["city"], s["state"], s["lat"], s["lon"], s["stationType"],
            s["agency"], s["source"], s["sourceLabel"], s.get("stationCode"),
            s.get("elevationM"), s.get("notes"), 1 if s.get("isDemo") else 0, created,
        )
        for s in stations
    ]
    conn.executemany(stmt, rows)
    conn.commit()


def get_meta(conn: sqlite3.Connection, key: str) -> Optional[str]:
    row = conn.execute("SELECT value FROM app_meta WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else None


def set_meta(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute(
        "INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, value),
    )


def map_run(row: sqlite3.Row | Dict[str, Any]) -> dict:
    def get(key, default=None):
        try:
            return row[key]
        except (KeyError, IndexError):
            return default

    raw_log = get("log_json") or "[]"
    try:
        log: List[str] = json.loads(raw_log)
    except (TypeError, ValueError):
        log = []
    duration = get("duration_ms")
    return {
        "id": int(get("id")),
        "startedAt": get("started_at"),
        "finishedAt": get("finished_at"),
        "source": get("source"),
        "status": get("status"),
        "recordsIn": int(get("records_in") or 0),
        "accepted": int(get("accepted") or 0),
        "rejected": int(get("rejected") or 0),
        "corrected": int(get("corrected") or 0),
        "duplicates": int(get("duplicates") or 0),
        "conversions": int(get("conversions") or 0),
        "durationMs": None if duration is None else int(duration),
        "log": log,
    }
