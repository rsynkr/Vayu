# Methodology & data provenance

This document describes exactly how a number reaches the screen. The same constants drive the
ETL, the API and the interface, so the documentation cannot drift from the implementation
(`shared/aqi.ts`, `server/config.ts`, `server/etl/`).

---

## 1. Sources

| Source | Kind | Status | What it is |
| --- | --- | --- | --- |
| **Open-Meteo / CAMS** | Live model | Default, active | Hourly concentrations from the Copernicus Atmosphere Monitoring Service global composition model, resolved at each city centroid (~40 km grid). |
| **CPCB CAAQMS** | Live stations | Optional | Official continuous ambient air-quality station averages published on `data.gov.in`. Requires `CPCB_API_KEY` and `data/cpcb-stations.csv` with real station coordinates. |
| **demo-seed** | Synthetic | Fallback only | Deterministic local generator used when no network is available. Labelled **DEMO DATA** in the header, the map banner and every detail panel. |

No reading, station or timestamp is invented. Coordinates in the default dataset are real
municipal centroids; the resulting record is explicitly described as a **CAMS grid cell**, never
as a monitoring station. Hours that have not yet started are discarded at extraction, so the
newest stored timestamp is never in the future.

Automatic ingestion is performed by an in-process scheduler (`server/scheduler.ts`) at `HH:03`,
incrementally. It is a convenience wrapper around the same pipeline: disabling it changes nothing
about how a record is validated or stored.

The pipeline itself is implemented in **Python** (`etl_py/`, standard library only): extraction,
normalisation, validation, de-duplication, the CPCB calculation and the batched load all live
there. The Node API and scheduler invoke it as `python -m etl_py`, never writing observations
themselves. A Python run refuses to add DEMO DATA when live observations exist, and a live run
purges any demo rows first, so the two can never be averaged together.

---

## 2. Units and canonical storage

| Field | Upstream unit | Stored unit | Transform |
| --- | --- | --- | --- |
| PM2.5, PM10, NO₂, SO₂, O₃, NH₃ | µg/m³ | µg/m³ | none |
| CO | µg/m³ (Open-Meteo) / mg/m³ (CPCB) | **mg/m³** | ÷ 1000 when µg/m³ supplied |
| Wind speed | km/h | **m/s** | ÷ 3.6 |
| Temperature | °C | °C | none |
| Humidity | % | % | clamp 0–100 |
| Timestamps | IST wall clock, no offset | **UTC ISO-8601** | −05:30 (or the declared offset) |

Every conversion is logged. Expected conversions (CO, wind) are counted at run level as **unit
standardisations**, not as defects; they do not change a record's quality flag. The original value
always remains in `raw_observations.payload_json`.

---

## 3. Validation rules

| Code | Severity | Behaviour |
| --- | --- | --- |
| `MISSING_STATION` | critical | Record rejected, retained for inspection |
| `MISSING_TIMESTAMP` | critical | Record rejected |
| `FUTURE_TIMESTAMP` | critical | Rejected if > 2 h ahead of ingest time |
| `DUPLICATE_RECORD` | critical | Ingest skipped, counted, one sample retained |
| `NO_POLLUTANT_VALUES` | critical | Record rejected |
| `NEGATIVE_VALUE` | high | Value dropped |
| `OUT_OF_RANGE` | high | Value outside the plausibility envelope, dropped |
| `PM25_EXCEEDS_PM10` | high | PM2.5 dropped, record marked `suspect` |
| `CO_UNIT_SUSPECT` | medium | CO nulled when magnitude implies a unit mismatch |
| `HUMIDITY_CLAMPED` | medium | Clamped, logged as a correction |
| `WIND_UNIT_CONVERTED` | low | km/h → m/s |
| `PARTIAL_RECORD` | low | < 3 pollutants; AQI withheld, record marked `incomplete` |

Plausibility envelopes (per pollutant, in canonical units) are declared next to the breakpoints in
`shared/aqi.ts` and enforced in `server/etl/transform.ts`.

A record ends in one of four states:

- **valid** — passed every rule untouched
- **corrected** — accepted after a logged correction
- **suspect** — stored, but a physical-consistency rule was violated
- **incomplete** — too few pollutants to calculate an index

Rejected records do not enter `observations`; they remain in `raw_observations` and
`validation_issues` with the rule that stopped them.

---

## 4. De-duplication

```
raw_hash = sha256( source | station_ref | observed_at_raw ).slice(0, 32)
```

