import { runPythonEtl, type PythonEtlOptions } from "./bridge";
import type { RunResult } from "./mapRun";
import { invalidateCache } from "../cache";

/**
 * Single writer for ingest runs.
 *
 * Both the HTTP endpoint and the scheduler go through here, so the
 * "one ingest at a time" invariant and the progress log cannot drift apart.
 * The actual pipeline runs in Python (`etl_py/`).
 */
export interface EtlState {
  running: boolean;
  startedAt: string | null;
  lines: string[];
  error: string | null;
  lastFinishedAt: string | null;
}

export const etlState: EtlState = {
  running: false,
  startedAt: null,
  lines: [],
  error: null,
  lastFinishedAt: null,
};

export class IngestBusyError extends Error {
  constructor() {
    super("An ingest is already running");
    this.name = "IngestBusyError";
  }
}

export async function runIngest(options: PythonEtlOptions = {}): Promise<RunResult> {
  if (etlState.running) throw new IngestBusyError();

  etlState.running = true;
  etlState.startedAt = new Date().toISOString();
  etlState.lines = [];
  etlState.error = null;

  try {
    const result = await runPythonEtl({
      ...options,
      log: (line) => {
        etlState.lines.push(line);
        if (etlState.lines.length > 80) etlState.lines.shift();
        options.log?.(line);
      },
    });
    // Drop memoised aggregates so the UI sees the new rows immediately.
    invalidateCache();
    etlState.lastFinishedAt = new Date().toISOString();
    return result;
  } catch (err) {
    etlState.error = (err as Error).message;
    throw err;
  } finally {
    etlState.running = false;
  }
}
