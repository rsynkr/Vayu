"""ETL orchestrator — extract → normalise → validate → de-duplicate → AQI → load.

Port of server/etl/pipeline.ts. Every raw record is persisted with a content
hash; every processed observation keeps a foreign key back to the raw row that
produced it and to every validation issue raised against it.
"""

from __future__ import annotations

import json
import math
import os
import sqlite3
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from .adapters.cpcb import extract_cpcb, load_registry, stations_from_registry
from .adapters.demo import extract_demo
from .adapters.open_meteo import extract_open_meteo
from .aqi import compute_aqi, js_round
from .config import (
    CAMS_NOTES,
    DEFAULTS,
    DEMO_NOTES,
    POLLUTANTS,
    SOURCE_LABELS,
)
from .db import connect, map_run, now_iso, seed_stations, set_meta
from .transform import RawObservation, iso_to_ms, process_record

CITIES_PATH = Path(__file__).resolve().parent / "cities.json"
MAX_LOG_LINES = 60


def load_cities() -> List[dict]:
    with CITIES_PATH.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def _city_coords(cities: List[dict]) -> List[dict]:
    return [{"id": c["id"], "city": c["city"], "lat": c["lat"], "lon": c["lon"]} for c in cities]


def _station_seeds(cities: List[dict], elevations: Optional[Dict[str, Any]], demo: bool) -> List[dict]:
    seeds: List[dict] = []
    by_id = {c["id"]: c for c in cities}
    for cid, city in by_id.items():
        seeds.append({
            "id": city["id"],
            "name": f"{city['city']} grid cell",
            "city": city["city"],
            "state": city["state"],
            "lat": city["lat"],
            "lon": city["lon"],
            "stationType": "demo-grid" if demo else "cams-model-grid",
            "agency": "Synthetic (DEMO DATA)" if demo else "Copernicus CAMS / Open-Meteo",
            "source": "demo-seed" if demo else "open-meteo-cams",
            "sourceLabel": SOURCE_LABELS["demo-seed" if demo else "open-meteo-cams"],
            "stationCode": f"{'DEMO' if demo else 'CAMS'}-{city['code']}",
            "elevationM": (elevations or {}).get(cid),
            "notes": DEMO_NOTES if demo else CAMS_NOTES,
            "isDemo": demo,
        })
    return seeds