Checked before insert. A repeat is counted, is not re-ingested, and is retained once as a
`duplicate` raw row for inspection. The unique index on `(station_id, observed_at)` guards
against races and makes re-runs idempotent.

---

## 5. AQI calculation (CPCB)

For each pollutant with a concentration `C`:

```
I = ((I_hi − I_lo) / (C_hi − C_lo)) × (C − C_lo) + I_lo
```

- `C_lo`, `C_hi` are the concentration band containing `C`
- `I_lo`, `I_hi` are the corresponding AQI band edges (0/50, 50/100, 100/200, 200/300, 300/400, 400/500)
- The result is rounded to the nearest integer and clamped to 0–500

**AQI = max(sub-index)**. The pollutant holding the maximum is the **dominant pollutant**.

**Minimum of three pollutants** is required. Below that, `aqi_calculated` is `NULL` and the record
is flagged `incomplete`; the UI shows "insufficient pollutants" rather than a fabricated index.

### Breakpoints (24-hour averaging)

| Pollutant | Unit | C_lo → C_hi per AQI band |
| --- | --- | --- |
| PM2.5 | µg/m³ | 0–30, 30–60, 60–90, 90–120, 120–250, 250–500 |
| PM10 | µg/m³ | 0–50, 50–100, 100–250, 250–350, 350–430, 430–600 |
| NO₂ | µg/m³ | 0–40, 40–80, 80–180, 180–280, 280–400, 400–800 |
| SO₂ | µg/m³ | 0–40, 40–80, 80–380, 380–800, 800–1600, 1600–2500 |
| CO | mg/m³ | 0–1, 1–2, 2–10, 10–17, 17–34, 34–60 |
| O₃ | µg/m³ | 0–50, 50–100, 100–168, 168–208, 208–748, 748–1200 |
| NH₃ | µg/m³ | 0–200, 200–400, 400–800, 800–1200, 1200–1800, 1800–3000 |

### Categories

| AQI | Category | Advisory |
| --- | --- | --- |
| 0–50 | Good | Satisfactory; little or no risk |
| 51–100 | Satisfactory | Minor discomfort possible for highly sensitive people |
| 101–200 | Moderate | Discomfort for people with lung/heart disease, asthma |
| 201–300 | Poor | Discomfort on prolonged exposure |
| 301–400 | Very Poor | Respiratory illness on prolonged exposure |
| 401–500 | Severe | Affects healthy people; serious impact on existing disease |

### Reported vs calculated

- `aqi_reported` is written **only** when an authority publishes an AQI value (CPCB connector).
- `aqi_calculated` is always derived locally from concentrations.
- The interface never substitutes one for the other. Every badge states which value is shown, and
  the detail panel shows "Reported AQI — not published" when the source does not provide one.

### Averaging and time

- Storage and aggregation are in **UTC**.
- Calendar bucketing and chart labels use **IST (+05:30)** because Indian AQI reporting is a
  calendar-day concept.
- The 24-hour CPCB breakpoints are applied to hourly concentrations for the hourly index; daily
  aggregates are means of those hourly indices. This is a documented approximation, not an
  official 24-hour norm.

---

## 6. Pipeline guarantees

| Stage | Guarantee |
| --- | --- |
| Extract | Raw upstream payload persisted verbatim; source and source record id retained; partial failures logged |
| Normalise | Unit and timezone transforms recorded per record; originals preserved |
| Validate | Rejections retained with reason; every rule firing stored as an issue |
| De-duplicate | Idempotent re-runs; duplicate attempts visible in lineage |
| Calculate | Sub-indices stored per row; insufficient records flagged, never imputed |
| Load | Batched transactional writes; processed rows reference their raw row |

Batching keeps the WAL bounded (important on OneDrive/antivirus-backed volumes). A retry after a
partial load is safe because of the content hash and the unique `(station, observed_at)` index.

---

## 7. Known limitations

1. **Spatial resolution.** CAMS is ~40 km. Noida, Gurugram and Faridabad frequently resolve to the
   same cell and therefore report identical values. This is a property of the source, not a bug.
2. **No street-level truth.** Grid-cell concentrations are regional context; they cannot represent
   a single monitoring station's exposure.
3. **NH₃** is present in the schema but not populated by the CAMS feed; coverage reads 0%.
4. **History depth** equals whatever has been ingested (45 days by default). The schema is
   unbounded; a scheduled `npm run etl` extends it.
5. **CPCB connector** is implemented but inactive without a key and a coordinate registry. It is
   deliberately not geocoded or guessed.
