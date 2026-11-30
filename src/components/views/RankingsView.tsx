import { useState } from "react";
import type { DatasetMeta } from "@shared/types";
import type { DateRange } from "@/lib/range";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/useAsync";
import { categoryColor, categoryLabel, fmt, fmtAqi } from "@/lib/format";
import { EmptyState, RangePicker, SectionTitle } from "../charts";
import { Icon } from "../Icons";

const METRICS = [
  { key: "aqi", label: "AQI" },
  { key: "pm25", label: "PM2.5" },
  { key: "pm10", label: "PM10" },
  { key: "no2", label: "NO₂" },
  { key: "so2", label: "SO₂" },
  { key: "co", label: "CO" },
  { key: "o3", label: "O₃" },
  { key: "nh3", label: "NH₃" },
];

export default function RankingsView({
  range,
  onRange,
  meta,
  onSelect,
}: {
  range: DateRange;
  onRange: (r: DateRange) => void;
  meta: DatasetMeta | null;
  onSelect: (id: string) => void;
}) {
  const [metric, setMetric] = useState("aqi");
  const { data, loading, error } = useAsync(
    async () => {
      const [highest, lowest] = await Promise.all([
        api.rankings({ from: range.from, to: range.to, metric, order: "highest", limit: 10 }),
        api.rankings({ from: range.from, to: range.to, metric, order: "lowest", limit: 10 }),
      ]);
      return { highest, lowest };
    },
    [range.from, range.to, metric],
  );

  const maxValue = data ? Math.max(...data.highest.rows.map((r) => r.value), 1) : 1;
  const spread = data && data.highest.rows.length && data.lowest.rows.length ? data.highest.rows[0].value - data.lowest.rows[0].value : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {METRICS.map((m) => (
            <button
              key={m.key}
              onClick={() => setMetric(m.key)}
              className="h-7 px-2.5 rounded-lg mono text-[10px] tracking-wide transition-colors"
              style={{
                background: metric === m.key ? "rgba(110,231,199,0.13)" : "rgba(255,255,255,0.025)",
                color: metric === m.key ? "var(--accent)" : "var(--faint)",
                border: `1px solid ${metric === m.key ? "var(--accent-line)" : "var(--line)"}`,
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
        <RangePicker range={range} dataEnd={meta?.range.to ?? null} dataStart={meta?.range.from ?? null} onChange={onRange} />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <Kpi label="National mean" value={fmt(data?.highest.nationalAvg, 1)} />
        <Kpi label="Highest" value={fmtAqi(data?.highest.rows[0]?.value)} tone="bad" />
        <Kpi label="Lowest" value={fmtAqi(data?.lowest.rows[0]?.value)} tone="good" />
        <Kpi label="Spread" value={spread === null ? "—" : `${fmt(spread, 0)}`} />
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="skeleton h-[420px]" />
          <div className="skeleton h-[420px]" />
        </div>
      ) : error ? (
        <EmptyState title="Rankings unavailable" hint={error} icon="database" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section>
            <SectionTitle title="Highest pollution" hint="Peak value in the selected window" right={<span className="badge" style={{ color: "var(--danger)", background: "rgba(239,78,78,0.1)", borderColor: "rgba(239,78,78,0.3)" }}>TOP 10</span>} />
            <div className="rounded-2xl border border-[var(--line)] overflow-hidden">
              {data?.highest.rows.map((r, i) => (
                <RankRow key={r.stationId} rank={i + 1} row={r} max={maxValue} onSelect={onSelect} metric={metric} />
              ))}
              {data?.highest.rows.length === 0 && <div className="p-4 mono text-[10px] text-[var(--ghost)]">NO DATA IN WINDOW</div>}
            </div>
          </section>
          <section>
            <SectionTitle title="Cleanest air" hint="Lowest value in the selected window" right={<span className="badge" style={{ color: "var(--accent)", background: "rgba(110,231,199,0.1)", borderColor: "var(--accent-line)" }}>TOP 10</span>} />
            <div className="rounded-2xl border border-[var(--line)] overflow-hidden">
              {data?.lowest.rows.map((r, i) => (
                <RankRow key={r.stationId} rank={i + 1} row={r} max={maxValue} onSelect={onSelect} metric={metric} />
              ))}
              {data?.lowest.rows.length === 0 && <div className="p-4 mono text-[10px] text-[var(--ghost)]">NO DATA IN WINDOW</div>}
            </div>
          </section>
        </div>
      )}

      <div className="rounded-xl border border-[var(--line)] bg-white/[0.02] p-3 flex items-start gap-2.5">
        <Icon name="info" size={12} className="text-[var(--accent)] mt-0.5 shrink-0" />
        <p className="text-[10px] leading-relaxed text-[var(--muted)]">
          Rankings use the maximum (or minimum) hourly value with at least 12 readings in the window. Adjacent cities can resolve to
          the same CAMS grid cell, in which case their values are identical by construction, not by coincidence.
        </p>
      </div>
    </div>
  );
}

function RankRow({
  rank,
  row,
  max,
  onSelect,
  metric,
}: {
  rank: number;
  row: { stationId: string; city: string; state: string; value: number; category: string | null; dominantPollutant: string | null; readings: number };
  max: number;
  onSelect: (id: string) => void;
  metric: string;
}) {
  const color = metric === "aqi" ? categoryColor(row.value) : "var(--accent)";
  return (
    <button className="w-full flex items-center gap-3 px-3 py-2.5 text-left border-b border-[var(--line)] last:border-0 hover:bg-white/[0.03] transition-colors" onClick={() => onSelect(row.stationId)}>
      <span className="mono text-[10px] w-4 text-[var(--ghost)] tabular-nums">{String(rank).padStart(2, "0")}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="text-[12px] font-medium truncate">{row.city}</span>
          <span className="mono text-[8px] uppercase tracking-[0.1em] text-[var(--ghost)] truncate">{row.state}</span>
        </span>
        <span className="flex items-center gap-2 mt-1.5">
          <span className="bar-track flex-1 max-w-[190px]">
            <span className="bar-fill block h-full" style={{ width: `${Math.max(4, (row.value / max) * 100)}%`, background: color }} />
          </span>
          <span className="mono text-[8px] text-[var(--ghost)]">{row.readings} readings</span>
        </span>
      </span>
      <span className="text-right shrink-0">
        <span className="numeral text-[15px] font-semibold block leading-none" style={{ color }}>
          {fmt(row.value, metric === "aqi" ? 0 : 1)}
        </span>
        <span className="mono text-[7.5px] uppercase tracking-[0.1em] block mt-1" style={{ color: metric === "aqi" ? color : "var(--ghost)" }}>
          {metric === "aqi" ? categoryLabel(row.value) : row.dominantPollutant?.toUpperCase() ?? "—"}
        </span>
      </span>
      <Icon name="arrow-up-right" size={11} className="text-[var(--ghost)] shrink-0" />
    </button>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  const color = tone === "good" ? "var(--accent)" : tone === "bad" ? "var(--danger)" : "var(--text)";
  return (
    <div className="kpi">
      <div className="kpi-k">{label}</div>
      <div className="kpi-v" style={{ color }}>
        {value}
      </div>
    </div>
  );
}
