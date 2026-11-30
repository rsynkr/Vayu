"""Live upstream connector — Copernicus CAMS via Open-Meteo.

Port of server/etl/adapters/openMeteo.ts. Multi-location requests keep the
number of upstream calls low; only hours that have already started are emitted.
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from ..config import DEFAULTS
from ..transform import RawObservation

AQ_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
WX_URL = "https://api.open-meteo.com/v1/forecast"
AQ_VARS = "pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,ammonia"
WX_VARS = "temperature_2m,relative_humidity_2m,wind_speed_10m"


def _get_json(url: str, attempt: int = 0) -> Any:
    req = urllib.request.Request(url, headers={"user-agent": "vayu-aqi/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        if err.code == 429 and attempt < 2:
            time.sleep(1.6 * (attempt + 1))
            return _get_json(url, attempt + 1)
        body = err.read().decode("utf-8", "replace")[:220]
        raise RuntimeError(f"Upstream {err.code} {err.reason}: {body}") from err
    except urllib.error.URLError as err:
        raise RuntimeError(f"Upstream unreachable: {err.reason}") from err


def _chunk(items: List[Any], size: int) -> List[List[Any]]:
    return [items[i:i + size] for i in range(0, len(items), size)]


def extract_open_meteo(cities: List[dict], past_days: Optional[int] = None) -> dict:
    days = DEFAULTS["past_days"] if past_days is None else past_days
    warnings: List[str] = []
    observations: List[RawObservation] = []
    elevation: Dict[str, Optional[float]] = {}
    batches = _chunk(cities, DEFAULTS["batch_size"])
    cutoff_ms = datetime.now(timezone.utc).timestamp() * 1000.0

    def handle_batch(batch: List[dict]) -> None:
        lat = ",".join(f"{c['lat']:.4f}" for c in batch)
        lon = ",".join(f"{c['lon']:.4f}" for c in batch)
        common = (
            f"latitude={lat}&longitude={lon}&past_days={days}&forecast_days=1"
            "&timezone=Asia%2FKolkata"
        )
        aq_url = f"{AQ_URL}?{common}&hourly={AQ_VARS}"
        wx_url = f"{WX_URL}?{common}&hourly={WX_VARS}"

        # Air quality and weather are independent requests; run them together
        # so each batch costs one round-trip instead of two.
        with ThreadPoolExecutor(max_workers=2) as pair:
            aq_future = pair.submit(_get_json, aq_url)
            wx_future = pair.submit(_get_json, wx_url)
            aq_res = aq_future.result()
            try:
                wx_res = wx_future.result()
            except Exception as err:  # weather is optional
                warnings.append(f"Weather layer unavailable for a batch: {err}")
                wx_res = []

        aq_list = aq_res if isinstance(aq_res, list) else [aq_res]
        wx_list = wx_res if isinstance(wx_res, list) else ([wx_res] if wx_res else [])

        for idx, city in enumerate(batch):
            aq = aq_list[idx] if idx < len(aq_list) else None
            if not aq or not aq.get("hourly", {}).get("time"):
                warnings.append(f"No air-quality payload returned for {city['city']}")
                continue
            if aq.get("error"):
                warnings.append(f"{city['city']}: {aq.get('reason', 'upstream error')}")
                continue

            elevation[city["id"]] = aq.get("elevation")

            wx = wx_list[idx] if idx < len(wx_list) else None
            wx_index: Dict[str, int] = {}
            if wx and wx.get("hourly", {}).get("time"):
                for i, t in enumerate(wx["hourly"]["time"]):
                    wx_index[str(t)] = i

            units = aq.get("hourly_units") or {}
            offset = int(aq.get("utc_offset_seconds") or 19800)
            times = aq["hourly"]["time"]

            for i, t_raw in enumerate(times):
                t = str(t_raw)
                # Only ingest hours that have actually started. forecast_days=1
                # exists so the current hour is included; later values are
                # predictions and must never carry an observed timestamp.
                try:
                    parsed_ms = datetime.fromisoformat(t.replace(" ", "T")).replace(
                        tzinfo=timezone.utc
                    ).timestamp() * 1000.0 - offset * 1000.0
                except ValueError:
                    parsed_ms = cutoff_ms + 1
                if parsed_ms > cutoff_ms:
                    continue

                def pick(key: str) -> Optional[float]:
                    series = aq["hourly"].get(key) or []
                    v = series[i] if i < len(series) else None
                    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None

                def wx_pick(key: str) -> Optional[float]:
                    wi = wx_index.get(t)
                    if wi is None or not wx:
                        return None
                    series = wx["hourly"].get(key) or []
                    v = series[wi] if wi < len(series) else None
                    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None

                values = {
                    "pm25": pick("pm2_5"),
                    "pm10": pick("pm10"),
                    "no2": pick("nitrogen_dioxide"),
                    "so2": pick("sulphur_dioxide"),
                    "co": pick("carbon_monoxide"),
                    "o3": pick("ozone"),
                    "nh3": pick("ammonia"),
                }
                weather = {
                    "temperature": wx_pick("temperature_2m"),
                    "humidity": wx_pick("relative_humidity_2m"),
                    "windSpeed": wx_pick("wind_speed_10m"),
                }
                obs_units = {
                    "pm25": units.get("pm2_5", "μg/m³"),
                    "pm10": units.get("pm10", "μg/m³"),
                    "no2": units.get("nitrogen_dioxide", "μg/m³"),
                    "so2": units.get("sulphur_dioxide", "μg/m³"),
                    "co": units.get("carbon_monoxide", "μg/m³"),
                    "o3": units.get("ozone", "μg/m³"),
                    "nh3": units.get("ammonia", "μg/m³"),
                    "temperature": (wx or {}).get("hourly_units", {}).get("temperature_2m", "°C"),
                    "humidity": (wx or {}).get("hourly_units", {}).get("relative_humidity_2m", "%"),
                    "windSpeed": (wx or {}).get("hourly_units", {}).get("wind_speed_10m", "km/h"),
                }
                payload = {
                    "stationRef": city["id"],
                    "time": t,
                    "timezone": "Asia/Kolkata",
                    "utcOffsetSeconds": offset,
                    "values": values,
                    "weather": {
                        "temperature_2m": weather["temperature"],
                        "relative_humidity_2m": weather["humidity"],
                        "wind_speed_10m": weather["windSpeed"],
                    },
                    "units": units,
                    "latitude": aq.get("latitude"),
                    "longitude": aq.get("longitude"),
                    "elevation": aq.get("elevation"),
                    "model": "cams_global",
                }
                observations.append(
                    RawObservation(
                        station_ref=city["id"],
                        observed_at_raw=t,
                        utc_offset_seconds=offset,
                        values=values,
                        weather=weather,
                        reported_aqi=None,
                        units=obs_units,
                        source_record_id=f"om:{city['id']}:{t}",
                        payload=payload,
                        source="open-meteo-cams",
                    )
                )

    with ThreadPoolExecutor(max_workers=DEFAULTS["concurrency"]) as pool:
        list(pool.map(handle_batch, batches))

    return {
        "source": "open-meteo-cams",
        "observations": observations,
        "warnings": warnings,
        "elevationByStation": elevation,
    }
