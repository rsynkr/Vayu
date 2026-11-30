import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { DB_PATH } from "./config";

let db: DatabaseSync | null = null;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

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
`;

export function getDb(): DatabaseSync {
  if (db) return db;
  db = new DatabaseSync(DB_PATH);
  db.exec(SCHEMA);
  // Bound WAL growth: OneDrive/antivirus on Windows otherwise keeps a very
  // large write-ahead log alive for the whole ingest.
  db.exec("PRAGMA wal_autocheckpoint = 512;");
  db.exec("PRAGMA journal_size_limit = 33554432;");
  // The Python ETL writes in batches; readers should wait rather than fail.
  db.exec("PRAGMA busy_timeout = 30000;");
  // Forward-compatible column additions for databases created by older builds.
  const cols = new Set(
    (db.prepare("PRAGMA table_info(etl_runs)").all() as unknown as { name: string }[]).map((c) => c.name),
  );
  if (!cols.has("conversions")) db.exec("ALTER TABLE etl_runs ADD COLUMN conversions INTEGER NOT NULL DEFAULT 0");
  return db;
}

export function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

export function dbSizeBytes(): number {
  try {
    return fs.statSync(DB_PATH).size;
  } catch {
    return 0;
  }
}

export function getMetaValue(key: string): string | null {
  const row = getDb().prepare("SELECT value FROM app_meta WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setMetaValue(key: string, value: string) {
  getDb()
    .prepare("INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(key, value);
}

export interface StationRow {
  id: string;
  name: string;
  city: string;
  state: string;
  lat: number;
  lon: number;
  station_type: string;
  agency: string;
  source: string;
  source_label: string;
  station_code: string | null;
  elevation_m: number | null;
  notes: string | null;
  is_demo: number;
  created_at: string;
}
