"""ETL correctness checks — run with `npm run check`.

Anchors the Python implementation to the same expected values as the
TypeScript suite in `scripts/check-aqi.ts`, and asserts the SQLite schema the
Python pipeline writes matches the one the Node API reads.
"""

from __future__ import annotations

import sqlite3
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from etl_py.aqi import compute_aqi, category_for, sub_index_for  # noqa: E402
from etl_py.adapters.demo import extract_demo  # noqa: E402
from etl_py.db import EXPECTED_COLUMNS, connect  # noqa: E402
from etl_py.transform import RawObservation, process_record  # noqa: E402

failures = 0


def eq(label: str, actual, expected) -> None:
    global failures
    ok = actual == expected or (isinstance(actual, float) and isinstance(expected, (int, float)) and abs(actual - expected) < 1e-9)
    if not ok:
        failures += 1
        print(f"  FAIL  {label}: expected {expected!r}, got {actual!r}")
    else:
        print(f"  ok    {label} = {actual!r}")


def base(**over) -> RawObservation:
    values = {
        "pm25": 80.0, "pm10": 120.0, "no2": 40.0, "so2": 20.0,
        "co": 1500.0, "o3": 60.0, "nh3": 30.0,
    }
    weather = {"temperature": 22.0, "humidity": 60.0, "windSpeed": 7.2}
    units = {
        "pm25": "μg/m³", "pm10": "μg/m³", "no2": "μg/m³", "so2": "μg/m³",
        "co": "μg/m³", "o3": "μg/m³", "nh3": "μg/m³",
        "temperature": "°C", "humidity": "%", "windSpeed": "km/h",
    }
    data = {
        "station_ref": "delhi",
        "observed_at_raw": "2026-11-27T10:00",
        "utc_offset_seconds": 19800,
        "values": values,
        "weather": weather,
        "reported_aqi": None,
        "units": units,
        "source_record_id": "test:1",
        "payload": {},
        "source": "open-meteo-cams",
    }
    data.update(over)
    return RawObservation(**data)


NOW = datetime(2026, 11, 27, 12, 0, tzinfo=timezone.utc).timestamp() * 1000.0

print("\nCPCB sub-index breakpoints")
eq("PM2.5 0 -> 0", sub_index_for("pm25", 0), 0)
eq("PM2.5 30 -> 50", sub_index_for("pm25", 30), 50)
eq("PM2.5 45 -> 75", sub_index_for("pm25", 45), 75)
eq("PM2.5 60 -> 100", sub_index_for("pm25", 60), 100)
eq("PM2.5 90 -> 200", sub_index_for("pm25", 90), 200)
eq("PM2.5 120 -> 300", sub_index_for("pm25", 120), 300)
eq("PM2.5 250 -> 400", sub_index_for("pm25", 250), 400)
eq("PM2.5 500 -> 500", sub_index_for("pm25", 500), 500)
eq("PM2.5 999 clamps at 500", sub_index_for("pm25", 999), 500)
eq("PM10 50 -> 50", sub_index_for("pm10", 50), 50)
eq("PM10 175 -> 150", sub_index_for("pm10", 175), 150)
eq("NO2 40 -> 50", sub_index_for("no2", 40), 50)
eq("SO2 380 -> 200", sub_index_for("so2", 380), 200)
eq("CO 1 mg/m3 -> 50", sub_index_for("co", 1), 50)
eq("CO 2 mg/m3 -> 100", sub_index_for("co", 2), 100)
eq("O3 100 -> 100", sub_index_for("o3", 100), 100)
eq("NH3 200 -> 50", sub_index_for("nh3", 200), 50)
eq("null -> None", sub_index_for("pm25", None), None)
eq("negative -> None", sub_index_for("pm25", -5), None)

print("\nAggregate index")
good = compute_aqi({"pm25": 20, "pm10": 40, "no2": 20})
eq("all low -> 40 (PM10 dominant)", [good["aqi"], good["dominantPollutant"]], [40, "pm10"])
eq("category Good", good["category"]["key"], "good")

severe = compute_aqi({"pm25": 260, "pm10": 180, "no2": 60})
eq("PM2.5 dominates at 404", [severe["aqi"], severe["dominantPollutant"]], [404, "pm25"])
eq("category Severe", severe["category"]["key"], "severe")

insufficient = compute_aqi({"pm25": 80, "pm10": 120})
eq("two pollutants -> no index", insufficient["aqi"], None)
eq("flagged insufficient", insufficient["insufficient"], True)
eq("dominant still reported", insufficient["dominantPollutant"], "pm25")
eq("no concentrations -> no index", compute_aqi({})["aqi"], None)

print("\nCategory boundaries")
eq("50 is Good", category_for(50)["key"], "good")
eq("51 is Satisfactory", category_for(51)["key"], "satisfactory")
eq("100 is Satisfactory", category_for(100)["key"], "satisfactory")
eq("101 is Moderate", category_for(101)["key"], "moderate")
eq("201 is Poor", category_for(201)["key"], "poor")
eq("301 is Very Poor", category_for(301)["key"], "veryPoor")
eq("401 is Severe", category_for(401)["key"], "severe")

