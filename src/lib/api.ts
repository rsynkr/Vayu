import type {
  CompareResponse,
  DataQualityResponse,
  DatasetMeta,
  EtlRunSummary,
  MethodologyResponse,
  RankingResponse,
  SchedulerStatus,
  StationDetail,
  StationSummary,
  TraceDetail,
  TraceRow,
  TrendResponse,
} from "@shared/types";

const BASE = "/api";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function qs(params: Record<string, string | number | boolean | undefined | null>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = (await res.json()) as { error?: string; detail?: string };
      detail = body.detail || body.error || detail;
    } catch {
      /* non-json error */
    }
    throw new ApiError(detail, res.status);
  }
  return (await res.json()) as T;
}

export const api = {
  meta: () => request<DatasetMeta>("/meta"),
  stations: (params: {
    search?: string;
    state?: string;
    categories?: string[];
    minAqi?: number;
    maxAqi?: number;
    onlyComplete?: boolean;
  } = {}) =>
    request<StationSummary[]>(
      `/stations${qs({
        search: params.search,
        state: params.state,
        categories: params.categories?.join(","),
        minAqi: params.minAqi,
        maxAqi: params.maxAqi,
        onlyComplete: params.onlyComplete,
      })}`,
    ),
  station: (id: string) => request<StationDetail>(`/stations/${encodeURIComponent(id)}`),
  history: (id: string, params: { from: string; to: string; metric?: string; bucket?: "hour" | "day" }) =>
    request<{ points: { t: string; value: number | null }[]; metric: string; unit: string; bucket: string }>(
      `/stations/${encodeURIComponent(id)}/history${qs(params)}`,
    ),
  trend: (params: { from: string; to: string; metric?: string; stations?: string[]; bucket?: "hour" | "day" }) =>
    request<TrendResponse>(`/trend${qs({ ...params, stations: params.stations?.join(",") })}`),
  rankings: (params: { from: string; to: string; metric?: string; order?: "highest" | "lowest"; limit?: number }) =>
    request<RankingResponse>(`/rankings${qs(params)}`),
  compare: (params: { stations: string[]; from: string; to: string; metric?: string }) =>
    request<CompareResponse>(`/compare${qs({ ...params, stations: params.stations.join(",") })}`),
  dataQuality: (params: { from: string; to: string }) => request<DataQualityResponse>(`/data-quality${qs(params)}`),
  trace: (params: { limit?: number; status?: string; station?: string } = {}) =>
    request<TraceRow[]>(`/trace${qs(params)}`),
  traceDetail: (id: number) => request<TraceDetail>(`/trace/${id}`),
  methodology: () => request<MethodologyResponse>("/methodology"),
  scheduler: () => request<SchedulerStatus>("/scheduler"),
  setScheduler: (enabled: boolean) =>
    request<SchedulerStatus>("/scheduler", { method: "POST", body: JSON.stringify({ enabled }) }),
  etlStatus: () =>
    request<{ running: boolean; startedAt: string | null; lines: string[]; error: string | null; observations: number }>(
      "/etl/status",
    ),
  runEtl: (body: { source?: string; days?: number; incremental?: boolean }) =>
    request<EtlRunSummary & { warnings: string[] }>("/etl/run", { method: "POST", body: JSON.stringify(body) }),
};
