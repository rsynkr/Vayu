"""VAYU ETL configuration.

Mirrors the constants used by the frontend (`shared/aqi.ts`) and the API's
methodology page (`server/config.ts`). The AQI breakpoints and plausibility
bounds here are asserted against the TypeScript test fixtures in
`scripts/check_etl.py`, so the two implementations cannot silently diverge.
"""

from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("VAYU_DATA_DIR", str(ROOT / "data")))
DB_PATH = Path(os.environ.get("VAYU_DB_PATH", str(DATA_DIR / "vayu.db")))
CPCB_REGISTRY = ROOT / "data" / "cpcb-stations.csv"

DEFAULTS = {
    # Days of history requested per non-incremental ingest.
    "past_days": int(os.environ.get("VAYU_PAST_DAYS", "45")),
    # Parallel upstream request groups.
    "concurrency": 5,
    # City coordinates per multi-location request.
    "batch_size": 20,
    # Rows per transaction (bounds the WAL on Windows/OneDrive).
    "load_batch": 2000,
    # Max duplicate sample rows retained per run for the lineage view.
    "max_duplicate_rows": 25,
}

SOURCE_LABELS = {
    "open-meteo-cams": "CAMS global model via Open-Meteo",
    "cpcb": "CPCB CAAQMS",
    "demo-seed": "DEMO DATA generator",
}

# Canonical storage + CPCB 24-hour breakpoints.
POLLUTANTS = {
    "pm25": {
        "label": "PM2.5",
        "unit": "µg/m³",
        "decimals": 1,
        "min": 0.0,
        "max": 1000.0,
        "breakpoints": [30.0, 60.0, 90.0, 120.0, 250.0, 500.0],
    },
    "pm10": {
        "label": "PM10",
        "unit": "µg/m³",
        "decimals": 1,
        "min": 0.0,
        "max": 1500.0,
        "breakpoints": [50.0, 100.0, 250.0, 350.0, 430.0, 600.0],
    },
    "no2": {
        "label": "NO₂",
        "unit": "µg/m³",
        "decimals": 1,
        "min": 0.0,
        "max": 800.0,
        "breakpoints": [40.0, 80.0, 180.0, 280.0, 400.0, 800.0],
    },
    "so2": {
        "label": "SO₂",
        "unit": "µg/m³",
        "decimals": 1,
        "min": 0.0,
        "max": 2500.0,
        "breakpoints": [40.0, 80.0, 380.0, 800.0, 1600.0, 2500.0],
    },
    "co": {
        "label": "CO",
        "unit": "mg/m³",
        "decimals": 2,
        "min": 0.0,
        "max": 60.0,
        "breakpoints": [1.0, 2.0, 10.0, 17.0, 34.0, 60.0],
    },
    "o3": {
        "label": "O₃",
        "unit": "µg/m³",
        "decimals": 1,
        "min": 0.0,
        "max": 1200.0,
        "breakpoints": [50.0, 100.0, 168.0, 208.0, 748.0, 1200.0],
    },
    "nh3": {
        "label": "NH₃",
        "unit": "µg/m³",
        "decimals": 1,
        "min": 0.0,
        "max": 3000.0,
        "breakpoints": [200.0, 400.0, 800.0, 1200.0, 1800.0, 3000.0],
    },
}

POLLUTANT_KEYS = list(POLLUTANTS.keys())

WEATHER = {
    "temperature": {"min": -30.0, "max": 55.0, "decimals": 1},
    "humidity": {"min": 0.0, "max": 100.0, "decimals": 0},
    "windSpeed": {"min": 0.0, "max": 60.0, "decimals": 1},
}

AQI_BANDS = [50, 100, 200, 300, 400, 500]
AQI_MAX = 500
MIN_POLLUTANTS = 3

CATEGORIES = [
    {"key": "good", "label": "Good", "min": 0, "max": 50},
    {"key": "satisfactory", "label": "Satisfactory", "min": 51, "max": 100},
    {"key": "moderate", "label": "Moderate", "min": 101, "max": 200},
    {"key": "poor", "label": "Poor", "min": 201, "max": 300},
    {"key": "veryPoor", "label": "Very Poor", "min": 301, "max": 400},
    {"key": "severe", "label": "Severe", "min": 401, "max": 500},
]

# Documented rules; runtime behaviour lives in transform.py.
VALIDATION_RULES = [
    ("MISSING_STATION", "critical"),
    ("MISSING_TIMESTAMP", "critical"),
    ("FUTURE_TIMESTAMP", "critical"),
    ("DUPLICATE_RECORD", "critical"),
    ("NO_POLLUTANT_VALUES", "critical"),
    ("NEGATIVE_VALUE", "high"),
    ("OUT_OF_RANGE", "high"),
    ("PM25_EXCEEDS_PM10", "high"),
    ("CO_UNIT_SUSPECT", "medium"),
    ("HUMIDITY_CLAMPED", "medium"),
    ("WIND_UNIT_CONVERTED", "low"),
    ("PARTIAL_RECORD", "low"),
]

CAMS_NOTES = (
    "Sampling point at this urban centroid, resolved to the nearest CAMS global "
    "composition grid cell (~40 km). Model estimate, not an in-situ CPCB monitor."
)
CPCB_NOTES = "Official CPCB continuous ambient air quality monitoring station."
DEMO_NOTES = (
    "Synthetic sampling point generated locally for development. The readings attached "
    "to this station are DEMO DATA and are not measurements."
)
