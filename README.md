# VAYU — Air Quality Intelligence for India

A geospatial air-quality intelligence dashboard: a full-screen MapLibre GL map of India,
cinematic 3D focus transitions, a real ETL pipeline, a SQLite observation store, and a
data-quality / lineage workbench.

> **Data provenance.** Readings are real hourly concentrations from the Copernicus **CAMS**
> global composition model, served by [Open-Meteo](https://open-meteo.com/en/docs/air-quality-api).
> The AQI shown everywhere is **calculated locally with CPCB methodology** — it is *not* an
> officially reported CPCB AQI. Values are ~40 km grid-cell estimates, not street-level
> measurements. If the network is unreachable the app falls back to a **clearly labelled
> DEMO DATA** generator and shows a persistent warning banner.

![VAYU — national AQI overview](docs/screenshots/national-map.jpg)

| Trend analytics | 3D location focus |
| --- | --- |
| ![AQI trend analytics](docs/screenshots/trends.jpg) | ![3D location focus](docs/screenshots/location-3d.jpg) |

---

## What is implemented

**Map (the centrepiece)**

- Full-viewport 2D map of India with a decluttered AQI symbol layer, category colours and values.
- Click a location → GSAP-driven camera flight that zooms in, tilts to a 57° pitch, rotates to a
  bearing, switches to satellite imagery and raises terrain relief, then slides in the detail panel.
- Return to the national view from the dock, the panel, the compass control, or `Esc`.
- Basemaps: **Orbital** (recoloured CARTO dark vector), **Satellite** (Esri World Imagery),
  **Terrain** (elevation model + hillshade). All share one style so data layers never reset.
- Optional pollution bloom (heatmap), coordinate graticule, focus ring painted on the terrain,
  animated focus marker, live lat/lon/zoom/pitch readout.
- Satellite and DEM tiles are streamed from public sources; a basemap failure degrades to a
  data-only view instead of blocking the app.

**Location detail**

- Calculated AQI with animated ring gauge, CPCB category, dominant pollutant, 24h delta, 7-day mean.
- PM2.5, PM10, NO₂, SO₂, CO, O₃, NH₃ with units, concentration, and the sub-index each contributes.
- Temperature, humidity, wind speed.
- Source point metadata (coordinates, elevation, provider, coverage) and last-updated timestamp.
- Historical AQI chart with 24H/7D/30D/45D/custom ranges and CPCB threshold guides.
- Quality tab: validation state, per-pollutant coverage, flag counts, rules that fired, and a
  direct link into raw-record lineage.

**Dashboard**

- Search by city/state, state filter, six category filters, completeness filter, ranked result list.
- Date-range selection (24H / 7D / 30D / 45D / custom) shared across analytics.
- National + per-city trend charts, daily means, window statistics.
- City-to-city comparison (up to 4) with aligned AQI series and pollutant profiles.
- Highest / lowest pollution rankings for any metric.
- Data-quality dashboard: ingest funnel, field completeness, freshness distribution and per-station
  grades, validation rules with fire counts, pipeline run history.
- Raw → processed traceability: every raw payload, the processed row, the field-by-field diff
  (e.g. CO `1753 µg/m³` → `1.75 mg/m³`), and every validation issue attached to it.
- Methodology & sources page generated from the same constants the ETL uses.

**Backend**

- Express 5 API, SQLite (`node:sqlite`, no native build step), typed query layer with a short TTL cache.
- Real ETL: extract → normalise → validate → de-duplicate → CPCB AQI → load, with batched commits.
- **Hourly ingestion engine** inside the API process: incremental fetches, aligned to :03, exponential
  backoff on failure, persisted on/off switch, live status endpoint, and a countdown in the header.
- Raw records, processed observations and validation issues are linked by foreign keys.
- Two upstream connectors: live CAMS model (default, no key) and official CPCB CAAQMS (key + registry).
- Dataset bootstrapping on first boot, plus a manual "Run ingest" action in the UI.
- Measurements only carry timestamps that have actually occurred — forecast hours are discarded.

---

## Stack

| Layer | Choice |
| --- | --- |
| UI | React 19, TypeScript, Tailwind CSS v4 (custom design tokens) |
| Map | MapLibre GL JS 5 (vector + raster + DEM terrain, sky, hillshade) |
| Motion | GSAP (camera rig, panels, sheets, gauges, marker rings) |
| Charts | Recharts 3 for time series; hand-built SVG/CSS for gauges and bars |
| API | Express 5 on Node 24+ |
| **ETL pipeline** | **Python 3.11+ (standard library only — no pip install)** |
| Database | SQLite via `node:sqlite` for reads and `sqlite3` for writes (WAL, batched commits) |
| Build | Vite 7 |

---

## Quick start

Requirements: **Node 24+** and **Python 3.11+** (the ETL pipeline is Python).

```bash
git clone <your-repository-url>
cd <repository>
npm ci
npm run dev
```

- Web: <http://localhost:5173>
- API: <http://localhost:8787>

On a cold start the API detects an empty database and ingests ~45 days of hourly data for
76 city grid points (≈82,000 observations). The boot overlay streams the pipeline log; this
takes 40–60 seconds depending on the network.

After that, **automatic ingestion is on by default**: the API process runs an incremental ingest
a few minutes past every hour (`AUTO · 42m` in the header, click to pause). A cold catch-up is
triggered on boot if the newest stored hour is older than the interval.

Useful commands:

```bash
npm run etl                 # ingest via Python (auto: CPCB → CAMS → demo fallback)
npm run etl -- --source=open-meteo-cams --incremental
npm run etl -- --source=demo-seed --days=3
python -m etl_py --help     # the ETL on its own, no Node required
npm run check               # AQI + ETL correctness suites (TS + Python)
npm run build && npm start  # production build served by Express on :8787
npm run db:reset            # delete the local database
```

Configuration lives in `.env` (see `.env.example`): `PORT`, `VAYU_DB_PATH`, `VAYU_PAST_DAYS`,
`VAYU_INGEST_INTERVAL_MIN`, `VAYU_INGEST_OFFSET_MIN`, `VAYU_PYTHON`, and optional `CPCB_API_KEY`.

### The Python ETL

```
etl_py/
  __main__.py          CLI: python -m etl_py [--source] [--days] [--incremental] [--json]
  pipeline.py          orchestration, batched load, DEMO isolation guard
  transform.py         normalisation + 12 validation rules (pure functions)
  aqi.py               CPCB sub-index maths (JS-identical rounding)
  db.py                schema (same DDL as server/db.ts), station upserts, run mapping
  config.py            breakpoints, bounds, sources, defaults
  cities.json          76 city grid points (exported from the original source)
  adapters/
    open_meteo.py      live CAMS + weather, multi-location batching
    cpcb.py            official station feed (long-format pivot, CSV registry)
    demo.py            labelled synthetic fallback
```

- **Stdlib only.** `urllib`, `sqlite3`, `concurrent.futures`, `hashlib` — nothing to install.
- **Parity by test, not by promise.** `scripts/check_etl.py` asserts the same AQI fixtures as the
  TypeScript suite, every validation path, the duplicate hash, and that the Python-written schema
  matches `server/db.ts` column for column.
- **DEMO isolation.** Synthetic data can only bootstrap an empty database; a live ingest purges any
  demo rows first, and a demo run refuses to run when live observations exist. The two are never
  averaged together.
- **`VAYU_PYTHON`** points at a specific interpreter if `python` is not on PATH.

### Automatic ingestion

- Runs in-process — no external cron required — aligned to `HH:03` so upstream has published the
  newest complete hour.
- **Incremental by default**: it asks only for enough history to close the gap since
  `MAX(observed_at)`. A steady-state hourly run fetches ~4.5k records and takes ~1.7 s instead of
  re-downloading 83k records over 7 s.
- Failures back off exponentially (5 → 10 → 20 → 40 min) and surface in the UI.
- The on/off switch persists in `app_meta`, so it survives restarts.
- Status: `GET /api/scheduler`; toggle: `POST /api/scheduler {"enabled":false}`. The same data is
  rendered in **Data quality → Automatic ingest**.
- If you run multiple API replicas, disable the built-in scheduler and drive ingestion externally
  with `npm run etl -- --incremental` from a single worker.

---

## Architecture

```
Browser (React)
  │  /api/*  (Vite proxy in dev, same origin in prod)
  ▼
Express API  ──►  query layer (SQL aggregation, TTL cache)
  │
  ├──►  Scheduler (hourly) ──┐
  │                          ▼
  │                   python -m etl_py  (subprocess)
  │                          │
  │                   extract ──► adapters (Open-Meteo CAMS | CPCB | demo)
  │                   normalise ──► canonical units + UTC
  │                   validate ──► 12 rules, issues persisted
  │                   dedupe ──► SHA-256(source|station|timestamp)
  │                   calculate ──► CPCB sub-indices
  │                   load ──► raw_observations + observations + validation_issues
  │
  └──►  SQLite (data/vayu.db, WAL)
```

Node owns HTTP, reads and scheduling; **all writes go through `etl_py/`**. The bridge
(`server/etl/bridge.ts`) spawns `python -m etl_py --json`, streams the Python log lines into the
ingest progress panel, and parses the JSON summary printed on stdout.

### Tables

| Table | Purpose |
| --- | --- |
| `stations` | Grid points / CPCB stations with coordinates, provider, type, elevation |
| `raw_observations` | Upstream payload verbatim, content hash, ingest status |
| `observations` | Canonical values, calculated AQI, category, dominant pollutant, `raw_id` FK |
| `validation_issues` | Every rule firing / correction, linked to raw and processed rows |
| `etl_runs` | Reconciliation counters per ingest, source, duration, log |
| `app_meta` | Key/value state (last run) |

`observations.raw_id → raw_observations.id` is what makes the lineage view real rather than
decorative. The unique index on `(station_id, observed_at)` is the last line of defence against
double-counting.

---

## AQI method in one paragraph

Each pollutant is converted to a sub-index by linear interpolation between CPCB 24-hour
breakpoints. The AQI is the **maximum sub-index**, and the pollutant holding it is the
**dominant pollutant**. Fewer than three pollutants means **no index at all** — the value is
withheld rather than imputed. Categories: 0–50 Good, 51–100 Satisfactory, 101–200 Moderate,
201–300 Poor, 301–400 Very Poor, 401–500 Severe. Full breakpoint tables and validation rules
are in [`docs/METHODOLOGY.md`](docs/METHODOLOGY.md) and rendered live in the app.

---

## API

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/meta` | Dataset summary, mode, sources, range, last run |
| GET | `/api/stations` | Latest reading per station; `search`, `state`, `categories`, `onlyComplete` |
| GET | `/api/stations/:id` | Detail + sub-indices + quality summary |
| GET | `/api/stations/:id/history` | Aggregated series; `metric`, `bucket=hour\|day`, `from`, `to` |
| GET | `/api/trend` | National series + up to 5 station series |
| GET | `/api/rankings` | Highest/lowest for a metric and window |
| GET | `/api/compare` | Aligned series + pollutant averages for up to 4 stations |
| GET | `/api/data-quality` | Funnel, completeness, freshness, rules, runs |
| GET | `/api/trace` | Raw-record list with status and issues |
| GET | `/api/trace/:id` | Raw payload, processed row, field diff, issues |
| GET | `/api/methodology` | Methodology content, generated from config |
| GET | `/api/etl/status` | In-memory ingest progress + log lines |
| POST | `/api/etl/run` | Trigger an ingest (`{source, days, incremental}`), returns run counters |
| GET | `/api/scheduler` | Auto-ingest state: enabled, interval, last/next run, failures |
| POST | `/api/scheduler` | Enable or pause automatic ingest (`{enabled}`) |

---

## Design notes

- Dark basalt surface, mint signal accent, and CPCB category hues reserved exclusively for AQI
  data so colour always means one thing.
- Space Grotesk for interface text, JetBrains Mono for every number, coordinate and label.
- HUD surfaces use a single glass treatment with hairline highlights and corner ticks; the map
  keeps the majority of the viewport at every breakpoint.
- Responsive down to 390 px: the rail becomes a horizontal strip, the detail panel becomes a
  bottom sheet, and the map re-fits India to the portrait viewport.

---

## Limitations (stated, not hidden)

1. **Model, not monitors.** CAMS resolves ~40 km; adjacent cities can share a grid cell and
   therefore identical values. The UI says so in rankings and in the location panel.
2. **No official AQI in the default dataset.** `aqi_reported` stays `NULL`; every badge reads
   *Calculated*. Connect CPCB with a key and station registry to populate it.
3. **NH₃ is empty** in the CAMS feed. The column is standardised and validated, but the quality
   dashboard reports 0% coverage instead of inventing values.
4. **45-day window** by default. Longer history needs a scheduled ingest (the schema supports it).
5. **Hourly sub-indices** apply the 24-hour CPCB breakpoints to hourly concentrations; daily
   aggregates use 24-hour means. This is documented in the methodology page.

---

## Repository layout

```
src/                 React dashboard (map, panels, analytics views)
server/              Express API, query layer, scheduler, Python bridge
shared/              AQI methodology + API contracts shared by both sides
etl_py/              Python ETL (extract → validate → AQI → load)
scripts/             correctness suites (TS + Python) and the Python launcher
report/              submitted project report (.docx)
docs/                methodology and screenshots
data/                station registry + README (the SQLite DB is generated)
.github/workflows/   CI: typecheck, correctness suites, production build
```

## Project report

The submitted report is available at
[`report/DEVL_Jury Report - VAYU.docx`](<report/DEVL_Jury Report - VAYU.docx>).

## Verification performed

- `npm run check` — two suites: TypeScript assertions over the shared AQI module used by the UI
  (breakpoints, aggregation, dominant pollutant, insufficiency, categories) and Python assertions
  over the ETL (timezone conversion, unit standardisation, every rejection path, tolerance
  clamping, hash identity, demo timestamp convention, SQLite schema parity with `server/db.ts`).
- End-to-end ingest against the live upstream: 82,460 extracted → 82,080 accepted → 380 new
  records on the next run, 82,080 duplicates blocked; unit standardisations counted per field.
- Ingestion engine: a scheduled run fired unattended, performed an incremental fetch
  (4,560 records, 1.7 s, 0 new because the hour was already stored) and re-armed itself; a
  full-window run for comparison is 83,068 records / 7.2 s. The pause/resume switch persists and
  the header countdown tracks `nextRunAt`.
- Browser testing at 1440×900 and 390×844: map load, marker selection, camera flight, satellite
  and terrain switching, search → select, filters, all six analytics views, lineage expansion,
  manual ingest + toast, return-to-India.
