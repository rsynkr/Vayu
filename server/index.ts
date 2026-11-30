import "./env";
import express from "express";
import path from "node:path";
import fs from "node:fs";
import { IS_PROD, PORT, ROOT } from "./config";
import { closeDb, getDb } from "./db";
import { etlState, IngestBusyError, runIngest } from "./etl/runner";
import { getSchedulerStatus, rescheduleAfterManualRun, setSchedulerEnabled, startScheduler, stopScheduler } from "./scheduler";
import {
  countObservations,
  getCompare,
  getDataQuality,
  getDatasetMeta,
  getMethodology,
  getRankings,
  getStationDetail,
  getStationHistory,
  getStationSummaries,
  getTrace,
  getTraceDetail,
  getTrend,
} from "./queries";

const app = express();
app.use(express.json({ limit: "1mb" }));

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

/** In-memory progress for the ETL, surfaced to the client boot overlay. */
function isoOrNull(v: unknown): string | null {
  if (typeof v !== "string" || !v) return null;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(v);
  const d = new Date(dateOnly ? `${v}T00:00:00+05:30` : v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function endOfDay(v: unknown): string | null {
  if (typeof v !== "string" || !v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const d = new Date(`${v}T23:59:59.999+05:30`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return isoOrNull(v);
}

function parseRange(query: Record<string, unknown>, fallbackDays = 7) {
  const meta = getDatasetMeta();
  const to = endOfDay(query.to) ?? meta.range.to ?? new Date().toISOString();
  const from = isoOrNull(query.from) ?? new Date(new Date(to).getTime() - fallbackDays * 86400_000).toISOString();
  return { from, to };
}

const wrap =
  (fn: (req: express.Request, res: express.Response) => void | Promise<void>) =>
  async (req: express.Request, res: express.Response) => {
    try {
      await fn(req, res);
    } catch (err) {
      console.error(`[api] ${req.method} ${req.originalUrl}`, err);
      res.status(500).json({ error: "Internal error", detail: (err as Error).message });
    }
  };

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, observations: countObservations(), at: new Date().toISOString(), etlRunning: etlState.running });
});

app.get(
  "/api/meta",
  wrap((_req, res) => {
    res.json(getDatasetMeta());
  }),
);

app.get(
  "/api/etl/status",
  wrap((_req, res) => {
    res.json({ ...etlState, observations: countObservations() });
  }),
);

app.get(
  "/api/scheduler",
  wrap((_req, res) => {
    res.json(getSchedulerStatus());
  }),
);

app.post(
  "/api/scheduler",
  wrap((req, res) => {
    const enabled = Boolean(req.body?.enabled);
    res.json(setSchedulerEnabled(enabled));
  }),
);

app.post(
  "/api/etl/run",
  wrap(async (req, res) => {
    if (etlState.running) {
      res.status(409).json({ error: "An ingest is already running" });
      return;
    }
    const source = (req.body?.source ?? "auto") as "auto" | "open-meteo-cams" | "cpcb" | "demo-seed";
    const incremental = req.body?.incremental === true;
    const days = Math.max(1, Math.min(92, Number(req.body?.days ?? 45)));
    try {
      const result = await runIngest({ source, days, incremental });
      rescheduleAfterManualRun();
      res.json(result);
    } catch (err) {
      if (err instanceof IngestBusyError) {
        res.status(409).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: "Ingest failed", detail: (err as Error).message, log: etlState.lines });
    }
  }),
);

app.get(
  "/api/stations",
  wrap((req, res) => {
    const categories = typeof req.query.categories === "string" && req.query.categories ? req.query.categories.split(",") : undefined;
    res.json(
      getStationSummaries({
        search: typeof req.query.search === "string" ? req.query.search : undefined,
        state: typeof req.query.state === "string" && req.query.state !== "all" ? req.query.state : undefined,
        categories,
        minAqi: req.query.minAqi ? Number(req.query.minAqi) : undefined,
        maxAqi: req.query.maxAqi ? Number(req.query.maxAqi) : undefined,
        onlyComplete: req.query.onlyComplete === "true",
      }),
    );
  }),
);

