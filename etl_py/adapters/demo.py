"""DEMO DATA generator — port of server/etl/adapters/demo.ts.

Used only when every live source is unreachable. Every row is stored with
source = "demo-seed", the station is marked `is_demo`, and the UI shows a
persistent DEMO DATA banner. The generator injects deliberate data-quality
defects so validation and reject-tracking can be exercised end to end.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import List

from ..aqi import round_to
from ..transform import RawObservation

# The live adapter reports IST wall-clock hours, which normalise to :30 past the
# UTC hour. The demo generator must use the same convention, otherwise its rows
# interleave with real readings instead of colliding with them.
IST = timezone(timedelta(hours=5, minutes=30))


def _imul(a: int, b: int) -> int:
    return ((a & 0xFFFFFFFF) * (b & 0xFFFFFFFF)) & 0xFFFFFFFF


def _mulberry32(seed: int):
    state = seed & 0xFFFFFFFF

    def rnd() -> float:
        nonlocal state
        state = (state + 0x6D2B79F5) & 0xFFFFFFFF
        t = state
        t = _imul(t ^ (t >> 15), t | 1)
        t = (t ^ ((t + _imul(t ^ (t >> 7), t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

    return rnd


def _hash_string(text: str) -> int:
    h = 2166136261
    for ch in text:
        h ^= ord(ch)
        h = _imul(h, 16777619)
    return h & 0xFFFFFFFF


def extract_demo(cities: List[dict], past_days: int = 30) -> dict:
    observations: List[RawObservation] = []
    now = datetime.now(IST).replace(minute=0, second=0, microsecond=0)
    hours = past_days * 24

    seasonal = math.cos(((now.month - 1) / 12.0) * math.pi * 2)
    winter = (seasonal + 1) / 2

    for city in cities:
        rand = _mulberry32(_hash_string(city["id"]))
        lat_factor = max(0.0, (31 - city["lat"]) / 22.0)
        north_penalty = 1.0 if city["lat"] > 25 else 0.62
        base_pm25 = (38 + rand() * 42) * north_penalty * (0.7 + 0.85 * winter)

        for h in range(hours, -1, -1):
            ts = now - timedelta(hours=h)
            hour_local = (ts.hour + 5.5) % 24
            diurnal_pm = (
                1
                + 0.42 * math.exp(-((hour_local - 8) ** 2) / 10)
                + 0.5 * math.exp(-((hour_local - 20.5) ** 2) / 12)
            )
            diurnal_o3 = 0.55 + 0.75 * math.exp(-((hour_local - 15) ** 2) / 18)
            noise = 0.85 + rand() * 0.3
            day_wave = 0.9 + 0.16 * math.sin((h / 24.0) * math.pi * 1.7 + rand() * 0.2)

            pm25 = max(3.0, base_pm25 * diurnal_pm * noise * day_wave * (0.4 + lat_factor * 0.9))
            pm10 = pm25 * (1.55 + rand() * 0.65) + 8
            no2 = max(2.0, pm25 * (0.55 + rand() * 0.35) + rand() * 6)
            so2 = max(1.0, 6 + rand() * 14 + pm25 * 0.07)
            co_ug = max(80.0, 260 + pm25 * (7 + rand() * 5) + rand() * 180)
            o3 = max(4.0, (34 + rand() * 30) * diurnal_o3 + 14)
            nh3 = max(1.0, 12 + rand() * 34 + pm25 * 0.22)
            temperature = round_to(
                19
                + 9 * math.sin(((hour_local - 9) / 24.0) * math.pi * 2)
                + (2 if city["lat"] > 26 else 6)
                - winter * 4,
                1,
            )
            humidity = int(min(97, max(18, 58 + 22 * math.sin(((hour_local - 4) / 24.0) * math.pi * 2) + rand() * 10)))
            wind_speed = round_to(0.6 + rand() * 3.4 + (1.1 if city["lat"] < 20 else 0), 1)

            is_duplicate = rand() < 0.008
            is_rejected = (not is_duplicate) and rand() < 0.006
            is_partial = (not is_duplicate) and (not is_rejected) and rand() < 0.02

            values = {
                "pm25": round_to(-pm25 if is_rejected else pm25, 1),
                "pm10": round_to(pm10, 1),
                "no2": round_to(no2, 1),
                "so2": round_to(so2, 1),
                "co": round_to(co_ug / 1000.0, 3),
                "o3": round_to(o3, 1),
                "nh3": round_to(nh3, 1),
            }
            if is_partial:
                values["pm10"] = None
                values["so2"] = None
                values["nh3"] = None
                values["o3"] = None

            observed_raw = ts.strftime("%Y-%m-%dT%H:%M")
            weather = {
                "temperature": temperature,
                "humidity": 128 if is_rejected else humidity,
                "windSpeed": wind_speed,
            }
            units = {
                "pm25": "μg/m³", "pm10": "μg/m³", "no2": "μg/m³", "so2": "μg/m³",
                "co": "mg/m³", "o3": "μg/m³", "nh3": "μg/m³",
                "temperature": "°C", "humidity": "%", "windSpeed": "m/s",
            }

            def build(tag: str, obs_values=values) -> RawObservation:
                return RawObservation(
                    station_ref=city["id"],
                    observed_at_raw=observed_raw,
                    utc_offset_seconds=19800,
                    values=dict(obs_values),
                    weather=dict(weather),
                    reported_aqi=None,
                    units=dict(units),
                    source_record_id=f"demo:{city['id']}:{observed_raw}:{tag}",
                    payload={
                        "synthetic": True,
                        "note": "DEMO DATA — generated locally, not a measurement",
                        "stationRef": city["id"],
                        "time": observed_raw,
                        "values": dict(obs_values),
                        "weather": dict(weather),
                    },
                    source="demo-seed",
                )

            observations.append(build("main"))
            if is_duplicate:
                observations.append(build("dup"))

    return {
        "source": "demo-seed",
        "observations": observations,
        "warnings": ["Live sources unreachable — fell back to the labelled DEMO DATA generator."],
        "elevationByStation": {},
    }
