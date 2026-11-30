import type { AqiCategoryKey, PollutantKey, QualityFlag } from "./aqi";

export type DataMode = "live-cams" | "demo" | "empty" | "mixed";

export interface DatasetMeta {
  dataMode: DataMode;
  modeLabel: string;
  modeNote: string;
  stationCount: number;
  observationCount: number;
  rawCount: number;
  states: string[];
  sources: { source: string; label: string; observations: number; stations: number }[];
  range: { from: string | null; to: string | null };
  lastIngest: EtlRunSummary | null;
  reportedAqiAvailable: boolean;
  generatedAt: string;
  database: { path: string; sizeBytes: number };
}

export interface EtlRunSummary {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  source: string;
  status: string;
  recordsIn: number;
  accepted: number;
  rejected: number;
  corrected: number;
  duplicates: number;
  conversions: number;
  durationMs: number | null;
  log: string[];
}

export interface SchedulerStatus {
  enabled: boolean;
  running: boolean;
  intervalMinutes: number;
  offsetMinutes: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastRun: {
    id: number;
    accepted: number;
    duplicates: number;
    rejected: number;
    durationMs: number | null;
    at: string;
  } | null;
  consecutiveFailures: number;
  lastError: string | null;
  lastObservationAt: string | null;
}

export interface StationSummary {
  id: string;
  name: string;
  city: string;
  state: string;
  lat: number;
  lon: number;
  stationType: string;
  agency: string;
  elevationM: number | null;
  source: string;
  latest: {
    observedAt: string;
    aqi: number | null;
    reportedAqi: number | null;
    category: AqiCategoryKey | null;
    dominantPollutant: PollutantKey | null;
    pm25: number | null;
    pm10: number | null;
    no2: number | null;
    so2: number | null;
    co: number | null;
    o3: number | null;
    nh3: number | null;
    temperature: number | null;
    humidity: number | null;
    windSpeed: number | null;
    qualityFlag: QualityFlag;
  } | null;
  delta24h: number | null;
  avg7d: number | null;
  completeness: number;
}

export interface ObservationRow {
  id: number;
  stationId: string;
  observedAt: string;
  pm25: number | null;
  pm10: number | null;
  no2: number | null;
  so2: number | null;
  co: number | null;
  o3: number | null;
  nh3: number | null;
  temperature: number | null;
  humidity: number | null;
  windSpeed: number | null;
  aqi: number | null;
  reportedAqi: number | null;
  category: AqiCategoryKey | null;
  dominantPollutant: PollutantKey | null;
  qualityFlag: QualityFlag;
  subIndices: Record<string, number> | null;
  rawId: number | null;
}

export interface StationDetail {
  station: {
    id: string;
    name: string;
    city: string;
    state: string;
    lat: number;
    lon: number;
    stationType: string;
    agency: string;
    elevationM: number | null;
    source: string;
    sourceLabel: string;
    firstObservedAt: string | null;
    lastObservedAt: string | null;
    observationCount: number;
    completeness: number;
    notes: string | null;
  };
  latest: ObservationRow | null;
  aqi: {
    value: number | null;
    reported: number | null;
    category: AqiCategoryKey | null;
    dominant: PollutantKey | null;
    method: string;
    pollutantsUsed: number;
    insufficient: boolean;
    subIndices: { pollutant: PollutantKey; concentration: number; subIndex: number }[];
  };
  quality: {
    flag: QualityFlag;
    accepted: number;
    corrected: number;
    suspect: number;
    incomplete: number;
    issues: { code: string; count: number; lastMessage: string; severity: string }[];
    completenessByPollutant: Record<string, number>;
  };
}

export interface SeriesPoint {
  t: string;
  value: number | null;
  n?: number;
}

export interface StationSeries {
  stationId: string;
  city: string;
  state: string;
  color: string;
  points: SeriesPoint[];
  avg: number | null;
  min: number | null;
  max: number | null;
  latest: number | null;
}

