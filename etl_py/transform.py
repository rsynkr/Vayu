"""Normalisation + validation — port of server/etl/transform.ts.

Pure functions: the same raw record always produces the same processed record,
which is what makes the raw → processed lineage auditable.
"""

from __future__ import annotations

import hashlib
import math
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from .aqi import round_to
from .config import POLLUTANT_KEYS, POLLUTANTS, WEATHER

_AWARE_SUFFIX = re.compile(r"(?:Z|[+-]\d{2}:?\d{2})$")


@dataclass
class RawObservation:
    station_ref: str
    observed_at_raw: str
    utc_offset_seconds: int
    values: Dict[str, Optional[float]]
    weather: Dict[str, Optional[float]]
    reported_aqi: Optional[float]
    units: Dict[str, Optional[str]]
    source_record_id: str
    payload: Any
    source: str
    # Optional extras used by the load stage only.
    extra: Dict[str, Any] = field(default_factory=dict)


def iso_z(dt: datetime) -> str:
    dt = dt.astimezone(timezone.utc)
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


def iso_to_ms(iso: str) -> float:
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp() * 1000.0


def normalize_timestamp(raw: str, utc_offset_seconds: int) -> Optional[str]:
    if not raw:
        return None
    s = raw.strip()
    try:
        if _AWARE_SUFFIX.search(s):
            dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        else:
            dt = datetime.fromisoformat(s.replace(" ", "T")).replace(tzinfo=timezone.utc)
            dt = dt - timedelta(seconds=utc_offset_seconds)
    except ValueError:
        return None
    return iso_z(dt)


def raw_hash(station_ref: str, observed_at_raw: str, source: str) -> str:
    return hashlib.sha256(f"{source}|{station_ref}|{observed_at_raw}".encode("utf-8")).hexdigest()[:32]


def _jstr(value: Any) -> str:
    """Stringify like JavaScript for messages/issue values."""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float):
        if math.isnan(value):
            return "NaN"
        if math.isinf(value):
            return "Infinity" if value > 0 else "-Infinity"
        if value.is_integer():
            return str(int(value))
    return str(value)


def _to_canonical(field_name: str, value: float, unit: Optional[str]):
    u = (unit or "").lower().replace(" ", "")
    if field_name == "co":
        if "ug" in u or "µg" in u or "μg" in u:
            return value / 1000.0, "CO µg/m³ → mg/m³ (÷1000)"
        return value, None
    if field_name == "windSpeed":
        if "km/h" in u or "kmh" in u or "kph" in u:
            return value / 3.6, "Wind km/h → m/s (÷3.6)"
        return value, None
    if field_name == "humidity":
        if u in ("fraction", "0-1"):
            return value * 100.0, "Humidity fraction → % (×100)"
        return value, None
    if field_name == "temperature":
        if u == "k" or "kelvin" in u:
            return value - 273.15, "Temperature K → °C (−273.15)"
        return value, None
    return value, None


def _issue(code: str, field_name: Optional[str], severity: str, message: str,
           original: Any = None, corrected: Any = None) -> dict:
    return {
        "code": code,
        "field": field_name,
        "severity": severity,
        "message": message,
        "originalValue": None if original is None else _jstr(original),
        "correctedValue": None if corrected is None else _jstr(corrected),
    }