def _json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def run_etl(
    source: str = "auto",
    days: Optional[int] = None,
    incremental: bool = False,
    allow_fallback: bool = True,
    log=None,
) -> dict:
    started_at = now_iso()
    t0 = time.time()
    log_lines: List[str] = []
    warnings: List[str] = []
    requested = source or "auto"
    requested_days = int(days if days is not None else DEFAULTS["past_days"])
    window_days = requested_days

    def log_line(message: str) -> None:
        stamped = f"{datetime.now(timezone.utc).strftime('%H:%M:%S')}  {message}"
        log_lines.append(stamped)
        if len(log_lines) > MAX_LOG_LINES:
            del log_lines[0]
        if log is not None:
            log(stamped)

    conn = connect()
    try:
        # Abandon any run that never finished (process killed mid-load).
        conn.execute(
            "UPDATE etl_runs SET status = 'aborted', finished_at = ? WHERE status = 'running'",
            (started_at,),
        )
        conn.commit()
        run_id = conn.execute(
            "INSERT INTO etl_runs (started_at, source, status, log_json) VALUES (?, ?, 'running', '[]')",
            (started_at, requested),
        ).lastrowid
        conn.commit()
    except Exception:
        conn.close()
        raise

    if incremental:
        row = conn.execute("SELECT MAX(observed_at) AS m FROM observations").fetchone()
        last = row["m"] if row else None
        gap_hours = (
            (datetime.now(timezone.utc).timestamp() * 1000.0 - iso_to_ms(last)) / 3_600_000
            if last else requested_days * 24
        )
        window_days = max(1, min(92, math.ceil(gap_hours / 24) + 1))

    log_line(f"ETL run #{run_id} started (requested source: {requested}, window: {window_days}d"
             + (", incremental)" if incremental else ")"))

    cities = _city_coords(load_cities())
    extract: Optional[dict] = None
    used_source = requested

    def try_cpcb() -> dict:
        registry = load_registry()
        if not os.environ.get("CPCB_API_KEY"):
            raise RuntimeError("CPCB_API_KEY not configured")
        if not registry:
            raise RuntimeError("CPCB station registry not found (data/cpcb-stations.csv)")
        log_line(f"Extracting from CPCB registry ({len(registry)} stations)")
        result = extract_cpcb(registry)
        seed_stations(conn, stations_from_registry(registry))
        return result

    def try_open_meteo() -> dict:
        log_line(f"Extracting CAMS hourly concentrations for {len(cities)} city grid points ({window_days}d)")
        result = extract_open_meteo(cities, window_days)
        for w in result.get("warnings", []):
            warnings.append(w)
            log_line(f"warn: {w}")
        seed_stations(conn, _station_seeds(load_cities(), result.get("elevationByStation"), demo=False))
        return result

    def demo_result() -> dict:
        return extract_demo(cities, min(window_days, 45))

    try:
        if requested == "cpcb":
            extract = try_cpcb()
        elif requested == "demo-seed":
            extract = demo_result()
        elif requested == "open-meteo-cams":
            extract = try_open_meteo()
        else:
            try:
                extract = try_cpcb()
            except Exception as err:
                log_line(f"CPCB unavailable: {err}")
                try:
                    extract = try_open_meteo()
                except Exception as err2:
                    log_line(f"CAMS unavailable: {err2}")
                    if not allow_fallback:
                        raise
                    extract = demo_result()
                    log_line("Falling back to the labelled DEMO DATA generator")
        if extract is None:
            raise RuntimeError("Extractor returned no result")
        used_source = extract["source"]

        # --- DEMO DATA isolation -----------------------------------------
        # Synthetic readings exist to bootstrap an empty database. They must
        # never be averaged with live measurements, so the two modes cannot
        # coexist in one dataset.
        live_rows = conn.execute(
            """SELECT COUNT(*) AS n FROM observations o
               JOIN raw_observations r ON r.id = o.raw_id
               WHERE r.source <> 'demo-seed'"""
        ).fetchone()["n"]
        demo_rows = conn.execute(
            """SELECT COUNT(*) AS n FROM observations o
               JOIN raw_observations r ON r.id = o.raw_id
               WHERE r.source = 'demo-seed'"""
        ).fetchone()["n"]

        if used_source == "demo-seed":
            if live_rows > 0:
                raise RuntimeError(
                    "Live observations already exist; refusing to add DEMO DATA. "
                    "Reset the database (npm run db:reset) if you really want synthetic data."
                )
            seed_stations(conn, _station_seeds(load_cities(), None, demo=True))
        elif demo_rows > 0:
            log_line(f"Purging {demo_rows:,} DEMO observations before live ingest")
            conn.execute(
                "DELETE FROM validation_issues WHERE raw_id IN (SELECT id FROM raw_observations WHERE source='demo-seed')"
            )
            conn.execute(
                "DELETE FROM observations WHERE raw_id IN (SELECT id FROM raw_observations WHERE source='demo-seed')"
            )
            conn.execute("DELETE FROM raw_observations WHERE source='demo-seed'")
            conn.commit()
    except Exception as err:
        log_line(f"EXTRACT FAILED: {err}")
        conn.execute(
            "UPDATE etl_runs SET finished_at=?, status='failed', duration_ms=?, log_json=? WHERE id=?",
            (now_iso(), int((time.time() - t0) * 1000), _json(log_lines), run_id),
        )
        conn.commit()
        conn.close()
        raise

    observations: List[RawObservation] = extract["observations"]
    log_line(f"Extracted {len(observations):,} raw records from {used_source}")

    stations = {r["id"]: r for r in conn.execute("SELECT * FROM stations").fetchall()}
    # Loading every hash once is far cheaper than 80k indexed lookups and keeps
    # duplicate detection exact within the run.
    existing: Dict[str, int] = {
        r["raw_hash"]: r["id"] for r in conn.execute("SELECT id, raw_hash FROM raw_observations")
    }

    accepted = rejected = corrected = duplicates = incomplete = conversions = 0
    duplicates_retained = 0
    now_iso_value = now_iso()
    now_ms = time.time() * 1000.0
    batch_size = DEFAULTS["load_batch"]
    max_dup = DEFAULTS["max_duplicate_rows"]

    insert_raw_sql = """
    INSERT INTO raw_observations (station_id, station_ref, source, source_record_id, observed_at,
                                  ingested_at, status, raw_hash, payload_json, units_json, reject_reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """
    insert_obs_sql = """
    INSERT INTO observations (station_id, observed_at, pm25, pm10, no2, so2, co, o3, nh3,
                              temperature_c, humidity_pct, wind_speed_ms, aqi_reported, aqi_calculated,
                              aqi_category, dominant_pollutant, sub_indices_json, quality_flag, raw_id,
                              validated_at, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """
    insert_issue_sql = """
    INSERT INTO validation_issues (raw_id, observation_id, station_id, code, field, severity, message,
                                   original_value, corrected_value, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """

    total = len(observations)
    try:
        conn.execute("BEGIN")
        for index, raw in enumerate(observations):
            station = stations.get(raw.station_ref)
            processed = process_record(raw, now_ms)

            if station is None:
                raw_id = conn.execute(
                    insert_raw_sql,
                    (None, raw.station_ref, raw.source, raw.source_record_id, processed["observedAt"],
                     now_iso_value, "rejected", processed["rawHash"], _json(raw.payload),
                     _json(raw.units), "Unknown station reference"),
                ).lastrowid
                conn.execute(insert_issue_sql, (
                    raw_id, None, None, "MISSING_STATION", "stationRef", "critical",
                    f'No station registered for "{raw.station_ref}"', raw.station_ref, None, now_iso_value,
                ))
                rejected += 1
                continue

            key = processed["rawHash"]
            existing_id = existing.get(key)
            if existing_id is not None:
                duplicates += 1
                if duplicates_retained < max_dup:
                    dup_id = conn.execute(
                        insert_raw_sql,
                        (station["id"], raw.station_ref, raw.source, raw.source_record_id,
                         processed["observedAt"], now_iso_value, "duplicate", f"{key}-dup",
                         _json({"duplicateOf": existing_id, "sourceRecordId": raw.source_record_id,
                                "note": "Payload identical to an ingested record; not stored twice."}),
                         _json(raw.units),
                         "Duplicate of an existing (station, timestamp, source) record"),
                    ).lastrowid
                    conn.execute(insert_issue_sql, (
                        dup_id, None, station["id"], "DUPLICATE_RECORD", None, "critical",
                        "Identical content hash already present; not re-ingested", key, None, now_iso_value,
                    ))
                    duplicates_retained += 1
                continue

            status = processed["status"]
            raw_status = "rejected" if status == "rejected" else ("corrected" if status == "corrected" else "accepted")
            raw_id = conn.execute(
                insert_raw_sql,
                (station["id"], raw.station_ref, raw.source, raw.source_record_id,
                 processed["observedAt"], now_iso_value, raw_status, key,
                 _json(raw.payload), _json(raw.units), processed["rejectReason"]),
            ).lastrowid
            existing[key] = raw_id

            for issue in processed["issues"]:
                conn.execute(insert_issue_sql, (
                    raw_id, None, station["id"], issue["code"], issue["field"], issue["severity"],
                    issue["message"], issue["originalValue"], issue["correctedValue"], now_iso_value,
                ))
            for correction in processed["corrections"]:
                conn.execute(insert_issue_sql, (
                    raw_id, None, station["id"], correction["code"], correction["field"],
                    correction["severity"], correction["message"], correction["originalValue"],
                    correction["correctedValue"], now_iso_value,
                ))
            conversions += len(processed["conversions"])

            if status == "rejected":
                rejected += 1
                continue

            aqi_result = compute_aqi(processed["values"])
            flag = "valid"
            if aqi_result["aqi"] is None:
                flag = "incomplete"
            elif any(i["severity"] == "high" for i in processed["issues"]):
                flag = "suspect"
            elif processed["corrections"]:
                flag = "corrected"

            reported_raw = raw.reported_aqi
            reported = None
            if isinstance(reported_raw, (int, float)) and math.isfinite(reported_raw) and 0 <= reported_raw <= 500:
                reported = js_round(float(reported_raw))

            notes: List[str] = []
            if aqi_result["insufficient"] and aqi_result["pollutantsUsed"] > 0:
                notes.append(f"{aqi_result['pollutantsUsed']}/7 pollutants - CPCB minimum is 3")
            if raw.source == "demo-seed":
                notes.append("DEMO DATA")

            obs_id = conn.execute(
                insert_obs_sql,
                (
                    station["id"], processed["observedAt"],
                    processed["values"]["pm25"], processed["values"]["pm10"], processed["values"]["no2"],
                    processed["values"]["so2"], processed["values"]["co"], processed["values"]["o3"],
                    processed["values"]["nh3"], processed["values"]["temperature"],
                    processed["values"]["humidity"], processed["values"]["windSpeed"],
                    reported, aqi_result["aqi"],
                    aqi_result["category"]["key"] if aqi_result["category"] else None,
                    aqi_result["dominantPollutant"], _json(aqi_result["subIndices"]),
                    flag, raw_id, now_iso_value, " / ".join(notes) if notes else None,
                ),
            ).lastrowid

            if flag == "incomplete":
                incomplete += 1
            if status == "corrected":
                corrected += 1
            accepted += 1

            if processed["issues"]:
                conn.execute(
                    "UPDATE validation_issues SET observation_id = ? WHERE raw_id = ? AND observation_id IS NULL",
                    (obs_id, raw_id),
                )

            if (index + 1) % batch_size == 0:
                conn.commit()
                conn.execute("BEGIN")
                log_line(f"  loaded {index + 1:,} / {total:,}")

        conn.commit()
    except Exception as err:
        try:
            conn.rollback()
        except Exception:
            pass
        log_line(f"LOAD FAILED: {err}")
        conn.execute(
            "UPDATE etl_runs SET finished_at=?, status='failed', duration_ms=?, log_json=? WHERE id=?",
            (now_iso(), int((time.time() - t0) * 1000), _json(log_lines), run_id),
        )
        conn.commit()
        conn.close()
        raise

    duration_ms = int((time.time() - t0) * 1000)
    log_line(
        f"Load complete: {accepted:,} accepted / {corrected} corrected / {rejected} rejected / "
        f"{duplicates} duplicates / {incomplete} incomplete"
    )
    log_line(f"{conversions:,} unit standardisations applied (CO ug/m3 -> mg/m3, wind km/h -> m/s)")
    log_line(f"Run finished in {duration_ms / 1000:.1f}s")

    conn.execute(
        """UPDATE etl_runs SET finished_at=?, source=?, status='success', records_in=?, accepted=?,
           rejected=?, corrected=?, duplicates=?, conversions=?, duration_ms=?, log_json=? WHERE id=?""",
        (now_iso(), used_source, total, accepted, rejected, corrected, duplicates, conversions,
         duration_ms, _json(log_lines), run_id),
    )
    set_meta(conn, "last_run_id", str(run_id))
    set_meta(conn, "last_ingest_at", now_iso())
    conn.commit()

    row = conn.execute("SELECT * FROM etl_runs WHERE id = ?", (run_id,)).fetchone()
    summary = map_run(row)
    summary["warnings"] = warnings
    conn.close()
    return summary
