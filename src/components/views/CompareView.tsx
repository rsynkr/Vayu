import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { POLLUTANTS } from "@shared/aqi";
import type { DatasetMeta, StationSummary } from "@shared/types";
import type { DateRange } from "@/lib/range";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/useAsync";
import { categoryColor, dayLabel, fmt, fmtAqi } from "@/lib/format";
import { ChartTooltip, EmptyState, RangePicker, SectionTitle } from "../charts";
import { Icon } from "../Icons";

const SERIES_COLORS = ["#6EE7C7", "#7FB3FF", "#F2B84B", "#FF8FA3"];

export default function CompareView({
  compareIds,
  onChange,
  stations,
  range,
  onRange,
  meta,
  onSelect,
}: {
  compareIds: string[];
  onChange: (ids: string[]) => void;
  stations: StationSummary[];
  range: DateRange;
  onRange: (r: DateRange) => void;
  meta: DatasetMeta | null;
  onSelect: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);

  const { data, loading, error } = useAsync(
    async () => (compareIds.length ? api.compare({ stations: compareIds, from: range.from, to: range.to, metric: "aqi" }) : null),
    [compareIds.join(","), range.from, range.to],
  );

  const chartData = useMemo(() => {
    if (!data) return [];
    const map = new Map<string, Record<string, string | number | null>>();
    for (const s of data.stations) {
      for (const p of s.points) {
        const label = dayLabel(p.t);
        const row = map.get(p.t) ?? { label };
        row[s.stationId] = p.value;
        map.set(p.t, row);
      }
    }
    return [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, v]) => v);
  }, [data]);

  const candidates = stations
    .filter((s) => !compareIds.includes(s.id))
    .filter((s) => (query ? `${s.city} ${s.state}`.toLowerCase().includes(query.toLowerCase()) : true))
    .slice(0, 40);

  const addTop = () => {
    const top = [...stations].sort((a, b) => (b.latest?.aqi ?? -1) - (a.latest?.aqi ?? -1)).slice(0, 3).map((s) => s.id);
    onChange(top);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {compareIds.map((id, i) => {
            const s = stations.find((x) => x.id === id);
            return (
              <span key={id} className="chip" data-on style={{ borderColor: `${SERIES_COLORS[i]}55` }}>
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: SERIES_COLORS[i] }} />
                {s?.city ?? id}
                <button onClick={() => onChange(compareIds.filter((x) => x !== id))} aria-label="Remove">
                  <Icon name="close" size={9} />
                </button>
              </span>
            );
          })}
          <button className="btn h-7 px-2.5 text-[10px]" onClick={() => setPickerOpen((v) => !v)} disabled={compareIds.length >= 4}>
            <Icon name="search" size={10} /> Add city
          </button>
          {compareIds.length === 0 && (
            <button className="btn h-7 px-2.5 text-[10px]" data-variant="accent" onClick={addTop}>
              <Icon name="play" size={9} /> Compare 3 most polluted
            </button>
          )}
        </div>
        <RangePicker range={range} dataEnd={meta?.range.to ?? null} dataStart={meta?.range.from ?? null} onChange={onRange} />
      </div>

      {pickerOpen && (
        <div className="rounded-xl border border-[var(--line)] bg-black/40 p-2">
          <input className="field mb-2" placeholder="Filter cities…" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
          <div className="max-h-[150px] overflow-y-auto scroll-thin flex flex-col">
            {candidates.map((s) => (
              <button
                key={s.id}
                className="result-row"
                onClick={() => {
                  onChange([...compareIds, s.id].slice(0, 4));
                  setPickerOpen(false);
                  setQuery("");
                }}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: categoryColor(s.latest?.aqi) }} />
                <span className="text-[11px] flex-1 truncate">{s.city}</span>
                <span className="mono text-[8.5px] uppercase tracking-[0.1em] text-[var(--ghost)] truncate max-w-[110px]">{s.state}</span>
                <span className="numeral text-[11px]">{fmtAqi(s.latest?.aqi)}</span>
              </button>
            ))}
            {candidates.length === 0 && <div className="p-3 mono text-[10px] text-[var(--ghost)]">NO MATCH</div>}
          </div>
        </div>
      )}

      {compareIds.length === 0 ? (
        <EmptyState title="Select up to four cities to compare" hint="Their daily AQI series and pollutant profiles will be aligned on the same axis." icon="database" />
      ) : loading && !data ? (
        <div className="skeleton h-[320px]" />
      ) : error ? (
        <EmptyState title="Comparison unavailable" hint={error} icon="database" />
      ) : data ? (
        <>
          <div className="rounded-2xl border border-[var(--line)] bg-black/25 p-3 pt-4">
            <SectionTitle title="Daily AQI" hint={`${dayLabel(range.from)} → ${dayLabel(range.to)}`} right={<span className="badge badge-outline">CPCB CALCULATED</span>} />
            <ResponsiveContainer width="100%" height={250}>
              <LineChart data={chartData} margin={{ top: 4, right: 10, left: -14, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 9, fontFamily: "JetBrains Mono", fill: "rgba(233,240,245,0.36)" }} axisLine={false} tickLine={false} minTickGap={24} />
                <YAxis tick={{ fontSize: 9, fontFamily: "JetBrains Mono", fill: "rgba(233,240,245,0.36)" }} axisLine={false} tickLine={false} width={44} />
                <Tooltip content={<ChartTooltip unit="AQI" />} cursor={{ stroke: "rgba(255,255,255,0.18)" }} />
                {data.stations.map((s, i) => (
                  <Line
                    key={s.stationId}
                    type="monotone"
                    dataKey={s.stationId}
                    name={s.city}
                    stroke={SERIES_COLORS[i % SERIES_COLORS.length]}
                    strokeWidth={1.9}
                    dot={false}
                    connectNulls
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <SectionTitle title="Window statistics" hint="Daily means across the selected window" />
              <div className="overflow-x-auto rounded-xl border border-[var(--line)]">
                <table className="dtable">
                  <thead>
                    <tr>
                      <th>City</th>
                      <th style={{ textAlign: "right" }}>Mean</th>
                      <th style={{ textAlign: "right" }}>Min</th>
                      <th style={{ textAlign: "right" }}>Max</th>
                      <th style={{ textAlign: "right" }}>Latest</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.stations.map((s, i) => (
                      <tr key={s.stationId} data-click onClick={() => onSelect(s.stationId)}>
                        <td>
                          <span className="flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full" style={{ background: SERIES_COLORS[i] }} />
                            <span>{s.city}</span>
                          </span>
                        </td>
                        <td className="mono text-right">{fmt(s.avg, 1)}</td>
                        <td className="mono text-right">{fmt(s.min, 1)}</td>
                        <td className="mono text-right" style={{ color: categoryColor(s.max) }}>
                          {fmt(s.max, 1)}
                        </td>
                        <td className="mono text-right" style={{ color: categoryColor(s.latest) }}>
                          {fmtAqi(s.latest)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <SectionTitle title="Pollutant profile" hint="Window mean concentration · native units" />
              <div className="flex flex-col gap-2.5">
                {data.pollutantAverages.map((p) => {
                  const max = Math.max(...p.values.map((v) => v.value ?? 0), 1);
                  return (
                    <div key={p.pollutant}>
                      <div className="flex items-baseline justify-between mb-1">
                        <span className="mono text-[9px] tracking-[0.1em] text-[var(--muted)]">{POLLUTANTS[p.pollutant].label}</span>
                        <span className="mono text-[8px] text-[var(--ghost)]">{p.unit}</span>
                      </div>
                      <div className="flex flex-col gap-1">
                        {p.values.map((v, i) => (
                          <div key={v.stationId} className="flex items-center gap-2">
                            <span className="mono text-[8px] text-[var(--ghost)] w-[64px] truncate">{v.city || "—"}</span>
                            <span className="bar-track flex-1">
                              <span
                                className="bar-fill block h-full"
                                style={{ width: `${Math.max(2, ((v.value ?? 0) / max) * 100)}%`, background: SERIES_COLORS[i % SERIES_COLORS.length] }}
                              />
                            </span>
                            <span className="mono text-[8.5px] w-12 text-right text-[var(--muted)]">{v.value === null ? "—" : fmt(v.value, 1)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