export interface TrendResponse {
  metric: string;
  unit: string;
  bucket: "hour" | "day";
  from: string;
  to: string;
  national: SeriesPoint[];
  stations: StationSeries[];
  summary: {
    avg: number | null;
    min: number | null;
    max: number | null;
    latest: number | null;
    changePct: number | null;
    peakAt: string | null;
    stationsReporting: number;
  };
}

export interface RankingRow {
  stationId: string;
  city: string;
  state: string;
  value: number;
  category: AqiCategoryKey | null;
  readings: number;
  dominantPollutant: PollutantKey | null;
}

export interface RankingResponse {
  order: "highest" | "lowest";
  metric: string;
  from: string;
  to: string;
  rows: RankingRow[];
  nationalAvg: number | null;
}

export interface CompareResponse {
  metric: string;
  unit: string;
  from: string;
  to: string;
  stations: StationSeries[];
  pollutantAverages: {
    pollutant: PollutantKey;
    unit: string;
    values: { stationId: string; city: string; value: number | null }[];
  }[];
}

export interface DataQualityResponse {
  range: { from: string; to: string };
  totals: {
    observations: number;
    raws: number;
    accepted: number;
    corrected: number;
    suspect: number;
    incomplete: number;
    rejected: number;
    duplicates: number;
    withAqi: number;
    withoutAqi: number;
    standardisedFields: number;
  };
  completeness: { pollutant: PollutantKey; label: string; unit: string; present: number; total: number; pct: number }[];
  issues: { code: string; severity: string; count: number; description: string; lastSeen: string | null }[];
  rules: { code: string; description: string; severity: string; fired: number }[];
  freshness: {
    stationId: string;
    city: string;
    state: string;
    lastObservedAt: string | null;
    lagHours: number | null;
    observationCount: number;
    completeness: number;
    score: number;
    grade: string;
    flags: { valid: number; corrected: number; suspect: number; incomplete: number };
  }[];
  freshnessBuckets: { label: string; count: number }[];
  runs: EtlRunSummary[];
}

export interface TraceRow {
  rawId: number;
  stationId: string | null;
  city: string;
  state: string;
  source: string;
  sourceRecordId: string | null;
  observedAt: string | null;
  ingestedAt: string;
  status: string;
  rawHash: string;
  observationId: number | null;
  aqi: number | null;
  qualityFlag: QualityFlag | null;
  issues: string | null;
  correctedFields: string | null;
}

export interface TraceDetail {
  raw: {
    id: number;
    stationId: string | null;
    source: string;
    sourceRecordId: string | null;
    observedAt: string | null;
    ingestedAt: string;
    status: string;
    hash: string;
    payload: unknown;
  };
  processed: ObservationRow | null;
  issues: {
    code: string;
    field: string | null;
    severity: string;
    message: string;
    originalValue: string | null;
    correctedValue: string | null;
  }[];
  fieldDiff: {
    field: string;
    rawValue: string | null;
    processedValue: string | null;
    changed: boolean;
  }[];
}

export interface MethodologyResponse {
  aqi: {
    method: string;
    source: string;
    minPollutants: number;
    dominantRule: string;
    categories: { key: string; label: string; min: number; max: number; advisory: string }[];
    pollutants: {
      key: PollutantKey;
      label: string;
      unit: string;
      breakpoints: number[];
      aqiBands: number[];
      healthNote: string;
    }[];
    reportedVsCalculated: string;
  };
  pipeline: { stage: string; description: string; guarantees: string[] }[];
  validationRules: { code: string; description: string; severity: string }[];
  units: { from: string; to: string; factor: string; reason: string }[];
  sources: { id: string; label: string; kind: string; url: string; note: string }[];
  dataMode: DataMode;
  disclaimer: string;
}

export interface ApiError {
  error: string;
  detail?: string;
}
