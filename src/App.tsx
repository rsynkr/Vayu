import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AQI_CATEGORIES } from "@shared/aqi";
import type { DatasetMeta, SchedulerStatus, StationSummary } from "@shared/types";
import { api } from "@/lib/api";
import { rangeFromPreset, type DateRange } from "@/lib/range";
import type { BasemapMode } from "@/lib/mapLayers";
import MapStage from "@/components/MapStage";
import TopBar from "@/components/TopBar";
import Rail, { type SheetKey } from "@/components/Rail";
import Dock from "@/components/Dock";
import Legend from "@/components/Legend";
import { FilterPanel, type Filters } from "@/components/FilterPanel";
import LayersPanel from "@/components/LayersPanel";
const DetailPanel = lazy(() => import("@/components/DetailPanel"));
const AnalyticsSheet = lazy(() => import("@/components/AnalyticsSheet"));
import BootOverlay from "@/components/BootOverlay";
import { Icon } from "@/components/Icons";

const EMPTY_FILTERS: Filters = { search: "", state: "all", categories: [], onlyComplete: false };

export default function App() {
  const [meta, setMeta] = useState<DatasetMeta | null>(null);
  const [stations, setStations] = useState<StationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [basemap, setBasemap] = useState<BasemapMode>("orbit");
  const [showHeat, setShowHeat] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [panel, setPanel] = useState<"filters" | "layers" | null>(null);
  const [sheet, setSheet] = useState<SheetKey | null>(null);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [range, setRange] = useState<DateRange>(() => rangeFromPreset("7d", null));
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [lineageStation, setLineageStation] = useState<string | null>(null);
  const [ingesting, setIngesting] = useState(false);
  const [scheduler, setScheduler] = useState<SchedulerStatus | null>(null);
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "err" } | null>(null);
  const rangeTouched = useRef(false);
  const autoBasemap = useRef(false);
  const lastAutoRun = useRef<string | null | undefined>(undefined);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [m, s] = await Promise.all([api.meta(), api.stations()]);
      setMeta(m);
      setStations(s);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => load(true), 120_000);
    return () => window.clearInterval(id);
  }, [load]);

  /* Automatic ingest status: drives the top-bar countdown and refreshes data
     as soon as a scheduled run lands. */
  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const s = await api.scheduler();
        if (cancelled) return;
        setScheduler(s);
        if (lastAutoRun.current !== undefined && s.lastRunAt && s.lastRunAt !== lastAutoRun.current) {
          await load(true);
        }
        lastAutoRun.current = s.lastRunAt;
      } catch {
        /* scheduler endpoint unavailable — leave the pill in its last state */
      }
    };
    poll();
    const id = window.setInterval(poll, 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [load]);

  useEffect(() => {
    if (!rangeTouched.current && meta?.range.to) {
      setRange(rangeFromPreset("7d", meta.range.to));
    }
  }, [meta?.range.to]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 5200);
    return () => window.clearTimeout(id);
  }, [toast]);

  /* Global shortcuts ------------------------------------------------------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement)?.tagName ?? "");
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setPanel("filters");
        setSheet(null);
      }
      if (e.key === "Escape" && !sheet) setPanel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet]);

  /* Derived ---------------------------------------------------------------- */
  const filtered = useMemo(() => {
    return stations.filter((s) => {
      if (filters.state !== "all" && s.state !== filters.state) return false;
      if (filters.categories.length && !filters.categories.includes(s.latest?.category ?? "")) return false;
      if (filters.onlyComplete && s.completeness < 95) return false;
      if (filters.search) {
        const q = filters.search.toLowerCase();
        if (!`${s.city} ${s.state} ${s.name}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [stations, filters]);

  const national = useMemo(() => {
    const withAqi = filtered.filter((s) => s.latest?.aqi != null);
    if (!withAqi.length) return { avg: null, worst: null as StationSummary | null, best: null as StationSummary | null };
    const sorted = [...withAqi].sort((a, b) => (b.latest!.aqi as number) - (a.latest!.aqi as number));
    const avg = withAqi.reduce((sum, s) => sum + (s.latest!.aqi as number), 0) / withAqi.length;
    return { avg, worst: sorted[0], best: sorted[sorted.length - 1] };
  }, [filtered]);

  const categoryCounts = useMemo(() => {
    return AQI_CATEGORIES.reduce<Record<string, number>>((acc, c) => {
      acc[c.key] = filtered.filter((s) => s.latest?.category === c.key).length;
      return acc;
    }, {});
  }, [filtered]);

  const selected = useMemo(() => stations.find((s) => s.id === selectedId) ?? null, [stations, selectedId]);
  const activeFilterCount =
    (filters.search ? 1 : 0) + (filters.state !== "all" ? 1 : 0) + filters.categories.length + (filters.onlyComplete ? 1 : 0);

  /* Actions ---------------------------------------------------------------- */
  const handleSelect = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      setPanel(null);
      setSheet(null);
      if (id) {
        setBasemap((current) => {
          if (current === "orbit") {
            autoBasemap.current = true;
            return "satellite";
          }
          return current;
        });
      } else if (autoBasemap.current) {
        autoBasemap.current = false;
        setBasemap("orbit");
      }
    },
    [],
  );

  const handleBasemap = useCallback((m: BasemapMode) => {
    autoBasemap.current = false;
    setBasemap(m);
  }, []);

  const handleRange = useCallback((r: DateRange) => {
    rangeTouched.current = true;
    setRange(r);
  }, []);

  const handleIngest = useCallback(async () => {
    setIngesting(true);
    try {
      const res = await api.runEtl({ source: "auto", days: 45 });
      setToast({
        msg: `Ingest #${res.id} complete · ${res.accepted.toLocaleString("en-IN")} accepted · ${res.duplicates.toLocaleString("en-IN")} duplicates blocked`,
        tone: "ok",
      });
      await load(true);
      try {
        const s = await api.scheduler();
        setScheduler(s);
        lastAutoRun.current = s.lastRunAt;
      } catch {
        /* ignore */
      }
    } catch (err) {
      setToast({ msg: `Ingest failed — ${(err as Error).message}`, tone: "err" });
      throw err;
    } finally {
      setIngesting(false);
    }
  }, [load]);

  const handleToggleAuto = useCallback(async () => {
    if (!scheduler) return;
    try {
      const next = await api.setScheduler(!scheduler.enabled);
      setScheduler(next);
      setToast({
        msg: next.enabled
          ? `Automatic ingest on · every ${next.intervalMinutes} min`
          : "Automatic ingest paused",
        tone: "ok",
      });
    } catch (err) {
      setToast({ msg: `Could not change auto-ingest — ${(err as Error).message}`, tone: "err" });
    }
  }, [scheduler]);

  const handleCompare = useCallback((id: string) => {
    setCompareIds((prev) => (prev.includes(id) ? prev : [...prev, id].slice(0, 4)));
    setSheet("compare");
  }, []);

  const handleLineage = useCallback((id: string) => {
    setLineageStation(id);
    setSheet("lineage");
  }, []);

  const toggleCategory = (key: string) => {
    setFilters((f) => {
      const set = new Set(f.categories);
      if (set.has(key)) set.delete(key);
      else set.add(key);
      return { ...f, categories: [...set] };
    });
  };

  /* Boot states ------------------------------------------------------------ */
  const showBoot = !meta || meta.observationCount === 0;
  const bootMode: "loading" | "empty" | "error" = error && !meta ? "error" : meta && meta.observationCount === 0 ? "empty" : "loading";

  /* While the first ingest is running, keep asking for metadata. */
  useEffect(() => {
    if (!meta || meta.observationCount > 0) return;
    const id = window.setInterval(async () => {
      try {
        const m = await api.meta();
        setMeta(m);
        if (m.observationCount > 0) {
          const s = await api.stations();
          setStations(s);
        }
      } catch {
        /* keep waiting */
      }
    }, 3000);
    return () => window.clearInterval(id);
  }, [meta?.observationCount, meta]);

  return (
    <div className="relative h-full w-full overflow-hidden" style={{ background: "var(--ink-1000)" }}>
      <MapStage
        stations={filtered}
        selectedId={selectedId}
        onSelect={handleSelect}
        basemap={basemap}
        showHeat={showHeat}
        showGrid={showGrid}
      />

      <div className="hud">
        <TopBar
          meta={meta}
          stations={filtered}
          worst={national.worst}
          best={national.best}
          nationalAvg={national.avg}
          ingesting={ingesting}
          scheduler={scheduler}
          onIngest={handleIngest}
          onToggleAuto={handleToggleAuto}
          onMethodology={() => setSheet("method")}
          onSelect={handleSelect}
        />

        {meta && meta.dataMode !== "live-cams" && meta.dataMode !== "empty" && (
          <div
            className="absolute left-1/2 -translate-x-1/2 top-[78px] z-30 flex items-center gap-2 px-3 py-1.5 rounded-lg border"
            style={{ background: "rgba(242,184,75,0.1)", borderColor: "rgba(242,184,75,0.4)" }}
          >
            <Icon name="alert" size={11} className="text-[var(--warn)]" />
            <span className="mono text-[9px] tracking-[0.14em] uppercase text-[var(--warn)]">
              {meta.dataMode === "mixed"
                ? "Mixed data — dataset contains synthetic readings"
                : "Demo data — synthetic readings, not measurements"}
            </span>
          </div>
        )}

        <Rail panel={panel} sheet={sheet} onPanel={setPanel} onSheet={(s) => setSheet(s)} hasSelection={Boolean(selected)} />

        {panel === "filters" && (
          <FilterPanel
            filters={filters}
            onChange={setFilters}
            stations={stations}
            filtered={filtered}
            meta={meta}
            onSelect={handleSelect}
            onClose={() => setPanel(null)}
          />
        )}
        {panel === "layers" && (
          <LayersPanel
            basemap={basemap}
            onBasemap={handleBasemap}
            showHeat={showHeat}
            onHeat={() => setShowHeat((v) => !v)}
            showGrid={showGrid}
            onGrid={() => setShowGrid((v) => !v)}
            focused={Boolean(selectedId)}
            onReturn={() => handleSelect(null)}
            onClose={() => setPanel(null)}
          />
        )}

        {!sheet && !panel && (
          <Legend counts={categoryCounts} active={filters.categories} onToggle={(k) => toggleCategory(k)} showHeat={showHeat} onToggleHeat={() => setShowHeat((v) => !v)} />
        )}

        <Dock
          sheet={sheet}
          onSheet={(s) => setSheet(s)}
          focused={Boolean(selectedId)}
          onReturn={() => handleSelect(null)}
          onFilters={() => {
            setPanel("filters");
            setSheet(null);
          }}
          onLayers={() => {
            setPanel("layers");
            setSheet(null);
          }}
        />

        {activeFilterCount > 0 && !sheet && (
          <div
            className="filter-banner absolute bottom-[66px] left-1/2 -translate-x-1/2 z-[27] flex items-center gap-2 px-2.5 py-1 rounded-full border"
            style={{ background: "rgba(7,11,15,0.92)", borderColor: "var(--accent-line)", backdropFilter: "blur(14px)", maxWidth: "calc(100vw - 24px)" }}
          >
            <Icon name="filter" size={10} className="text-[var(--accent)]" />
            <span className="mono text-[9px] tracking-[0.08em] text-[var(--muted)]">
              {filtered.length} of {stations.length} locations · {activeFilterCount} filter{activeFilterCount > 1 ? "s" : ""}
            </span>
            <button
              className="mono text-[9px] uppercase tracking-[0.12em] text-[var(--accent)] hover:underline"
              onClick={() => setFilters(EMPTY_FILTERS)}
            >
              Clear
            </button>
          </div>
        )}

        {selected && (
          <Suspense
            fallback={
              <aside className="detail panel" aria-hidden="true">
                <div className="p-4 flex flex-col gap-3">
                  <div className="skeleton h-4 w-32" />
                  <div className="skeleton h-24 w-24 rounded-full" />
                  <div className="skeleton h-9 w-full" />
                  <div className="skeleton h-28 w-full" />
                </div>
              </aside>
            }
          >
            <DetailPanel
              stationId={selected.id}
              summary={selected}
              range={range}
              meta={meta}
              onRange={handleRange}
              onClose={() => handleSelect(null)}
              onCompare={handleCompare}
              onLineage={handleLineage}
            />
          </Suspense>
        )}

        {sheet && (
          <Suspense fallback={<div className="sheet-backdrop" />}>
            <AnalyticsSheet
            sheet={sheet}
            onClose={() => setSheet(null)}
            onTab={setSheet}
            range={range}
            onRange={handleRange}
            stations={filtered}
            allStations={stations}
            meta={meta}
            onSelect={handleSelect}
            compareIds={compareIds}
            onChangeCompare={setCompareIds}
            lineageStation={lineageStation}
            onChangeLineageStation={setLineageStation}
            scheduler={scheduler}
            onToggleScheduler={handleToggleAuto}
          />
          </Suspense>
        )}

        {stations.length === 0 && meta && meta.observationCount > 0 && !loading && (
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 panel p-5 z-30 text-center">
            <div className="text-[13px] mb-1">No locations match these filters</div>
            <div className="mono text-[9.5px] text-[var(--ghost)] mb-3">Clear the category, state or completeness filters to see all stations.</div>
            <button className="btn mx-auto" onClick={() => setFilters(EMPTY_FILTERS)}>
              <Icon name="refresh" size={12} /> Reset filters
            </button>
          </div>
        )}
      </div>

      {toast && (
        <div
          className="fixed left-1/2 -translate-x-1/2 top-[78px] z-[80] flex items-center gap-2.5 px-3.5 py-2 rounded-xl border shadow-2xl"
          style={{
            background: "rgba(6,10,14,0.96)",
            borderColor: toast.tone === "err" ? "rgba(239,78,78,0.45)" : "var(--accent-line)",
            backdropFilter: "blur(16px)",
            animation: "toastIn 320ms cubic-bezier(0.2,0.8,0.2,1)",
          }}
        >
          <Icon name={toast.tone === "err" ? "alert" : "check"} size={13} style={{ color: toast.tone === "err" ? "var(--danger)" : "var(--accent)" }} />
          <span className="text-[11px] text-[var(--text)]">{toast.msg}</span>
          <button className="btn-icon w-5 h-5 ml-1" onClick={() => setToast(null)} aria-label="Dismiss">
            <Icon name="close" size={11} />
          </button>
        </div>
      )}

      {showBoot && (
        <BootOverlay
          mode={bootMode}
          error={error}
          onRetry={() => load()}
          onIngest={handleIngest}
        />
      )}

      <style>{`@keyframes toastIn{from{opacity:0;transform:translate(-50%,-8px)}to{opacity:1;transform:translate(-50%,0)}}`}</style>
    </div>
  );
}
