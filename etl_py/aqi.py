"""CPCB National Air Quality Index — port of shared/aqi.ts.

`Math.round` in JavaScript rounds halves towards +infinity; Python's built-in
`round` uses banker's rounding, so every rounding path here goes through
`js_round` to keep the two implementations identical.
"""

from __future__ import annotations

import math
from typing import Dict, Optional, Tuple

from .config import AQI_BANDS, AQI_MAX, CATEGORIES, MIN_POLLUTANTS, POLLUTANT_KEYS, POLLUTANTS


def js_round(value: float) -> int:
    return int(math.floor(value + 0.5))


def round_to(value: float, decimals: int) -> float:
    factor = 10**decimals
    return js_round(value * factor) / factor


def category_for(aqi: Optional[float]) -> dict:
    if aqi is None or (isinstance(aqi, float) and math.isnan(aqi)):
        return CATEGORIES[0]
    v = max(0, min(AQI_MAX, aqi))
    for c in CATEGORIES:
        if v <= c["max"]:
            return c
    return CATEGORIES[-1]


def sub_index_for(pollutant: str, concentration: Optional[float]) -> Optional[int]:
    if concentration is None:
        return None
    if not isinstance(concentration, (int, float)) or not math.isfinite(concentration):
        return None
    if concentration < 0:
        return None

    bp = POLLUTANTS[pollutant]["breakpoints"]
    lower_c = 0.0
    for i, upper_c in enumerate(bp):
        if concentration <= upper_c or i == len(bp) - 1:
            lower_i = 0 if i == 0 else AQI_BANDS[i - 1]
            upper_i = AQI_BANDS[i]
            if upper_c == lower_c:
                return upper_i
            value = ((upper_i - lower_i) / (upper_c - lower_c)) * (min(concentration, upper_c) - lower_c) + lower_i
            return js_round(max(0.0, min(float(AQI_MAX), value)) + 1e-6)
        lower_c = upper_c
    return AQI_MAX


def compute_aqi(values: Dict[str, Optional[float]]) -> dict:
    used = []
    sub_indices: Dict[str, int] = {}
    for key in POLLUTANT_KEYS:
        si = sub_index_for(key, values.get(key))
        if si is not None:
            sub_indices[key] = si
            used.append({"pollutant": key, "concentration": values[key], "subIndex": si})

    if not used:
        return {
            "aqi": None,
            "category": None,
            "dominantPollutant": None,
            "subIndices": sub_indices,
            "used": used,
            "pollutantsUsed": 0,
            "insufficient": True,
        }

    top = max(used, key=lambda u: u["subIndex"])
    insufficient = len(used) < MIN_POLLUTANTS
    aqi = None if insufficient else top["subIndex"]
    return {
        "aqi": aqi,
        "category": category_for(aqi) if aqi is not None else None,
        "dominantPollutant": top["pollutant"],
        "subIndices": sub_indices,
        "used": used,
        "pollutantsUsed": len(used),
        "insufficient": insufficient,
    }
