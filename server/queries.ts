import { getDb, dbSizeBytes, type StationRow } from "./db";
import { computeAqi, AQI_CATEGORIES, POLLUTANTS, POLLUTANT_KEYS, categoryForAqi, type PollutantKey } from "../shared/aqi";
import type {
  CompareResponse,
  DataQualityResponse,
  DatasetMeta,
  MethodologyResponse,
  ObservationRow,
  RankingResponse,
  SeriesPoint,
  StationDetail,
  StationSeries,
  StationSummary,
  TraceDetail,
  TraceRow,
  TrendResponse,
  DataMode,
} from "../shared/types";
import { mapRun } from "./etl/mapRun";
import { cached } from "./cache";
import { SOURCES, UNIT_CONVERSIONS, VALIDATION_RULES } from "./config";

export const METRIC_COLUMNS: Record<string, { column: string; label: string; unit: string }> = {
  aqi: { column: "aqi_calculated", label: "Calculated AQI", unit: "AQI" },
  reported: { column: "aqi_reported", label: "Reported AQI", unit: "AQI" },
  pm25: { column: "pm25", label: "PM2.5", unit: "µg/m³" },
  pm10: { column: "pm10", label: "PM10", unit: "µg/m³" },
  no2: { column: "no2", label: "NO₂", unit: "µg/m³" },
  so2: { column: "so2", label: "SO₂", unit: "µg/m³" },
  co: { column: "co", label: "CO", unit: "mg/m³" },
  o3: { column: "o3", label: "O₃", unit: "µg/m³" },
  nh3: { column: "nh3", label: "NH₃", unit: "µg/m³" },
  temperature: { column: "temperature_c", label: "Temperature", unit: "°C" },
  humidity: { column: "humidity_pct", label: "Humidity", unit: "%" },
  wind: { column: "wind_speed_ms", label: "Wind speed", unit: "m/s" },
};

/**
 * Read-layer helpers. Aggregates are memoised briefly by `server/cache.ts`.
 */
export function resolveMetric(metric: string | null | undefined) {
  const key = metric && METRIC_COLUMNS[metric] ? metric : "aqi";
  return { key, ...METRIC_COLUMNS[key] };
}

function rows<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
  return getDb()
    .prepare(sql)
    .all(...(params as never[])) as unknown as T[];
}

function row<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | undefined {
  return getDb()
    .prepare(sql)
    .get(...(params as never[])) as unknown as T | undefined;
}

function num(v: unknown): number | null {
  return v === null || v === undefined ? null : Number(v);
}

