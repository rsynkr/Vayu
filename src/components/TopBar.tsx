import { useEffect, useState } from "react";
import type { DatasetMeta, SchedulerStatus, StationSummary } from "@shared/types";
import { Icon, BrandMark } from "./Icons";
import { categoryColor, fmtAqi, fmtDate, relativeTime } from "@/lib/format";

interface Props {
  meta: DatasetMeta | null;
  stations: StationSummary[];
  worst: StationSummary | null;
  best: StationSummary | null;
  nationalAvg: number | null;
  ingesting: boolean;
  scheduler: SchedulerStatus | null;
  onIngest: () => void;
  onToggleAuto: () => void;
  onMethodology: () => void;
  onSelect: (id: string) => void;
}

function countdown(iso: string | null): string {
  if (!iso) return "—";
  const ms = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(ms)) return "—";
  if (ms <= 1_000) return "now";
  const mins = Math.floor(ms / 60_000);
  if (mins >= 60) return `${Math.floor(mins / 60)}h ${mins % 60}m`;
  if (mins >= 1) return `${mins}m`;
  return `${Math.max(1, Math.round(ms / 1000))}s`;
}

export default function TopBar({
  meta,
  stations,
  worst,
  best,
  nationalAvg,
  ingesting,
  scheduler,
  onIngest,
  onToggleAuto,
  onMethodology,
  onSelect,
}: Props) {
  const [, forceTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => forceTick((n) => n + 1), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const mode = meta?.dataMode ?? "empty";
  const modeTone =
    mode === "demo" ? "#F2B84B" : mode === "empty" ? "#EF4E4E" : mode === "mixed" ? "#F58A3C" : "#6EE7C7";
  const modeLabel = mode === "demo" ? "DEMO DATA" : mode === "empty" ? "NO DATA" : mode === "mixed" ? "MIXED" : "LIVE · CAMS";

  const lastObserved = stations.reduce<string | null>((acc, s) => {
    const t = s.latest?.observedAt ?? null;
    if (!t) return acc;
    return !acc || t > acc ? t : acc;
  }, null);

  return (
    <header className="topbar panel corner-ticks">
      <div className="flex items-center gap-3 shrink-0">
        <BrandMark className="brand-mark" />
        <div className="min-w-0">
          <div className="brand-name">VAYU</div>
          <div className="brand-sub">India air quality intelligence</div>
        </div>
      </div>

      <div className="hidden lg:flex items-stretch h-9 ml-1 min-w-0 overflow-hidden">
        <div className="stat-chip">
          <span className="k">National mean</span>
          <span className="v flex items-baseline gap-1.5">
            <span style={{ color: nationalAvg === null ? "var(--faint)" : categoryColor(nationalAvg) }}>{fmtAqi(nationalAvg)}</span>
            <span className="mono text-[8px] tracking-[0.12em] text-[var(--ghost)]">AQI</span>
          </span>
        </div>
        <div className="stat-chip">
          <span className="k">Reporting</span>
          <span className="v">
            {stations.length}
            <span className="text-[var(--ghost)] text-[10px] font-normal"> / {meta?.stationCount ?? 0}</span>
          </span>
        </div>
        <button
          className="stat-chip text-left cursor-pointer hover:bg-white/[0.03] rounded-md transition-colors"
          onClick={() => worst && onSelect(worst.id)}
          disabled={!worst}
          title="Inspect the highest reading"
        >
          <span className="k flex items-center gap-1">
            <Icon name="flame" size={9} /> Peak
          </span>
          <span className="v flex items-baseline gap-1.5">
            <span className="truncate max-w-[92px] text-[11px] font-medium">{worst?.city ?? "—"}</span>
            <span style={{ color: worst ? categoryColor(worst.latest?.aqi) : undefined }}>{fmtAqi(worst?.latest?.aqi)}</span>
          </span>
        </button>
        <button
          className="stat-chip text-left cursor-pointer hover:bg-white/[0.03] rounded-md transition-colors hidden xl:flex"
          onClick={() => best && onSelect(best.id)}
          disabled={!best}
          title="Inspect the lowest reading"
        >
          <span className="k">Cleanest</span>
          <span className="v flex items-baseline gap-1.5">
            <span className="truncate max-w-[92px] text-[11px] font-medium">{best?.city ?? "—"}</span>
            <span style={{ color: best ? categoryColor(best.latest?.aqi) : undefined }}>{fmtAqi(best?.latest?.aqi)}</span>
          </span>
        </button>
        <div className="stat-chip hidden min-[1380px]:flex">
          <span className="k">Last observation</span>
          <span className="v text-[11px] font-medium text-[var(--muted)]">
            {relativeTime(lastObserved)}
            <span className="text-[var(--ghost)] font-normal"> · {fmtDate(lastObserved, "time")} IST</span>
          </span>
        </div>
      </div>

      <div className="ml-auto flex items-center gap-2 shrink-0">
        <button
          className="badge hidden sm:inline-flex"
          onClick={onToggleAuto}
          title={
            scheduler?.enabled
              ? `Automatic ingest every ${scheduler.intervalMinutes} min · next ${fmtDate(scheduler.nextRunAt, "time")} IST${
                  scheduler.lastRun ? ` · last run ${scheduler.lastRun.accepted} accepted` : ""
                } · click to pause`
              : "Automatic ingest is paused · click to resume"
          }
          style={{
            color: scheduler?.enabled ? "var(--accent)" : "var(--faint)",
            background: scheduler?.enabled ? "rgba(110,231,199,0.10)" : "transparent",
            borderColor: scheduler?.enabled ? "var(--accent-line)" : "var(--line)",
          }}
        >
          <span
            className={scheduler?.enabled ? "pulse-dot" : "w-1.5 h-1.5 rounded-full"}
            style={{ background: scheduler?.enabled ? "var(--accent)" : "var(--ghost)" }}
          />
          <span className="hidden min-[1400px]:inline">{scheduler?.enabled ? "AUTO ·\u00a0" : ""}</span>
          <span>{scheduler?.enabled ? countdown(scheduler.nextRunAt) : "AUTO OFF"}</span>
        </button>
        <span
          className="badge hidden sm:inline-flex"
          style={{ color: modeTone, background: `${modeTone}14`, borderColor: `${modeTone}44` }}
          title={meta?.modeNote}
        >
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: modeTone, boxShadow: `0 0 8px ${modeTone}` }} />
          {modeLabel}
        </span>
        <span className="mono text-[9px] tracking-[0.14em] text-[var(--ghost)] hidden xl:inline">
          {fmtDate(meta?.lastIngest?.finishedAt ?? meta?.generatedAt, "datetime")}
        </span>
        <button className="btn" onClick={onIngest} disabled={ingesting} title="Run the ingest pipeline now">
          <Icon name="refresh" size={13} className={ingesting ? "animate-spin" : ""} />
          <span className="hidden md:inline">{ingesting ? "Ingesting" : "Run ingest"}</span>
        </button>
        <button className="btn-icon" onClick={onMethodology} title="Data sources & methodology">
          <Icon name="book" size={16} />
        </button>
      </div>
    </header>
  );
}
