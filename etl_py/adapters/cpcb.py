"""CPCB CAAQMS connector — port of server/etl/adapters/cpcb.ts.

The public feed is long-format (one row per pollutant per station per
timestamp) and carries no coordinates, so stations are only ingested when
they exist in `data/cpcb-stations.csv`. Nothing is geocoded or guessed.
"""

from __future__ import annotations

import csv
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Dict, List, Optional

from ..config import CPCB_NOTES, CPCB_REGISTRY
from ..transform import RawObservation

BASE = "https://api.data.gov.in/resource/3b01bcb8-0b14-4abf-b6f2-c1bfd384ba69"
POLLUTANT_MAP = {
    "PM2.5": "pm25",
    "PM2_5": "pm25",
    "PM10": "pm10",
    "NO2": "no2",
    "SO2": "so2",
    "CO": "co",
    "OZONE": "o3",
    "O3": "o3",
    "NH3": "nh3",
}
_TIME_RE = re.compile(r"^(\d{2})-(\d{2})-(\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?$")


def slug(text: str) -> str:
    return re.sub(r"(^-|-$)", "", re.sub(r"[^a-z0-9]+", "-", text.lower()))


def load_registry() -> List[dict]:
    if not CPCB_REGISTRY.exists():
        return []
    with CPCB_REGISTRY.open("r", encoding="utf-8-sig", newline="") as fh:
        reader = csv.DictReader(fh)
        if not reader.fieldnames:
            return []
        header = {h.strip().lower(): h for h in reader.fieldnames}
        if "station" not in header or "lat" not in header or "lon" not in header:
            return []
        rows: List[dict] = []
        for raw in reader:
            station = (raw.get(header["station"]) or "").strip()
            try:
                lat = float(raw.get(header["lat"]) or "")
                lon = float(raw.get(header["lon"]) or "")
            except ValueError:
                continue
            if not station:
                continue
            rows.append({
                "station": station,
                "city": (raw.get(header.get("city", "")) or "").strip(),
                "state": (raw.get(header.get("state", "")) or "").strip(),
                "lat": lat,
                "lon": lon,
                "station_code": (raw.get(header.get("station_code", "")) or "").strip(),
            })
        return rows


def _parse_time(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    m = _TIME_RE.match(raw.strip())
    if not m:
        try:
            dt = datetime.fromisoformat(raw.strip().replace("Z", "+00:00"))
            return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
        except ValueError:
            return None
    dd, mm, yyyy, hh, minute, ss = m.groups()
    return f"{yyyy}-{mm}-{dd}T{hh}:{minute}:{ss or '00'}"


def _get(url: str) -> dict:
    req = urllib.request.Request(url, headers={"user-agent": "vayu-aqi/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        raise RuntimeError(f"CPCB feed {err.code} {err.reason}") from err
    except urllib.error.URLError as err:
        raise RuntimeError(f"CPCB feed unreachable: {err.reason}") from err


def extract_cpcb(registry: Optional[List[dict]] = None) -> dict:
    key = os.environ.get("CPCB_API_KEY")
    if not key:
        raise RuntimeError("CPCB_API_KEY is not configured")
    reg = registry if registry is not None else load_registry()
    if not reg:
        raise RuntimeError("data/cpcb-stations.csv registry is missing or empty")

    by_station = {r["station"].lower(): r for r in reg}
    records: List[dict] = []
    offset = 0
    limit = 1000
    for _ in range(20):
        url = f"{BASE}?api-key={urllib.parse.quote(key)}&format=json&limit={limit}&offset={offset}"
        payload = _get(url)
        batch = payload.get("records") or []
        records.extend(batch)
        if len(batch) < limit:
            break
        offset += limit

    grouped: Dict[str, dict] = {}
    for rec in records:
        station = (rec.get("station") or "").strip()
        entry_reg = by_station.get(station.lower())
        if not entry_reg:
            continue
        when = _parse_time(rec.get("last_update"))
        group_key = f"{entry_reg['station']}|{when or rec.get('last_update') or ''}"
        entry = grouped.get(group_key)
        if entry is None:
            entry = {"registry": entry_reg, "time": when, "values": {}, "units": {}, "reported": None, "raw": []}
            grouped[group_key] = entry
        entry["raw"].append(rec)

        pid = (rec.get("pollutant_id") or "").strip().upper()
        try:
            avg = float(rec.get("pollutant_avg"))
        except (TypeError, ValueError):
            avg = None
        if pid == "AQI":
            if avg is not None:
                entry["reported"] = int(round(avg))
            continue
        field_name = POLLUTANT_MAP.get(pid)
        if not field_name or avg is None:
            continue
        entry["values"][field_name] = avg
        entry["units"][field_name] = rec.get("pollutant_unit") or "µg/m³"

    observations: List[RawObservation] = []
    for entry in grouped.values():
        if not entry["time"]:
            continue
        r = entry["registry"]
        observations.append(
            RawObservation(
                station_ref=f"cpcb-{slug(r['city'] or r['state'])}-{slug(r['station'])}",
                observed_at_raw=entry["time"],
                # The feed publishes IST wall-clock without an offset.
                utc_offset_seconds=19800,
                values=entry["values"],
                weather={},
                reported_aqi=entry["reported"],
                units=entry["units"],
                source_record_id=f"cpcb:{slug(r['station'])}:{entry['time']}",
                payload={
                    "station": r["station"],
                    "city": r["city"],
                    "state": r["state"],
                    "last_update": entry["time"],
                    "rows": entry["raw"],
                },
                source="cpcb",
            )
        )

    return {
        "source": "cpcb",
        "observations": observations,
        "warnings": [] if observations else ["CPCB feed returned no rows for the configured station registry."],
        "elevationByStation": {},
    }


def stations_from_registry(registry: Optional[List[dict]] = None) -> List[dict]:
    reg = registry if registry is not None else load_registry()
    return [
        {
            "id": f"cpcb-{slug(r['city'] or r['state'])}-{slug(r['station'])}",
            "name": r["station"],
            "city": r["city"],
            "state": r["state"],
            "lat": r["lat"],
            "lon": r["lon"],
            "stationType": "cpcb-caaqms",
            "agency": "Central Pollution Control Board",
            "source": "cpcb",
            "sourceLabel": "CPCB CAAQMS",
            "stationCode": r["station_code"],
            "notes": CPCB_NOTES,
            "isDemo": False,
        }
        for r in reg
    ]
