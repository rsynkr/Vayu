import path from "node:path";
import fs from "node:fs";

export const ROOT = path.resolve(import.meta.dirname, "..");
export const DATA_DIR = process.env.VAYU_DATA_DIR ?? path.join(ROOT, "data");
export const DB_PATH = process.env.VAYU_DB_PATH ?? path.join(DATA_DIR, "vayu.db");
export const PORT = Number(process.env.PORT ?? 8787);
export const IS_PROD = process.env.NODE_ENV === "production";

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

/** Source registry. Every reading in the database points at one of these. */
export const SOURCES = {
  "open-meteo-cams": {
    id: "open-meteo-cams",
    label: "CAMS global model via Open-Meteo",
    kind: "live-model",
    url: "https://open-meteo.com/en/docs/air-quality-api",
    note:
      "Real hourly concentrations from the Copernicus Atmosphere Monitoring Service (CAMS) global composition model, served by Open-Meteo at each city coordinate. Model output for a ~40 km grid cell — not an in-situ CPCB monitor.",
  },
  cpcb: {
    id: "cpcb",
    label: "CPCB CAAQMS",
    kind: "live-station",
    url: "https://api.data.gov.in/resource/3b01bcb8-0b14-4abf-b6f2-c1bfd384ba69",
    note:
      "Official CPCB continuous ambient air quality monitoring station averages, published on data.gov.in. Requires CPCB_API_KEY and a station coordinate registry (data/cpcb-stations.csv). Includes officially reported AQI where the source supplies it.",
  },
  "demo-seed": {
    id: "demo-seed",
    label: "DEMO DATA generator",
    kind: "synthetic",
    url: "",
    note:
      "Deterministic synthetic readings generated locally for development when live sources are unreachable. Always labelled DEMO DATA in the interface and never mixed into live results.",
  },
} as const;

/** Units as delivered by each upstream source -> canonical storage units. */
export const UNIT_CONVERSIONS = [
  {
    from: "CO µg/m³ (Open-Meteo)",
    to: "CO mg/m³ (canonical)",
    factor: "÷ 1000",
    reason: "CPCB CO breakpoints are defined in mg/m³; CAMS publishes µg/m³.",
  },
  {
    from: "Wind km/h (Open-Meteo)",
    to: "Wind m/s (canonical)",
    factor: "÷ 3.6",
    reason: "CPCB and WMO report wind speed in m/s.",
  },
  {
    from: "PM/NO₂/SO₂/O₃/NH₃ µg/m³",
    to: "µg/m³ (unchanged)",
    factor: "× 1",
    reason: "Already canonical; validated against physical bounds.",
  },
  {
    from: "Local time IST (source timestamps)",
    to: "UTC ISO-8601 (canonical)",
    factor: "− 05:30",
    reason: "All storage and aggregation happens in UTC; the UI renders IST.",
  },
];

export const VALIDATION_RULES = [
  { code: "MISSING_STATION", description: "Record does not reference a known station.", severity: "critical" },
  { code: "MISSING_TIMESTAMP", description: "Observation timestamp absent or unparseable.", severity: "critical" },
  { code: "FUTURE_TIMESTAMP", description: "Timestamp more than 2 hours ahead of ingestion time.", severity: "critical" },
  { code: "DUPLICATE_RECORD", description: "Identical (station, timestamp, source) hash already stored.", severity: "critical" },
  { code: "NO_POLLUTANT_VALUES", description: "No usable pollutant concentration in the record.", severity: "critical" },
  { code: "NEGATIVE_VALUE", description: "Concentration below zero is physically impossible.", severity: "high" },
  { code: "OUT_OF_RANGE", description: "Concentration outside the configured physical plausibility envelope.", severity: "high" },
  { code: "PM25_EXCEEDS_PM10", description: "PM2.5 fraction cannot exceed total PM10 mass.", severity: "high" },
  { code: "CO_UNIT_SUSPECT", description: "CO magnitude indicates µg/m³ was supplied; auto-converted to mg/m³.", severity: "medium" },
  { code: "HUMIDITY_CLAMPED", description: "Relative humidity outside 0–100 % clamped to the physical bound.", severity: "medium" },
  { code: "WIND_UNIT_CONVERTED", description: "Wind speed supplied in km/h, converted to m/s.", severity: "low" },
  { code: "PARTIAL_RECORD", description: "Fewer than three pollutants present; AQI not calculable under CPCB rules.", severity: "low" },
];

