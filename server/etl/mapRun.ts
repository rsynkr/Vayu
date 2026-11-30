import type { EtlRunSummary } from "../../shared/types";

export interface RunResult extends EtlRunSummary {
  warnings: string[];
}

/** Map an `etl_runs` row (snake_case) into the API/UI shape. */
export function mapRun(row: Record<string, unknown>): EtlRunSummary {
  let log: string[] = [];
  try {
    log = JSON.parse(String(row.log_json ?? "[]"));
  } catch {
    log = [];
  }
  return {
    id: Number(row.id),
    startedAt: String(row.started_at),
    finishedAt: row.finished_at ? String(row.finished_at) : null,
    source: String(row.source),
    status: String(row.status),
    recordsIn: Number(row.records_in ?? 0),
    accepted: Number(row.accepted ?? 0),
    rejected: Number(row.rejected ?? 0),
    corrected: Number(row.corrected ?? 0),
    duplicates: Number(row.duplicates ?? 0),
    conversions: Number(row.conversions ?? 0),
    durationMs: row.duration_ms === null || row.duration_ms === undefined ? null : Number(row.duration_ms),
    log,
  };
}