function isoUtc(v: unknown): string | null {
  if (!v) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const IST = "+330 minutes";
const bucketExpr = (bucket: "hour" | "day") =>
  bucket === "hour"
    ? `strftime('%Y-%m-%dT%H:00:00', observed_at, '${IST}') || '+05:30'`
    : `strftime('%Y-%m-%d', observed_at, '${IST}') || 'T00:00:00+05:30'`;

export function getDatasetMeta(): DatasetMeta {
  return cached("meta", 10_000, computeDatasetMeta);
}

function computeDatasetMeta(): DatasetMeta {
  const db = getDb();
  const counts = row<{ observations: number; raws: number }>(
    `SELECT (SELECT COUNT(*) FROM observations) AS observations, (SELECT COUNT(*) FROM raw_observations) AS raws`,
  )!;
  const range = row<{ min: string | null; max: string | null }>(`SELECT MIN(observed_at) min, MAX(observed_at) max FROM observations`);
  const stations = row<{ n: number }>(`SELECT COUNT(DISTINCT station_id) n FROM observations`)!;
  const stateRows = rows<{ state: string }>(`SELECT DISTINCT state FROM stations WHERE id IN (SELECT DISTINCT station_id FROM observations) ORDER BY state`);
  const sourceRows = rows<{ source: string; observations: number; stations: number }>(
    `SELECT COALESCE(r.source, s.source) AS source, COUNT(*) observations, COUNT(DISTINCT o.station_id) stations
     FROM observations o
     LEFT JOIN raw_observations r ON r.id = o.raw_id
     JOIN stations s ON s.id = o.station_id
     GROUP BY COALESCE(r.source, s.source)`,
  );
  const reported = row<{ n: number }>(`SELECT COUNT(*) n FROM observations WHERE aqi_reported IS NOT NULL`)!;

  const lastRunRow = row<Record<string, unknown>>(`SELECT * FROM etl_runs ORDER BY id DESC LIMIT 1`);

  const distinctSources = sourceRows.map((s) => s.source);
  let dataMode: DataMode = "empty";
  if (distinctSources.length === 1 && distinctSources[0] === "demo-seed") dataMode = "demo";
  else if (distinctSources.length > 1 && distinctSources.some((s) => s !== "demo-seed")) dataMode = "mixed";
  else if (distinctSources.length === 1) dataMode = "live-cams";

  const modeLabel =
    dataMode === "demo"
      ? "DEMO DATA"
      : dataMode === "mixed"
        ? "MIXED SOURCES"
        : dataMode === "empty"
          ? "NO DATA"
          : "LIVE CAMS MODEL";
  const modeNote =
    dataMode === "demo"
      ? "All readings are synthetic and generated locally. They are not measurements and must not be read as real air quality."
      : dataMode === "empty"
        ? "No observations are loaded yet. Run the ETL pipeline to ingest data."
        : "Concentrations come from the Copernicus CAMS global model via Open-Meteo. AQI is calculated locally with CPCB methodology — not an official CPCB AQI value.";

  return {
    dataMode,
    modeLabel,
    modeNote,
    stationCount: Number(stations.n),
    observationCount: Number(counts.observations),
    rawCount: Number(counts.raws),
    states: stateRows.map((s) => s.state),
    sources: sourceRows.map((s) => ({
      source: s.source,
      label: SOURCES[s.source as keyof typeof SOURCES]?.label ?? s.source,
      observations: Number(s.observations),
      stations: Number(s.stations),
    })),
    range: { from: isoUtc(range?.min) ?? null, to: isoUtc(range?.max) ?? null },
    lastIngest: lastRunRow ? mapRun(lastRunRow) : null,
    reportedAqiAvailable: Number(reported.n) > 0,
    generatedAt: new Date().toISOString(),
    database: { path: "data/vayu.db", sizeBytes: dbSizeBytes() },
  };
}

export interface StationFilters {
  search?: string;
  state?: string;
  categories?: string[];
  minAqi?: number;
  maxAqi?: number;
  onlyComplete?: boolean;
}

export function getStationSummaries(f: StationFilters = {}): StationSummary[] {
  return cached(`stations:${JSON.stringify(f)}`, 20_000, () => computeStationSummaries(f));
}

function computeStationSummaries(f: StationFilters): StationSummary[] {
  const latestTime = row<{ max: string | null }>(`SELECT MAX(observed_at) max FROM observations`)?.max;
  const all = rows<Record<string, unknown>>(
    `WITH latest AS (
       SELECT station_id, MAX(observed_at) AS observed_at
       FROM observations WHERE aqi_calculated IS NOT NULL
       GROUP BY station_id
     )
     SELECT s.id, s.name, s.city, s.state, s.lat, s.lon, s.station_type, s.agency, s.elevation_m, s.source,
            o.observed_at, o.aqi_calculated, o.aqi_reported, o.aqi_category, o.dominant_pollutant,
            o.pm25, o.pm10, o.no2, o.so2, o.co, o.o3, o.nh3,
            o.temperature_c, o.humidity_pct, o.wind_speed_ms, o.quality_flag
     FROM stations s
     JOIN latest l ON l.station_id = s.id
     JOIN observations o ON o.station_id = l.station_id AND o.observed_at = l.observed_at AND o.id =
       (SELECT MAX(o2.id) FROM observations o2 WHERE o2.station_id = l.station_id AND o2.observed_at = l.observed_at)
     ORDER BY s.state, s.city`,
  );

  const stats = new Map<string, { w1: number | null; w2: number | null; avg7: number | null; completeness: number }>();
  if (latestTime) {
    const end = new Date(latestTime).getTime();
    const iso = (ms: number) => new Date(ms).toISOString();
    const prev24 = iso(end - 24 * 3600_000);
    const prev48 = iso(end - 48 * 3600_000);
    const prev7d = iso(end - 7 * 24 * 3600_000);
    const statRows = rows<Record<string, unknown>>(
      `SELECT station_id,
              AVG(CASE WHEN observed_at >= ? THEN aqi_calculated END) w1,
              AVG(CASE WHEN observed_at < ? AND observed_at >= ? THEN aqi_calculated END) w2,
              AVG(aqi_calculated) avg7,
              (SUM(CASE WHEN pm25 IS NOT NULL THEN 1 ELSE 0 END) +
               SUM(CASE WHEN pm10 IS NOT NULL THEN 1 ELSE 0 END) +
               SUM(CASE WHEN no2 IS NOT NULL THEN 1 ELSE 0 END) +
               SUM(CASE WHEN so2 IS NOT NULL THEN 1 ELSE 0 END) +
               SUM(CASE WHEN co IS NOT NULL THEN 1 ELSE 0 END) +
               SUM(CASE WHEN o3 IS NOT NULL THEN 1 ELSE 0 END) +
               SUM(CASE WHEN nh3 IS NOT NULL THEN 1 ELSE 0 END)) * 100.0 / (COUNT(*) * 7.0) completeness
       FROM observations WHERE observed_at >= ? GROUP BY station_id`,
      prev24,
      prev24,
      prev48,
      prev7d,
    );
    for (const s of statRows) {
      stats.set(String(s.station_id), {
        w1: num(s.w1),
        w2: num(s.w2),
        avg7: num(s.avg7),
        completeness: num(s.completeness) ?? 0,
      });
    }
  }

  const out: StationSummary[] = all.map((r) => {
    const st = stats.get(String(r.id));
    const delta = st?.w1 != null && st?.w2 != null ? st.w1 - st.w2 : null;
    const latest = {
      observedAt: String(r.observed_at),
      aqi: num(r.aqi_calculated),
      reportedAqi: num(r.aqi_reported),
      category: (r.aqi_category as NonNullable<StationSummary["latest"]>["category"]) ?? null,
      dominantPollutant: (r.dominant_pollutant as PollutantKey) ?? null,
      pm25: num(r.pm25),
      pm10: num(r.pm10),
      no2: num(r.no2),
      so2: num(r.so2),
      co: num(r.co),
      o3: num(r.o3),
      nh3: num(r.nh3),
      temperature: num(r.temperature_c),
      humidity: num(r.humidity_pct),
      windSpeed: num(r.wind_speed_ms),
      qualityFlag: String(r.quality_flag) as NonNullable<StationSummary["latest"]>["qualityFlag"],
    };
    return {
      id: String(r.id),
      name: String(r.name),
      city: String(r.city),
      state: String(r.state),
      lat: Number(r.lat),
      lon: Number(r.lon),
      stationType: String(r.station_type),
      agency: String(r.agency),
      elevationM: num(r.elevation_m),
      source: String(r.source),
      latest,
      delta24h: delta === null ? null : Math.round(delta * 10) / 10,
      avg7d: st?.avg7 == null ? null : Math.round(st.avg7),
      completeness: Math.round((st?.completeness ?? 0) * 10) / 10,
    };
  });

  return out.filter((s) => {
    if (f.search) {
      const q = f.search.toLowerCase();
      if (!`${s.city} ${s.state} ${s.name}`.toLowerCase().includes(q)) return false;
    }
    if (f.state && s.state !== f.state) return false;
    if (f.categories?.length) {
      const cat = s.latest?.category ? categoryForAqi(s.latest.aqi).key : null;
      if (!cat || !f.categories.includes(cat)) return false;
    }
    const aqi = s.latest?.aqi ?? null;
    if (f.minAqi != null && (aqi === null || aqi < f.minAqi)) return false;
    if (f.maxAqi != null && (aqi === null || aqi > f.maxAqi)) return false;
    if (f.onlyComplete && s.completeness < 95) return false;
    return true;
  });
}

function toObservationRow(r: Record<string, unknown>): ObservationRow {
  let subIndices: Record<string, number> | null = null;
  try {
    subIndices = r.sub_indices_json ? JSON.parse(String(r.sub_indices_json)) : null;
  } catch {
    subIndices = null;
  }
  return {
    id: Number(r.id),
    stationId: String(r.station_id),
    observedAt: String(r.observed_at),
    pm25: num(r.pm25),
    pm10: num(r.pm10),
    no2: num(r.no2),
    so2: num(r.so2),
    co: num(r.co),
    o3: num(r.o3),
    nh3: num(r.nh3),
    temperature: num(r.temperature_c),
    humidity: num(r.humidity_pct),
    windSpeed: num(r.wind_speed_ms),
    aqi: num(r.aqi_calculated),
    reportedAqi: num(r.aqi_reported),
    category: (r.aqi_category as ObservationRow["category"]) ?? null,
    dominantPollutant: (r.dominant_pollutant as PollutantKey) ?? null,
    qualityFlag: String(r.quality_flag) as ObservationRow["qualityFlag"],
    subIndices,
    rawId: num(r.raw_id),
  };
}

export function getStationDetail(id: string): StationDetail | null {
  const s = row<StationRow>(`SELECT * FROM stations WHERE id = ?`, id);
  if (!s) return null;

  const latestRow = row<Record<string, unknown>>(
    `SELECT * FROM observations WHERE station_id = ? ORDER BY observed_at DESC, id DESC LIMIT 1`,
    id,
  );
  const latest = latestRow ? toObservationRow(latestRow) : null;

  const stats = row<Record<string, unknown>>(
    `SELECT COUNT(*) n, MIN(observed_at) first, MAX(observed_at) last,
            SUM(CASE WHEN pm25 IS NOT NULL THEN 1 ELSE 0 END) + SUM(CASE WHEN pm10 IS NOT NULL THEN 1 ELSE 0 END) +
            SUM(CASE WHEN no2 IS NOT NULL THEN 1 ELSE 0 END) + SUM(CASE WHEN so2 IS NOT NULL THEN 1 ELSE 0 END) +
            SUM(CASE WHEN co IS NOT NULL THEN 1 ELSE 0 END) + SUM(CASE WHEN o3 IS NOT NULL THEN 1 ELSE 0 END) +
            SUM(CASE WHEN nh3 IS NOT NULL THEN 1 ELSE 0 END) nonNull,
            SUM(CASE WHEN quality_flag = 'corrected' THEN 1 ELSE 0 END) corrected,
            SUM(CASE WHEN quality_flag = 'suspect' THEN 1 ELSE 0 END) suspect,
            SUM(CASE WHEN quality_flag = 'incomplete' THEN 1 ELSE 0 END) incomplete,
            SUM(CASE WHEN quality_flag = 'valid' THEN 1 ELSE 0 END) valid
     FROM observations WHERE station_id = ?`,
    id,
  )!;

  const completenessByPollutant: Record<string, number> = {};
  const compRow = row<Record<string, unknown>>(
    `SELECT ${POLLUTANT_KEYS.map((k) => `SUM(CASE WHEN ${k} IS NOT NULL THEN 1 ELSE 0 END) ${k}`).join(", ")}, COUNT(*) n FROM observations WHERE station_id = ?`,
    id,
  )!;
  for (const k of POLLUTANT_KEYS) {
    const present = Number(compRow[k] ?? 0);
    const total = Number(compRow.n ?? 0);
    completenessByPollutant[k] = total === 0 ? 0 : Math.round((present / total) * 1000) / 10;
  }

  const issues = rows<{ code: string; severity: string; count: number; lastMessage: string }>(
    `SELECT code, severity, COUNT(*) count, MAX(message) lastMessage
     FROM validation_issues WHERE station_id = ? GROUP BY code ORDER BY count DESC`,
    id,
  );

  const concentrations: Partial<Record<PollutantKey, number | null>> = {};
  if (latest) for (const k of POLLUTANT_KEYS) concentrations[k] = latest[k];
  const aqi = computeAqi(concentrations);

  const n = Number(stats.n ?? 0);
  const completeness = n === 0 ? 0 : Math.round((Number(stats.nonNull ?? 0) / (n * 7)) * 1000) / 10;

  return {
    station: {
      id: s.id,
      name: s.name,
      city: s.city,
      state: s.state,
      lat: s.lat,
      lon: s.lon,
      stationType: s.station_type,
      agency: s.agency,
      elevationM: s.elevation_m,
      source: s.source,
      sourceLabel: s.source_label,
      firstObservedAt: isoUtc(stats.first),
      lastObservedAt: isoUtc(stats.last),
      observationCount: n,
      completeness,
      notes: s.notes,
    },
    latest,
    aqi: {
      value: latest?.aqi ?? null,
      reported: latest?.reportedAqi ?? null,
      category: latest?.category ?? null,
      dominant: latest?.dominantPollutant ?? null,
      method: "CPCB sub-index (max of pollutant sub-indices)",
      pollutantsUsed: aqi.pollutantsUsed,
      insufficient: aqi.insufficient,
      subIndices: aqi.used,
    },
    quality: {
      flag: latest?.qualityFlag ?? "incomplete",
      accepted: Number(stats.valid ?? 0),
      corrected: Number(stats.corrected ?? 0),
      suspect: Number(stats.suspect ?? 0),
      incomplete: Number(stats.incomplete ?? 0),
      issues: issues.map((i) => ({
        code: i.code,
        count: Number(i.count),
        lastMessage: i.lastMessage,
        severity: i.severity,
      })),
      completenessByPollutant,
    },
  };
}

export function getStationHistory(
  id: string,
  from: string,
  to: string,
  metric = "aqi",
  bucket: "hour" | "day" = "hour",
): { points: SeriesPoint[]; metric: string; unit: string; bucket: string } {
  const m = resolveMetric(metric);
  const b = bucketExpr(bucket);
  const data = rows<Record<string, unknown>>(
    `SELECT ${b} AS t, AVG(${m.column}) AS value, COUNT(${m.column}) AS n
     FROM observations
     WHERE station_id = ? AND observed_at >= ? AND observed_at <= ? AND ${m.column} IS NOT NULL
     GROUP BY t ORDER BY t ASC`,
    id,
    from,
    to,
  );
  return {
    metric: m.key,
    unit: m.unit,
    bucket,
    points: data.map((r) => ({ t: String(r.t), value: num(r.value) === null ? null : Math.round(Number(r.value) * 10) / 10, n: Number(r.n) })),
  };
}

const SERIES_COLORS = ["#6EE7C7", "#F2B84B", "#7FB3FF", "#FF8FA3", "#C6A7FF", "#8BE08B", "#FFB07C", "#71D7E8"];

export function getTrend(params: {
  from: string;
  to: string;
  metric?: string;
  stationIds?: string[];
  bucket?: "hour" | "day";
  limitStations?: number;
}): TrendResponse {
  const m = resolveMetric(params.metric);
  const bucket = params.bucket ?? "day";
  const b = bucketExpr(bucket);
  const limit = Math.min(params.limitStations ?? 6, 8);

  const nationalRows = rows<Record<string, unknown>>(
    `SELECT ${b} AS t, AVG(${m.column}) AS value, COUNT(DISTINCT station_id) n
     FROM observations WHERE observed_at >= ? AND observed_at <= ? AND ${m.column} IS NOT NULL
     GROUP BY t ORDER BY t ASC`,
    params.from,
    params.to,
  );
  const national: SeriesPoint[] = nationalRows.map((r) => ({ t: String(r.t), value: num(r.value), n: Number(r.n) }));

  const ids = (params.stationIds ?? []).slice(0, limit);
  let stationRows: Record<string, unknown>[] = [];
  if (ids.length) {
    const placeholders = ids.map(() => "?").join(",");
    stationRows = rows<Record<string, unknown>>(
      `SELECT s.id, s.city, s.state, ${bucket === "day" ? `strftime('%Y-%m-%d', o.observed_at, '${IST}') || 'T00:00:00+05:30'` : `strftime('%Y-%m-%dT%H:00:00', o.observed_at, '${IST}') || '+05:30'`} t,
              AVG(o.${m.column}) value
       FROM observations o JOIN stations s ON s.id = o.station_id
       WHERE o.station_id IN (${placeholders}) AND o.observed_at >= ? AND o.observed_at <= ? AND o.${m.column} IS NOT NULL
       GROUP BY o.station_id, t ORDER BY t ASC`,
      ...ids,
      params.from,
      params.to,
    );
  }

  const byStation = new Map<string, StationSeries>();
  for (const [i, id] of ids.entries()) {
    byStation.set(id, {
      stationId: id,
      city: "",
      state: "",
      color: SERIES_COLORS[i % SERIES_COLORS.length],
      points: [],
      avg: null,
      min: null,
      max: null,
      latest: null,
    });
  }
  for (const r of stationRows) {
    const id = String(r.id);
    const series = byStation.get(id);
    if (!series) continue;
    series.city = String(r.city);
    series.state = String(r.state);
    series.points.push({ t: String(r.t), value: num(r.value) });
  }
  for (const series of byStation.values()) {
    const vals = series.points.map((p) => p.value).filter((v): v is number => v !== null);
    if (vals.length) {
      series.avg = vals.reduce((a, b2) => a + b2, 0) / vals.length;
      series.min = Math.min(...vals);
      series.max = Math.max(...vals);
      series.latest = vals[vals.length - 1];
    }
  }

  const values = national.map((p) => p.value).filter((v): v is number => v !== null);
  const first = values.length ? values[0] : null;
  const last = values.length ? values[values.length - 1] : null;
  const peak = national.reduce<{ t: string; value: number } | null>((acc, p) => {
    if (p.value === null) return acc;
    if (!acc || p.value > acc.value) return { t: p.t, value: p.value };
    return acc;
  }, null);

  const summary = {
    avg: values.length ? values.reduce((a, b2) => a + b2, 0) / values.length : null,
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
    latest: last,
    changePct: first && last && first !== 0 ? ((last - first) / first) * 100 : null,
    peakAt: peak?.t ?? null,
    stationsReporting: Number(nationalRows[nationalRows.length - 1]?.n ?? 0),
  };

  return {
    metric: m.key,
    unit: m.unit,
    bucket,
    from: params.from,
    to: params.to,
    national,
    stations: [...byStation.values()],
    summary,
  };
}

export function getRankings(params: {
  from: string;
  to: string;
  metric?: string;
  order?: "highest" | "lowest";
  limit?: number;
  minReadings?: number;
}): RankingResponse {
  const m = resolveMetric(params.metric);
  const order = params.order ?? "highest";
  const limit = Math.min(params.limit ?? 8, 25);
  const minReadings = params.minReadings ?? 12;

  const data = rows<Record<string, unknown>>(
    `SELECT o.station_id, s.city, s.state, ${order === "highest" ? "MAX" : "MIN"}(o.${m.column}) value,
            COUNT(o.${m.column}) readings,
            (SELECT o2.dominant_pollutant FROM observations o2
              WHERE o2.station_id = o.station_id AND o2.observed_at =
                (SELECT MAX(o3.observed_at) FROM observations o3 WHERE o3.station_id = o.station_id)
              LIMIT 1) dominant
     FROM observations o JOIN stations s ON s.id = o.station_id
     WHERE o.observed_at >= ? AND o.observed_at <= ? AND o.${m.column} IS NOT NULL
     GROUP BY o.station_id
     HAVING readings >= ?
     ORDER BY value ${order === "highest" ? "DESC" : "ASC"}
     LIMIT ?`,
    params.from,
    params.to,
    minReadings,
    limit,
  );

  const national = row<{ avg: number | null }>(
    `SELECT AVG(${m.column}) avg FROM observations WHERE observed_at >= ? AND observed_at <= ? AND ${m.column} IS NOT NULL`,
    params.from,
    params.to,
  );

  return {
    order,
    metric: m.key,
    from: params.from,
    to: params.to,
    rows: data.map((r) => ({
      stationId: String(r.station_id),
      city: String(r.city),
      state: String(r.state),
      value: Number(r.value),
      category: m.key === "aqi" ? categoryForAqi(Number(r.value)).key : null,
      readings: Number(r.readings),
      dominantPollutant: (r.dominant as PollutantKey) ?? null,
    })),
    nationalAvg: num(national?.avg ?? null),
  };
}

export function getCompare(params: {
  stationIds: string[];
  from: string;
  to: string;
  metric?: string;
  bucket?: "hour" | "day";
}): CompareResponse {
  const m = resolveMetric(params.metric);
  const ids = params.stationIds.slice(0, 4);
  const trend = getTrend({ from: params.from, to: params.to, metric: params.metric, stationIds: ids, bucket: params.bucket ?? "day" });

  const pollutantAverages = POLLUTANT_KEYS.map((p) => {
    const values = ids.map((id) => {
      const r = row<{ avg: number | null; city: string }>(
        `SELECT AVG(o.${p}) avg, s.city FROM observations o JOIN stations s ON s.id = o.station_id
         WHERE o.station_id = ? AND o.observed_at >= ? AND o.observed_at <= ?`,
        id,
        params.from,
        params.to,
      );
      return { stationId: id, city: trend.stations.find((s) => s.stationId === id)?.city ?? "", value: num(r?.avg ?? null) };
    });
    return { pollutant: p, unit: POLLUTANTS[p].unit, values };
  });

  return {
    metric: m.key,
    unit: m.unit,
    from: params.from,
    to: params.to,
    stations: trend.stations,
    pollutantAverages,
  };
}

export function getDataQuality(params: { from: string; to: string }): DataQualityResponse {
  return cached(`quality:${params.from}:${params.to}`, 20_000, () => computeDataQuality(params));
}

function computeDataQuality(params: { from: string; to: string }): DataQualityResponse {
  const db = getDb();
  const { from, to } = params;

  const obs = row<Record<string, unknown>>(
    `SELECT COUNT(*) n,
      SUM(CASE WHEN quality_flag='valid' THEN 1 ELSE 0 END) valid,
      SUM(CASE WHEN quality_flag='corrected' THEN 1 ELSE 0 END) corrected,
      SUM(CASE WHEN quality_flag='suspect' THEN 1 ELSE 0 END) suspect,
      SUM(CASE WHEN quality_flag='incomplete' THEN 1 ELSE 0 END) incomplete,
      SUM(CASE WHEN aqi_calculated IS NOT NULL THEN 1 ELSE 0 END) withAqi,
      SUM(CASE WHEN co IS NOT NULL THEN 1 ELSE 0 END) + SUM(CASE WHEN wind_speed_ms IS NOT NULL THEN 1 ELSE 0 END) standardised
     FROM observations WHERE observed_at >= ? AND observed_at <= ?`,
    from,
    to,
  )!;

  const rawTotals = row<Record<string, unknown>>(
    `SELECT COUNT(*) n,
      SUM(CASE WHEN status='rejected' THEN 1 ELSE 0 END) rejected,
      SUM(CASE WHEN status='duplicate' THEN 1 ELSE 0 END) duplicates
     FROM raw_observations WHERE COALESCE(observed_at, ingested_at) >= ? AND COALESCE(observed_at, ingested_at) <= ?`,
    from,
    to,
  )!;

  const completeness = POLLUTANT_KEYS.map((p) => {
    const r = row<{ present: number; total: number }>(
      `SELECT SUM(CASE WHEN ${p} IS NOT NULL THEN 1 ELSE 0 END) present, COUNT(*) total
       FROM observations WHERE observed_at >= ? AND observed_at <= ?`,
      from,
      to,
    )!;
    const total = Number(r.total ?? 0);
    const present = Number(r.present ?? 0);
    return {
      pollutant: p,
      label: POLLUTANTS[p].label,
      unit: POLLUTANTS[p].unit,
      present,
      total,
      pct: total === 0 ? 0 : Math.round((present / total) * 1000) / 10,
    };
  });

  const issueRows = rows<{ code: string; severity: string; count: number; last: string | null }>(
    `SELECT i.code, i.severity, COUNT(*) count, MAX(COALESCE(o.observed_at, r.observed_at, i.created_at)) last
     FROM validation_issues i
     LEFT JOIN observations o ON o.id = i.observation_id
     LEFT JOIN raw_observations r ON r.id = i.raw_id
     WHERE COALESCE(o.observed_at, r.observed_at, i.created_at) >= ? AND COALESCE(o.observed_at, r.observed_at, i.created_at) <= ?
     GROUP BY i.code ORDER BY count DESC`,
    from,
    to,
  );
  const issueMap = new Map(issueRows.map((i) => [i.code, i]));

  const rules = VALIDATION_RULES.map((r) => ({
    code: r.code,
    description: r.description,
    severity: r.severity,
    fired: Number(issueMap.get(r.code)?.count ?? 0),
  }));

  const lastTime = row<{ max: string | null }>(`SELECT MAX(observed_at) max FROM observations`)?.max;
  const reference = lastTime ? new Date(lastTime).getTime() : Date.now();

  const stationRows = rows<Record<string, unknown>>(
    `SELECT s.id, s.city, s.state, MAX(o.observed_at) last, COUNT(*) n,
       (SUM(CASE WHEN o.pm25 IS NOT NULL THEN 1 ELSE 0 END) + SUM(CASE WHEN o.pm10 IS NOT NULL THEN 1 ELSE 0 END) +
        SUM(CASE WHEN o.no2 IS NOT NULL THEN 1 ELSE 0 END) + SUM(CASE WHEN o.so2 IS NOT NULL THEN 1 ELSE 0 END) +
        SUM(CASE WHEN o.co IS NOT NULL THEN 1 ELSE 0 END) + SUM(CASE WHEN o.o3 IS NOT NULL THEN 1 ELSE 0 END) +
        SUM(CASE WHEN o.nh3 IS NOT NULL THEN 1 ELSE 0 END)) * 100.0 / (COUNT(*) * 7.0) completeness,
       SUM(CASE WHEN o.quality_flag='valid' THEN 1 ELSE 0 END) valid,
       SUM(CASE WHEN o.quality_flag='corrected' THEN 1 ELSE 0 END) corrected,
       SUM(CASE WHEN o.quality_flag='suspect' THEN 1 ELSE 0 END) suspect,
       SUM(CASE WHEN o.quality_flag='incomplete' THEN 1 ELSE 0 END) incomplete
     FROM observations o JOIN stations s ON s.id = o.station_id
     WHERE o.observed_at >= ? AND o.observed_at <= ?
     GROUP BY s.id ORDER BY s.state, s.city`,
    from,
    to,
  );

  const freshness = stationRows.map((r) => {
    const last = String(r.last);
    const lagHours = Math.max(0, Math.round(((reference - new Date(last).getTime()) / 3600_000) * 10) / 10);
    const completenessVal = Math.round(Number(r.completeness ?? 0) * 10) / 10;
    const recencyScore = Math.max(0, 100 - lagHours * 1.2);
    const score = Math.round(completenessVal * 0.65 + recencyScore * 0.35);
    const grade = score >= 90 ? "A" : score >= 78 ? "B" : score >= 62 ? "C" : "D";
    return {
      stationId: String(r.id),
      city: String(r.city),
      state: String(r.state),
      lastObservedAt: isoUtc(last),
      lagHours,
      observationCount: Number(r.n),
      completeness: completenessVal,
      score,
      grade,
      flags: {
        valid: Number(r.valid ?? 0),
        corrected: Number(r.corrected ?? 0),
        suspect: Number(r.suspect ?? 0),
        incomplete: Number(r.incomplete ?? 0),
      },
    };
  });

  const buckets = [
    { label: "≤ 1h", count: freshness.filter((f) => (f.lagHours ?? 999) <= 1).length },
    { label: "1–3h", count: freshness.filter((f) => (f.lagHours ?? 999) > 1 && (f.lagHours ?? 999) <= 3).length },
    { label: "3–6h", count: freshness.filter((f) => (f.lagHours ?? 999) > 3 && (f.lagHours ?? 999) <= 6).length },
    { label: "6–24h", count: freshness.filter((f) => (f.lagHours ?? 999) > 6 && (f.lagHours ?? 999) <= 24).length },
    { label: "> 24h", count: freshness.filter((f) => (f.lagHours ?? 999) > 24).length },
  ];

  const runs = (db.prepare("SELECT * FROM etl_runs ORDER BY id DESC LIMIT 8").all() as unknown as Record<string, unknown>[]).map(mapRun);

  return {
    range: { from, to },
    totals: {
      observations: Number(obs.n ?? 0),
      raws: Number(rawTotals.n ?? 0),
      accepted: Number(obs.valid ?? 0),
      corrected: Number(obs.corrected ?? 0),
      suspect: Number(obs.suspect ?? 0),
      incomplete: Number(obs.incomplete ?? 0),
      rejected: Number(rawTotals.rejected ?? 0),
      duplicates: Number(rawTotals.duplicates ?? 0),
      withAqi: Number(obs.withAqi ?? 0),
      withoutAqi: Number(obs.n ?? 0) - Number(obs.withAqi ?? 0),
      standardisedFields: Number(obs.standardised ?? 0),
    },
    completeness,
    issues: issueRows.map((i) => ({
      code: i.code,
      severity: i.severity,
      count: Number(i.count),
      description: VALIDATION_RULES.find((v) => v.code === i.code)?.description ?? i.code,
      lastSeen: isoUtc(i.last),
    })),
    rules,
    freshness,
    freshnessBuckets: buckets,
    runs,
  };
}

export function getTrace(params: { limit?: number; status?: string; stationId?: string }): TraceRow[] {
  const limit = Math.min(params.limit ?? 40, 200);
  const clauses: string[] = [];
  const args: unknown[] = [];
  if (params.status && params.status !== "all") {
    clauses.push("r.status = ?");
    args.push(params.status);
  }
  if (params.stationId) {
    clauses.push("r.station_id = ?");
    args.push(params.stationId);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const data = rows<Record<string, unknown>>(
    `SELECT r.id, r.station_id, r.source, r.source_record_id, r.observed_at, r.ingested_at, r.status, r.raw_hash,
            o.id observation_id, o.aqi_calculated, o.quality_flag,
            s.city, s.state,
            (SELECT group_concat(code, ' · ') FROM validation_issues i WHERE i.raw_id = r.id) issues,
            (SELECT group_concat(field, ',') FROM validation_issues i WHERE i.raw_id = r.id AND i.corrected_value IS NOT NULL AND i.corrected_value != 'null') corrected_fields
     FROM raw_observations r
     LEFT JOIN observations o ON o.raw_id = r.id
     LEFT JOIN stations s ON s.id = r.station_id
     ${where}
     ORDER BY r.id DESC LIMIT ?`,
    ...args,
    limit,
  );

  return data.map((r) => ({
    rawId: Number(r.id),
    stationId: r.station_id ? String(r.station_id) : null,
    city: String(r.city ?? "Unknown"),
    state: String(r.state ?? ""),
    source: String(r.source),
    sourceRecordId: r.source_record_id ? String(r.source_record_id) : null,
    observedAt: isoUtc(r.observed_at),
    ingestedAt: String(r.ingested_at),
    status: String(r.status),
    rawHash: String(r.raw_hash),
    observationId: num(r.observation_id),
    aqi: num(r.aqi_calculated),
    qualityFlag: (r.quality_flag as TraceRow["qualityFlag"]) ?? null,
    issues: r.issues ? String(r.issues) : null,
    correctedFields: r.corrected_fields ? String(r.corrected_fields) : null,
  }));
}

export function getTraceDetail(rawId: number): TraceDetail | null {
  const r = row<Record<string, unknown>>(`SELECT * FROM raw_observations WHERE id = ?`, rawId);
  if (!r) return null;
  const o = row<Record<string, unknown>>(`SELECT * FROM observations WHERE raw_id = ?`, rawId);
  const issues = rows<Record<string, unknown>>(`SELECT * FROM validation_issues WHERE raw_id = ? ORDER BY id ASC`, rawId);

  let payload: unknown = null;
  try {
    payload = JSON.parse(String(r.payload_json));
  } catch {
    payload = String(r.payload_json);
  }

  const processed = o ? toObservationRow(o) : null;
  const rawValues = (payload as { values?: Record<string, unknown>; airQuality?: Record<string, unknown>; weather?: Record<string, unknown> } | null) ?? {};
  const sourceValues = rawValues.values ?? rawValues.airQuality ?? {};

  const fields: { field: string; rawValue: string | null; processedValue: string | null; changed: boolean }[] = [];
  const push = (field: string, rawVal: unknown, procVal: unknown) => {
    const rv = rawVal === null || rawVal === undefined ? null : String(rawVal);
    const pv = procVal === null || procVal === undefined ? null : String(procVal);
    const rawNum = rv === null ? null : Number(rv);
    const procNum = pv === null ? null : Number(pv);
    const changed =
      rv !== null && pv !== null && rawNum !== null && procNum !== null && Number.isFinite(rawNum) && Number.isFinite(procNum)
        ? Math.abs(rawNum - procNum) > 1e-9
        : rv !== pv;
    if (fields.some((f) => f.field === field)) return;
    fields.push({ field, rawValue: rv, processedValue: pv, changed });
  };

  for (const k of POLLUTANT_KEYS) push(k, sourceValues[k], processed ? processed[k] : null);
  push("temperature", rawValues.weather?.temperature_2m ?? rawValues.weather?.temperature, processed?.temperature);
  push("humidity", rawValues.weather?.relative_humidity_2m ?? rawValues.weather?.humidity, processed?.humidity);
  push("windSpeed", rawValues.weather?.wind_speed_10m ?? rawValues.weather?.windSpeed, processed?.windSpeed);

  return {
    raw: {
      id: Number(r.id),
      stationId: r.station_id ? String(r.station_id) : null,
      source: String(r.source),
      sourceRecordId: r.source_record_id ? String(r.source_record_id) : null,
      observedAt: isoUtc(r.observed_at),
      ingestedAt: String(r.ingested_at),
      status: String(r.status),
      hash: String(r.raw_hash),
      payload,
    },
    processed,
    issues: issues.map((i) => ({
      code: String(i.code),
      field: i.field ? String(i.field) : null,
      severity: String(i.severity),
      message: String(i.message),
      originalValue: i.original_value ? String(i.original_value) : null,
      correctedValue: i.corrected_value ? String(i.corrected_value) : null,
    })),
    fieldDiff: fields,
  };
}

export function getMethodology(): MethodologyResponse {
  const db = getDb();
  const reported = row<{ n: number }>(`SELECT COUNT(*) n FROM observations WHERE aqi_reported IS NOT NULL`)!;
  const demo = row<{ n: number }>(`SELECT COUNT(*) n FROM observations o JOIN stations s ON s.id=o.station_id WHERE s.source='demo-seed'`)!;

  return {
    aqi: {
      method: "CPCB National Air Quality Index — maximum sub-index method with linear interpolation",
      source: "CPCB AQI technical document (2014), 24-hour concentration breakpoints",
      minPollutants: 3,
      dominantRule: "The pollutant with the highest sub-index is reported as the dominant pollutant; the AQI equals that sub-index.",
      categories: AQI_CATEGORIES.map((c) => ({ key: c.key, label: c.label, min: c.min, max: c.max, advisory: c.advisory })),
      pollutants: POLLUTANT_KEYS.map((p) => ({
        key: p,
        label: POLLUTANTS[p].label,
        unit: POLLUTANTS[p].unit,
        breakpoints: [...POLLUTANTS[p].breakpoints],
        aqiBands: [50, 100, 200, 300, 400, 500],
        healthNote: POLLUTANTS[p].note,
      })),
      reportedVsCalculated:
        "`aqi_reported` is stored only when an authority publishes an AQI value. `aqi_calculated` is always derived locally from pollutant concentrations. The interface never substitutes one for the other; every badge states which one is displayed.",
    },
    pipeline: [
      {
        stage: "Extract",
        description: "Hourly CAMS concentrations and weather are pulled per city grid point; the official CPCB feed is used when a key and station registry are configured.",
        guarantees: ["Raw upstream payload persisted verbatim", "Source + source record id retained", "Partial upstream failures logged, not silently dropped"],
      },
      {
        stage: "Normalise",
        description: "Timestamps converted from source local time to UTC; CO converted from µg/m³ to mg/m³; wind from km/h to m/s; numeric rounding to canonical precision.",
        guarantees: ["Unit conversion recorded on the affected record", "No silent rescaling", "Original values remain in payload_json"],
      },
      {
        stage: "Validate",
        description: "Referential, temporal, physical-range and cross-field rules run before anything reaches the observations table.",
        guarantees: ["Rejected rows kept with reason", "Every rule firing is stored as an issue", "Corrections are attributed and reversible"],
      },
      {
        stage: "De-duplicate",
        description: "A SHA-256 content hash of (source, station, timestamp) is checked before insert; repeats are counted and recorded once as duplicates.",
        guarantees: ["Idempotent re-runs", "Duplicate attempts visible in lineage", "Unique (station, timestamp) index as a second guard"],
      },
      {
        stage: "Calculate",
        description: "CPCB sub-indices are computed for every available pollutant, the maximum becomes the AQI, and fewer than three pollutants yields no index.",
        guarantees: ["Method version recorded per row", "Sub-indices stored for audit", "Insufficient records flagged, never imputed"],
      },
      {
        stage: "Load",
        description: "Raw row, processed observation and validation issues are written in a single transaction with a foreign key from processed to raw.",
        guarantees: ["Atomic load", "Full raw → processed traceability", "Run-level counters for reconciliation"],
      },
    ],
    validationRules: VALIDATION_RULES,
    units: UNIT_CONVERSIONS,
    sources: Object.values(SOURCES).map((s) => ({ id: s.id, label: s.label, kind: s.kind, url: s.url, note: s.note })),
    dataMode: Number(demo.n) > 0 && Number(demo.n) === Number(row<{ n: number }>(`SELECT COUNT(*) n FROM observations`)!.n) ? "demo" : Number(row<{ n: number }>(`SELECT COUNT(*) n FROM observations`)!.n) === 0 ? "empty" : "live-cams",
    disclaimer: `Calculated AQI is derived, not officially reported. ${Number(reported.n)} observation(s) in this database carry an officially reported AQI. Values from the CAMS model are grid-cell estimates at ~40 km resolution and should be read as regional context, not street-level truth.`,
  };
}

export function countObservations(): number {
  return Number(row<{ n: number }>(`SELECT COUNT(*) n FROM observations`)?.n ?? 0);
}
