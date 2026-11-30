import { getDb, getMetaValue, setMetaValue } from "./db";
import type { SchedulerStatus } from "../shared/types";
import { etlState, IngestBusyError, runIngest } from "./etl/runner";

/**
 * Hourly ingestion engine.
 *
 * Runs inside the API process (no external cron needed), aligned to a few
 * minutes past the hour so upstream has published the newest complete hour.
 * Each automatic run is incremental: it only requests enough history to close
 * the gap since the newest stored observation.
 */

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

const INTERVAL_MIN = clamp(Number(process.env.VAYU_INGEST_INTERVAL_MIN ?? 60), 1, 1440);
const OFFSET_MIN = clamp(Number(process.env.VAYU_INGEST_OFFSET_MIN ?? 3), 0, 50);

let enabled = true;
let timer: NodeJS.Timeout | null = null;
let nextRunAt: string | null = null;
let lastRunAt: string | null = null;
let lastRun: SchedulerStatus["lastRun"] = null;
let consecutiveFailures = 0;
let lastError: string | null = null;
let started = false;

export function getSchedulerStatus(): SchedulerStatus {
  const last = getDb().prepare("SELECT MAX(observed_at) AS m FROM observations").get() as { m: string | null } | undefined;
  return {
    enabled,
    running: etlState.running,
    intervalMinutes: INTERVAL_MIN,
    offsetMinutes: OFFSET_MIN,
    lastRunAt,
    nextRunAt,
    lastRun,
    consecutiveFailures,
    lastError,
    lastObservationAt: last?.m ?? null,
  };
}

function setNext(delayMs: number) {
  if (timer) clearTimeout(timer);
  const safe = Math.max(1_000, delayMs);
  nextRunAt = new Date(Date.now() + safe).toISOString();
  timer = setTimeout(() => {
    void tick();
  }, safe);
  // Do not hold the event loop open on shutdown.
  timer.unref?.();
}

/** Milliseconds until the next HH:OFFSET slot. */
function msUntilSlot(): number {
  const now = new Date();
  const next = new Date(now);
  next.setMinutes(OFFSET_MIN, 0, 0);
  if (next.getTime() <= now.getTime()) next.setHours(next.getHours() + 1);
  return next.getTime() - now.getTime();
}

function nextDelay(): number {
  if (INTERVAL_MIN >= 60) return msUntilSlot();
  return INTERVAL_MIN * 60_000;
}

function dataAgeMinutes(): number | null {
  const last = getDb().prepare("SELECT MAX(observed_at) AS m FROM observations").get() as { m: string | null } | undefined;
  if (!last?.m) return null;
  return Math.max(0, (Date.now() - new Date(last.m).getTime()) / 60_000);
}

async function tick() {
  if (!enabled) return;

  if (etlState.running) {
    setNext(60_000);
    return;
  }

  const startedAt = new Date().toISOString();
  console.log(`[scheduler] incremental ingest starting (${startedAt})`);
  try {
    const result = await runIngest({ source: "auto", incremental: true });
    lastRunAt = new Date().toISOString();
    lastRun = {
      id: result.id,
      accepted: result.accepted,
      duplicates: result.duplicates,
      rejected: result.rejected,
      durationMs: result.durationMs,
      at: lastRunAt,
    };
    consecutiveFailures = 0;
    lastError = null;
    console.log(
      `[scheduler] run #${result.id}: ${result.accepted} accepted, ${result.duplicates} duplicates, ${result.rejected} rejected in ${((result.durationMs ?? 0) / 1000).toFixed(1)}s`,
    );
    setNext(nextDelay());
  } catch (err) {
    if (err instanceof IngestBusyError) {
      setNext(60_000);
      return;
    }
    consecutiveFailures += 1;
    lastError = (err as Error).message;
    lastRunAt = new Date().toISOString();
    const backoffMinutes = Math.min(5 * 2 ** Math.min(consecutiveFailures - 1, 4), Math.max(INTERVAL_MIN, 5));
    console.warn(`[scheduler] ingest failed (attempt ${consecutiveFailures}): ${lastError}; retrying in ${backoffMinutes}m`);
    setNext(backoffMinutes * 60_000);
  }
}

export function startScheduler() {
  if (started) return;
  started = true;

  const stored = getMetaValue("scheduler_enabled");
  enabled = stored === null ? true : stored === "1";

  if (!enabled) {
    nextRunAt = null;
    console.log("[scheduler] automatic ingest disabled (app_meta)");
    return;
  }

  const age = dataAgeMinutes();
  const stale = age === null || age > INTERVAL_MIN * 1.15 + 5;
  const delay = stale ? 8_000 : nextDelay();
  setNext(delay);
  console.log(
    `[scheduler] auto-ingest on · every ${INTERVAL_MIN}m · ${stale ? "catching up in 8s" : `next run ${new Date(Date.now() + delay).toISOString()}`}`,
  );
}

export function stopScheduler() {
  if (timer) clearTimeout(timer);
  timer = null;
  nextRunAt = null;
  started = false;
}

export function setSchedulerEnabled(on: boolean): SchedulerStatus {
  enabled = on;
  setMetaValue("scheduler_enabled", on ? "1" : "0");
  if (!on) {
    if (timer) clearTimeout(timer);
    timer = null;
    nextRunAt = null;
    console.log("[scheduler] disabled by user");
  } else {
    const age = dataAgeMinutes();
    const stale = age === null || age > INTERVAL_MIN * 1.15;
    setNext(stale ? 5_000 : nextDelay());
    console.log(`[scheduler] enabled · next run ${nextRunAt}`);
  }
  return getSchedulerStatus();
}

/** Keep the countdown honest when a manual ingest happens. */
export function rescheduleAfterManualRun() {
  if (!enabled) return;
  lastRunAt = new Date().toISOString();
  setNext(nextDelay());
}