print("\nTimezone + units")
ok = process_record(base(), NOW)
eq("IST 10:00 -> 04:30Z", ok["observedAt"], "2026-11-27T04:30:00.000Z")
eq("CO 1500 µg/m³ -> 1.5 mg/m³", ok["values"]["co"], 1.5)
eq("wind 7.2 km/h -> 2 m/s", ok["values"]["windSpeed"], 2.0)
eq("two conversions logged", len(ok["conversions"]), 2)
eq("status accepted", ok["status"], "accepted")

print("\nHard rejections")
future = process_record(base(observed_at_raw="2027-01-01T00:00"), NOW)
eq("future timestamp rejected", future["status"], "rejected")
eq("reason FUTURE_TIMESTAMP", future["issues"][0]["code"], "FUTURE_TIMESTAMP")

empty = process_record(base(values={}), NOW)
eq("no pollutant values rejected", empty["status"], "rejected")
eq("reason NO_POLLUTANT_VALUES", any(i["code"] == "NO_POLLUTANT_VALUES" for i in empty["issues"]), True)

bad_date = process_record(base(observed_at_raw="not-a-date"), NOW)
eq("unparseable timestamp rejected", bad_date["status"], "rejected")
eq("reason MISSING_TIMESTAMP", bad_date["issues"][0]["code"], "MISSING_TIMESTAMP")

print("\nValue-level guards")
negative = process_record(base(values={"pm25": -12, "pm10": 120, "no2": 40}), NOW)
eq("negative PM2.5 dropped", negative["values"]["pm25"], None)
eq("NEGATIVE_VALUE recorded", any(i["code"] == "NEGATIVE_VALUE" for i in negative["issues"]), True)
eq("record still accepted", negative["status"], "accepted")

inconsistent = process_record(base(values={"pm25": 400, "pm10": 100, "no2": 40, "so2": 20}), NOW)
eq("PM2.5 > PM10 dropped", inconsistent["values"]["pm25"], None)
eq("PM25_EXCEEDS_PM10 recorded", any(i["code"] == "PM25_EXCEEDS_PM10" for i in inconsistent["issues"]), True)

humidity = process_record(base(weather={"temperature": 30, "humidity": 104, "windSpeed": 3}), NOW)
eq("humidity 104 clamped to 100", humidity["values"]["humidity"], 100)
eq("correction recorded", any(c["code"] == "HUMIDITY_CLAMPED" for c in humidity["corrections"]), True)
eq("status corrected", humidity["status"], "corrected")

absurd = process_record(base(weather={"temperature": 30, "humidity": 180, "windSpeed": 3}), NOW)
eq("humidity 180 dropped", absurd["values"]["humidity"], None)
eq("OUT_OF_RANGE for absurd humidity", any(i["code"] == "OUT_OF_RANGE" for i in absurd["issues"]), True)

out_of_range = process_record(base(values={"pm25": 99999, "pm10": 120, "no2": 40}), NOW)
eq("out-of-range value dropped", out_of_range["values"]["pm25"], None)
eq("OUT_OF_RANGE recorded", any(i["code"] == "OUT_OF_RANGE" for i in out_of_range["issues"]), True)

print("\nDuplicate identity")
a = process_record(base(), NOW)
b = process_record(base(source_record_id="different-id"), NOW)
eq("hash ignores source record id", a["rawHash"] == b["rawHash"], True)
c = process_record(base(observed_at_raw="2026-11-27T11:00"), NOW)
eq("hash changes with timestamp", a["rawHash"] == c["rawHash"], False)
eq("hash format is 32 hex", len(a["rawHash"]), 32)

print("\nDEMO DATA conventions")
demo = extract_demo([{"id": "delhi", "city": "Delhi", "lat": 28.6139, "lon": 77.209}], 1)
sample = demo["observations"][0]
eq("demo emits IST wall-clock hours", sample.observed_at_raw.endswith(":00"), True)
eq("demo carries the IST offset", sample.utc_offset_seconds, 19800)
demo_proc = process_record(sample, datetime.now(timezone.utc).timestamp() * 1000)
eq("demo normalises to :30Z like live", str(demo_proc["observedAt"]).endswith(":30:00.000Z"), True)
eq("demo source is demo-seed", sample.source, "demo-seed")

print("\nSchema parity with server/db.ts")
with tempfile.TemporaryDirectory() as tmp:
    conn = connect(Path(tmp) / "check.db")
    for table, expected in EXPECTED_COLUMNS.items():
        actual = [r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()]
        eq(f"{table} columns", actual, expected)
    conn.close()

print(f"\n{failures} check(s) failed\n" if failures else "\nAll ETL checks passed\n")
sys.exit(1 if failures else 0)
