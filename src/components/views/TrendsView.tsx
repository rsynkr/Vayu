import { useState } from "react";
import { Area, CartesianGrid, Line, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { StationSummary } from "@shared/types";
import type { DateRange } from "@/lib/range";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/useAsync";
import { dayLabel, fmt, fmtAqi, fmtSigned, timeOfDayLabel, categoryColor } from "@/lib/format";
import { ChartTooltip, EmptyState, RangePicker, SectionTitle } from "../charts";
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

const SERIES_COLORS = ["#6EE7C7", "#7FB3FF", "#F2B84B", "#FF8FA3", "#C6A7FF"];

export default function TrendsView({
  range,
  onRange,
  stations,
  meta,
  onSelect,
}: {
  range: DateRange;
  onRange: (r: DateRange) => void;
  stations: StationSummary[];
  meta: { range: { from: string | null; to: string | null } } | null;
  onSelect: (id: string) => void;
}) {
  const [metric, setMetric] = useState("aqi");
  const [selected, setSelected] = useState<string[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const bucket = range.preset === "24h" ? "hour" : "day";

  const { data, loading, error, reload } = useAsync(
    () => api.trend({ from: range.from, to: range.to, metric, stations: selected, bucket }),
    [range.from, range.to, metric, selected.join(","), bucket],
  );

  const chartData = (data?.national ?? []).map((p) => {
    const row: Record<string, string | number | null> = {
      label: bucket === "hour" ? timeOfDayLabel(p.t) : dayLabel(p.t),
      national: p.value,
    };
    data?.stations.forEach((s) => {
      const hit = s.points.find((sp) => sp.t === p.t);
      row[s.stationId] = hit?.value ?? null;
    });
    return row;
  });

  const candidates = stations.filter((s) => !selected.includes(s.id)).slice(0, 60);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 justify-between">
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

      {loading && !data ? (
        <div className="skeleton h-[300px] w-full" />
      ) : error ? (
        <EmptyState title="Trend data unavailable" hint={error} icon="database" />
      ) : !data || data.national.length === 0 ? (
        <EmptyState title="No readings for this window" hint="Widen the date range or choose a different pollutant." />
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <Kpi label={`Mean ${data.metric === "aqi" ? "AQI" : METRICS.find((m) => m.key === metric)?.label}`} value={fmt(data.summary.avg, 1)} />
            <Kpi label="Window peak" value={fmt(data.summary.max, 1)} tone="bad" />
            <Kpi label="Window low" value={fmt(data.summary.min, 1)} tone="good" />
            <Kpi
              label="Change vs window start"
              value={data.summary.changePct === null ? "—" : `${fmtSigned(data.summary.changePct, 1)}%`}
              tone={(data.summary.changePct ?? 0) > 0 ? "bad" : "good"}
            />
          </div>

          <div className="rounded-2xl border border-[var(--line)] bg-black/25 p-3 pt-4">
            <SectionTitle
              title={`National aggregate · ${bucket === "hour" ? "hourly" : "daily"} means`}
              hint={`${data.summary.stationsReporting} reporting locations · ${data.unit}`}
              right={<span className="badge badge-outline">{data.metric.toUpperCase()}</span>}
            />
            <ResponsiveContainer width="100%" height={260}>
              <ComposedChart data={chartData} margin={{ top: 4, right: 8, left: -14, bottom: 0 }}>
                <defs>
                  <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#6EE7C7" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#6EE7C7" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 9, fontFamily: "JetBrains Mono", fill: "rgba(233,240,245,0.36)" }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={28}
                />
                <YAxis tick={{ fontSize: 9, fontFamily: "JetBrains Mono", fill: "rgba(233,240,245,0.36)" }} axisLine={false} tickLine={false} width={44} />
                <Tooltip content={<ChartTooltip unit={data.unit} />} cursor={{ stroke: "rgba(255,255,255,0.18)" }} />
                <Area type="monotone" dataKey="national" name="National mean" stroke="#6EE7C7" strokeWidth={2} fill="url(#trendFill)" dot={false} />
                {data.stations.map((s, i) => (
                  <Line
                    key={s.stationId}
                    type="monotone"
                    dataKey={s.stationId}
                    name={s.city}
                    stroke={SERIES_COLORS[i % SERIES_COLORS.length]}
                    strokeWidth={1.3}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                  />
                ))}
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <SectionTitle
                title="Compare locations"
                hint="Overlay up to five cities on the national series"
                right={
                  <button className="btn h-6 px-2 text-[10px]" onClick={() => setAddOpen((v) => !v)}>
                    <Icon name="search" size={10} /> Add
                  </button>
                }
              />
              <div className="flex flex-wrap gap-1.5 mb-2">
                {selected.length === 0 && <span className="mono text-[9.5px] text-[var(--ghost)]">National series only</span>}
                {selected.map((id, i) => {
                  const s = stations.find((x) => x.id === id);
                  return (
                    <span key={id} className="chip" data-on style={{ borderColor: `${SERIES_COLORS[i]}55` }}>
                      <span className="w-1.5 h-1.5 rounded-full" style={{ background: SERIES_COLORS[i] }} />
                      {s?.city ?? id}
                      <button
                        className="text-[var(--ghost)] hover:text-[var(--text)]"
                        onClick={() => setSelected((prev) => prev.filter((x) => x !== id))}
                        aria-label={`Remove ${s?.city}`}
                      >
                        <Icon name="close" size={9} />
                      </button>
                    </span>
                  );
                })}
              </div>
              {addOpen && (
                <div className="rounded-xl border border-[var(--line)] bg-black/30 max-h-[168px] overflow-y-auto scroll-thin p-1">
                  {candidates.map((s) => (
                    <button
                      key={s.id}
                      className="result-row"
                      disabled={selected.length >= 5}
                      onClick={() => {
                        setSelected((prev) => [...prev, s.id].slice(0, 5));
                        setAddOpen(false);
                      }}
                    >
                      <span className="w-1.5 h-1.5 rounded-full" style={{ background: categoryColor(s.latest?.aqi) }} />
                      <span className="text-[11px] flex-1 truncate">{s.city}</span>
                      <span className="mono text-[9px] text-[var(--ghost)]">{fmtAqi(s.latest?.aqi)}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="mt-2 flex flex-col gap-1">
                {data.stations.map((s, i) => (
                  <button key={s.stationId} className="result-row" onClick={() => onSelect(s.stationId)}>
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: SERIES_COLORS[i % SERIES_COLORS.length] }} />
                    <span className="text-[11px] flex-1">{s.city}</span>
                    <span className="mono text-[9px] text-[var(--ghost)]">avg {fmt(s.avg, 0)}</span>
                    <span className="numeral text-[12px] font-medium">{fmt(s.latest, 0)}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <SectionTitle title="Window summary" hint="Derived from the national aggregate" />
              <div className="rounded-xl border border-[var(--line)] divide-y divide-[var(--line)]">
                <SummaryRow k="Peak at" v={data.summary.peakAt ? (bucket === "hour" ? timeOfDayLabel(data.summary.peakAt) : dayLabel(data.summary.peakAt)) : "—"} />
                <SummaryRow k="Latest mean" v={fmtAqi(data.summary.latest)} />
                <SummaryRow k="Samples" v={String(data.national.length)} />
                <SummaryRow k="Unit" v={data.unit} />
                <SummaryRow k="Aggregation" v={bucket === "hour" ? "Hourly mean · IST" : "Daily mean · IST"} />
              </div>
              <div className="mt-3 rounded-xl border border-[var(--line)] bg-white/[0.02] p-3">
                <div className="flex items-center gap-2 mb-1">
                  <Icon name="info" size={11} className="text-[var(--accent)]" />
                  <span className="label">How to read this</span>
                </div>
                <p className="text-[10px] leading-relaxed text-[var(--muted)]">
                  The national line is the unweighted mean of every reporting location. Use it to spot system-wide movement, not
                  to judge a single neighbourhood — open a location for its own series.
                </p>
              </div>
            </div>
          </div>
        </>
      )}
      <div className="flex justify-end">
        <button className="btn btn-ghost text-[10px] h-7" onClick={reload}>
          <Icon name="refresh" size={11} /> Refresh
        </button>
      </div>
    </div>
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

function SummaryRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-center justify-between px-3 py-2">
      <span className="mono text-[8.5px] uppercase tracking-[0.12em] text-[var(--ghost)]">{k}</span>
      <span className="mono text-[10.5px] text-[var(--muted)]">{v}</span>
    </div>
  );
}