def process_record(raw: RawObservation, now_ms: float) -> dict:
    issues: List[dict] = []
    corrections: List[dict] = []
    conversions: List[dict] = []
    rejected = False
    reject_reason: Optional[str] = None
    observed_at = normalize_timestamp(raw.observed_at_raw, raw.utc_offset_seconds)

    if not observed_at:
        issues.append(_issue("MISSING_TIMESTAMP", "observedAt", "critical",
                             f'Unparseable timestamp "{raw.observed_at_raw}"', raw.observed_at_raw))
        rejected = True
        reject_reason = "Unparseable timestamp"
    elif iso_to_ms(observed_at) > now_ms + 2 * 3_600_000:
        issues.append(_issue("FUTURE_TIMESTAMP", "observedAt", "critical",
                             f"Timestamp {observed_at} is more than 2h in the future", raw.observed_at_raw))
        rejected = True
        reject_reason = "Future timestamp"

    values: Dict[str, Optional[float]] = {k: None for k in POLLUTANTS}
    values.update({"temperature": None, "humidity": None, "windSpeed": None})

    def assign(name: str, unit: Optional[str]) -> None:
        nonlocal rejected
        if rejected:
            return
        supplied = raw.values.get(name)
        if supplied is None:
            supplied = raw.weather.get(name)
        if supplied is None:
            return
        if isinstance(supplied, bool) or not isinstance(supplied, (int, float)) or not math.isfinite(supplied):
            issues.append(_issue("NON_NUMERIC", name, "high", f"Non-numeric value for {name}", supplied))
            return

        meta = POLLUTANTS.get(name) or WEATHER[name]
        minimum = float(meta["min"])
        maximum = float(meta["max"])
        decimals = int(meta["decimals"])

        if supplied < 0 and minimum >= 0:
            issues.append(_issue("NEGATIVE_VALUE", name, "high", f"Negative {name} rejected", supplied, "null"))
            return

        canonical, conversion = _to_canonical(name, float(supplied), unit)
        if conversion:
            conversions.append(_issue(
                "CO_UNIT_CONVERTED" if name == "co" else "UNIT_CONVERTED",
                name,
                "low",
                conversion,
                f"{_jstr(supplied)} {unit or ''}".strip(),
                f"{round_to(canonical, decimals)} {POLLUTANTS.get(name, {}).get('unit', '')}".strip(),
            ))

        value = canonical

        # Small humidity excursions are clamped and logged; beyond the
        # tolerance they are genuinely out of range.
        if name == "humidity" and (value < 0 or value > 100) and -5 <= value <= 105:
            clamped = max(0.0, min(100.0, value))
            corrections.append(_issue("HUMIDITY_CLAMPED", name, "medium",
                                      "Relative humidity clamped to physical bound", value, clamped))
            value = clamped

        if value < minimum or value > maximum:
            issues.append(_issue("OUT_OF_RANGE", name, "high",
                                 f"{name} {_jstr(value)} outside plausible envelope [{_jstr(minimum)}, {_jstr(maximum)}]",
                                 supplied, "null"))
            return

        values[name] = round_to(value, decimals)

    for key in POLLUTANT_KEYS:
        assign(key, raw.units.get(key))
    assign("temperature", raw.units.get("temperature"))
    assign("humidity", raw.units.get("humidity"))
    assign("windSpeed", raw.units.get("windSpeed"))

    # --- Cross-field physical consistency ---------------------------------
    if values["pm25"] is not None and values["pm10"] is not None and values["pm25"] > values["pm10"]:
        issues.append(_issue("PM25_EXCEEDS_PM10", "pm25", "high",
                             f"PM2.5 ({_jstr(values['pm25'])}) exceeds PM10 ({_jstr(values['pm10'])}); PM2.5 set aside",
                             values["pm25"], "null"))
        values["pm25"] = None

    if values["co"] is not None and values["co"] > 40:
        issues.append(_issue("CO_UNIT_SUSPECT", "co", "medium",
                             f"CO {_jstr(values['co'])} mg/m³ implausible; source magnitude suggests a unit mismatch",
                             raw.values.get("co")))
        values["co"] = None

    pollutant_count = sum(1 for k in POLLUTANT_KEYS if values[k] is not None)
    if not rejected and pollutant_count == 0:
        issues.append(_issue("NO_POLLUTANT_VALUES", None, "critical",
                             "Record contains no usable pollutant concentration"))
        rejected = True
        reject_reason = "No usable pollutant values"

    if not rejected and pollutant_count < 3:
        issues.append(_issue("PARTIAL_RECORD", None, "low",
                             f"{pollutant_count} pollutant(s) present; CPCB index requires at least 3"))

    status = "rejected" if rejected else ("corrected" if corrections else "accepted")

    return {
        "raw": raw,
        "observedAt": observed_at,
        "values": values,
        "issues": issues,
        "conversions": conversions,
        "corrections": corrections,
        "status": status,
        "rejectReason": reject_reason,
        "rawHash": raw_hash(raw.station_ref, raw.observed_at_raw, raw.source),
    }