app.get(
  "/api/stations/:id",
  wrap((req, res) => {
    const detail = getStationDetail(String(req.params.id));
    if (!detail) {
      res.status(404).json({ error: "Station not found" });
      return;
    }
    res.json(detail);
  }),
);

app.get(
  "/api/stations/:id/history",
  wrap((req, res) => {
    const { from, to } = parseRange(req.query, 7);
    const bucket = req.query.bucket === "day" ? "day" : "hour";
    res.json(getStationHistory(String(req.params.id), from, to, String(req.query.metric ?? "aqi"), bucket));
  }),
);

function queryString(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (Array.isArray(v) && typeof v[0] === "string") return v[0];
  return null;
}

app.get(
  "/api/trend",
  wrap((req, res) => {
    const { from, to } = parseRange(req.query, 14);
    const stationsRaw = queryString(req.query.stations);
    const stationIds = stationsRaw ? stationsRaw.split(",").filter(Boolean) : [];
    res.json(
      getTrend({
        from,
        to,
        metric: queryString(req.query.metric) ?? "aqi",
        bucket: req.query.bucket === "hour" ? "hour" : "day",
        stationIds,
      }),
    );
  }),
);

app.get(
  "/api/rankings",
  wrap((req, res) => {
    const { from, to } = parseRange(req.query, 7);
    res.json(
      getRankings({
        from,
        to,
        metric: String(req.query.metric ?? "aqi"),
        order: req.query.order === "lowest" ? "lowest" : "highest",
        limit: Number(req.query.limit ?? 8),
      }),
    );
  }),
);

app.get(
  "/api/compare",
  wrap((req, res) => {
    const { from, to } = parseRange(req.query, 7);
    const idsRaw = queryString(req.query.stations);
    const ids = idsRaw ? idsRaw.split(",").filter(Boolean) : [];
    if (ids.length === 0) {
      res.status(400).json({ error: "Provide at least one station via ?stations=" });
      return;
    }
    res.json(getCompare({ stationIds: ids, from, to, metric: queryString(req.query.metric) ?? "aqi", bucket: "day" }));
  }),
);

app.get(
  "/api/data-quality",
  wrap((req, res) => {
    const { from, to } = parseRange(req.query, 30);
    res.json(getDataQuality({ from, to }));
  }),
);

app.get(
  "/api/trace",
  wrap((req, res) => {
    res.json(
      getTrace({
        limit: Number(req.query.limit ?? 40),
        status: typeof req.query.status === "string" ? req.query.status : undefined,
        stationId: typeof req.query.station === "string" ? req.query.station : undefined,
      }),
    );
  }),
);

app.get(
  "/api/trace/:id",
  wrap((req, res) => {
    const detail = getTraceDetail(Number(req.params.id));
    if (!detail) {
      res.status(404).json({ error: "Raw record not found" });
      return;
    }
    res.json(detail);
  }),
);

app.get(
  "/api/methodology",
  wrap((_req, res) => {
    res.json(getMethodology());
  }),
);

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Unknown API endpoint" });
});

if (IS_PROD) {
  const dist = path.join(ROOT, "dist");
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { maxAge: "1h" }));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
  }
}

const server = app.listen(PORT, () => {
  console.log(`\n  VAYU API  →  http://localhost:${PORT}`);
  getDb();
  const count = countObservations();
  console.log(`  Database  →  ${count.toLocaleString()} observations loaded`);
  if (count === 0) {
    console.log("  Bootstrapping: no observations found, starting first ingest…");
    runIngest({
      source: "auto",
      log: (line) => console.log(`  ${line}`),
    })
      .then((r) => console.log(`  Ingest complete: ${r.accepted} accepted / ${r.rejected} rejected / ${r.duplicates} duplicates`))
      .catch((err) => console.error("  Ingest failed:", err))
      .finally(() => startScheduler());
  } else {
    startScheduler();
  }
});

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(`\n  Port ${PORT} is already in use. Stop the other process or set PORT to a free port.\n`);
    process.exit(1);
  }
  console.error("  Server error:", err);
});

const shutdown = () => {
  stopScheduler();
  server.close(() => {
    closeDb();
    process.exit(0);
  });
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
