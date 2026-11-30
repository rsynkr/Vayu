import { useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { POLLUTANTS, POLLUTANT_KEYS, QUALITY_FLAG_META, categoryColor, categoryForAqi, type PollutantKey } from "@shared/aqi";
import type { DatasetMeta, ObservationRow, SeriesPoint, StationDetail, StationSummary } from "@shared/types";
import { api } from "@/lib/api";
import { dayLabel, fmt, fmtAqi, fmtDate, fmtSigned, relativeTime, timeOfDayLabel, fmtCompact } from "@/lib/format";
import type { DateRange } from "@/lib/range";
import { ChartTooltip, RangePicker, SectionTitle } from "./charts";
import { Icon } from "./Icons";

type Tab = "overview" | "pollutants" | "trend" | "quality";

interface Props {
  stationId: string;
  summary: StationSummary | null;
  range: DateRange;
  meta: DatasetMeta | null;
  onRange: (r: DateRange) => void;
  onClose: () => void;
  onCompare: (id: string) => void;
  onLineage: (id: string) => void;
}

const TABS: { key: Tab; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "pollutants", label: "Pollutants" },
  { key: "trend", label: "Trend" },
  { key: "quality", label: "Quality" },
];

export default function DetailPanel({ stationId, summary, range, meta, onRange, onClose, onCompare, onLineage }: Props) {
  const [detail, setDetail] = useState<StationDetail | null>(null);
  const [history, setHistory] = useState<SeriesPoint[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [displayAqi, setDisplayAqi] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<SVGCircleElement>(null);
  const tabContentRef = useRef<HTMLDivElement>(null);

  /* Panel entrance --------------------------------------------------------- */
  useEffect(() => {
    if (!rootRef.current) return;
    const isMobile = window.innerWidth < 980;
    gsap.fromTo(
      rootRef.current,
      { x: isMobile ? 0 : 28, y: isMobile ? 40 : 0, opacity: 0 },
      { x: 0, y: 0, opacity: 1, duration: 0.5, ease: "power3.out" },
    );
  }, [stationId]);

  /* Data ------------------------------------------------------------------ */
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setHistory(null);
    const bucket = range.preset === "24h" ? "hour" : "day";
    Promise.all([api.station(stationId), api.history(stationId, { from: range.from, to: range.to, metric: "aqi", bucket })])
      .then(([d, h]) => {
        if (cancelled) return;
        setDetail(d);
        setHistory(h.points);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError((err as Error).message);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stationId, range.from, range.to, range.preset, reloadKey]);

  /* Animated AQI readout -------------------------------------------------- */
  useEffect(() => {
    if (!detail) return;
    const target = detail.aqi.value ?? 0;
    const proxy = { v: 0 };
    setDisplayAqi(0);
    const tween = gsap.to(proxy, {
      v: target,
      duration: 1.0,
      delay: 0.15,
      ease: "power3.out",
      onUpdate: () => setDisplayAqi(Math.round(proxy.v)),
    });
    return () => {
      tween.kill();
    };
  }, [detail]);

  /* Ring gauge ------------------------------------------------------------ */
  useEffect(() => {
    const el = ringRef.current;
    if (!el || !detail) return;
    const circumference = 2 * Math.PI * 44;
    const frac = Math.min(1, (detail.aqi.value ?? 0) / 500);
    gsap.fromTo(
      el,
      { strokeDashoffset: circumference },
      { strokeDashoffset: circumference * (1 - frac), duration: 1.15, delay: 0.1, ease: "power3.out" },
    );
  }, [detail]);

  /* Tab content transition ------------------------------------------------ */
  useEffect(() => {
    if (!tabContentRef.current) return;
    gsap.fromTo(tabContentRef.current, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.32, ease: "power2.out" });
  }, [tab, loading]);

  const latest: ObservationRow | null = detail?.latest ?? null;
  const aqi = detail?.aqi.value ?? null;
  const color = categoryColor(aqi);
  const category = categoryForAqi(aqi);
  const chartColor = categoryColor(aqi);

  const chartData = useMemo(() => history?.map((p) => ({ ...p, label: range.preset === "24h" ? timeOfDayLabel(p.t) : dayLabel(p.t) })) ?? [], [history, range.preset]);

  const stats = useMemo(() => {
    const values = (history ?? []).map((p) => p.value).filter((v): v is number => v !== null);
    if (!values.length) return null;
    return {
      min: Math.min(...values),
      max: Math.max(...values),
      avg: values.reduce((a, b) => a + b, 0) / values.length,
      peakLabel: range.preset === "24h" ? timeOfDayLabel((history ?? []).reduce((acc, p) => ((p.value ?? -1) > (acc.value ?? -1) ? p : acc), { t: "", value: -1 }).t) : "",
    };
  }, [history, range.preset]);

  return (
    <aside className="detail panel corner-ticks" ref={rootRef} aria-label="Location detail">
      {loading && !detail ? (
        <DetailSkeleton onClose={onClose} />
      ) : error ? (
        <div className="p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="label">Record unavailable</span>
            <button className="btn-icon" onClick={onClose} aria-label="Close">
              <Icon name="close" size={14} />
            </button>
          </div>
          <div className="empty-state">
            <Icon name="alert" size={18} />
            <div className="text-[12px] text-[var(--muted)]">Could not load this location</div>
            <div className="mono text-[9.5px] max-w-[280px]">{error}</div>
            <button className="btn mt-1" onClick={() => setReloadKey((k) => k + 1)}>
              <Icon name="refresh" size={12} /> Retry
            </button>
          </div>
        </div>
      ) : detail ? (
        <>
          {/* Hero ---------------------------------------------------------- */}
          <div className="aqi-hero" style={{ ["--hero-glow" as string]: `${color}2e` }}>
            <div className="flex items-start justify-between gap-3 relative">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Icon name="pin" size={12} style={{ color }} />
                  <h2 className="text-[19px] font-semibold leading-tight truncate">{detail.station.city}</h2>
                </div>
                <div className="mono text-[9px] uppercase tracking-[0.16em] text-[var(--faint)] mt-1">
                  {detail.station.state} · {detail.station.stationType === "cams-model-grid" ? "CAMS grid cell" : detail.station.stationType}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button className="btn-icon" onClick={() => onCompare(detail.station.id)} title="Add to city comparison">
                  <Icon name="compare" size={14} />
                </button>
                <button className="btn-icon" onClick={onClose} aria-label="Close panel">
                  <Icon name="close" size={15} />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-4 mt-4 relative">
              <div className="relative shrink-0" style={{ width: 96, height: 96 }}>
                <svg width="96" height="96" viewBox="0 0 96 96" className="absolute inset-0">
                  <circle cx="48" cy="48" r="44" fill="none" stroke="rgba(255,255,255,0.055)" strokeWidth="3" />
                  <circle
                    ref={ringRef}
                    cx="48"
                    cy="48"
                    r="44"
                    fill="none"
                    stroke={color}
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 44}
                    strokeDashoffset={2 * Math.PI * 44}
                    transform="rotate(-90 48 48)"
                    style={{ filter: `drop-shadow(0 0 6px ${color}66)` }}
                  />
                </svg>
                <div className="absolute inset-0 grid place-items-center">
                  <div className="text-center">
                    <div className="numeral font-semibold leading-none" style={{ fontSize: 30, color }}>
                      {displayAqi === null ? "—" : displayAqi}
                    </div>
                    <div className="mono text-[7.5px] tracking-[0.16em] uppercase text-[var(--ghost)] mt-1">AQI</div>
                  </div>
                </div>
              </div>

              <div className="min-w-0 flex-1">
                <span className="badge" style={{ color, background: `${color}16`, borderColor: `${color}44` }}>
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />
                  {category.label}
                </span>
                <div className="mt-2 text-[11px] text-[var(--muted)] leading-snug">
                  {latest?.dominantPollutant ? (
                    <>
                      <span className="text-[var(--text)] font-medium">{POLLUTANTS[latest.dominantPollutant].label}</span> is the dominant
                      pollutant
                    </>
                  ) : (
                    "Insufficient pollutants for a valid index"
                  )}
                </div>
                <div className="flex items-center gap-2 mt-2 mono text-[9px] tracking-[0.06em]">
                  <span className="text-[var(--ghost)]">UPDATED</span>
                  <span className="text-[var(--muted)]">{relativeTime(detail.station.lastObservedAt)}</span>
                  <span className="text-[var(--ghost)]">{fmtDate(detail.station.lastObservedAt, "time")} IST</span>
                </div>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-1.5 flex-wrap">
              <span className="badge badge-outline" title="AQI derived locally from concentrations using CPCB breakpoints">
                <Icon name="check" size={8} /> Calculated · CPCB
              </span>
              <span className="badge badge-outline" style={{ color: "var(--ghost)", borderColor: "var(--line)" }} title="No official CPCB AQI is published for this source">
                Reported AQI · not published
              </span>
            </div>
          </div>

          {/* Tabs ---------------------------------------------------------- */}
          <div className="px-4 pt-3 pb-2 shrink-0">
            <div className="tabbar">
              {TABS.map((t) => (
                <button key={t.key} className="tab" data-active={tab === t.key} onClick={() => setTab(t.key)}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="detail-scroll scroll-thin px-4 pb-5">
            <div ref={tabContentRef}>
              {tab === "overview" && (
                <div className="flex flex-col gap-4">
                  <div className="metric-grid">
                    <Metric icon="thermometer" label="Temperature" value={latest?.temperature === null || latest?.temperature === undefined ? "—" : fmt(latest.temperature, 1)} unit="°C" />
                    <Metric icon="droplet" label="Humidity" value={latest?.humidity === null || latest?.humidity === undefined ? "—" : fmt(latest.humidity, 0)} unit="%" />
                    <Metric icon="wind" label="Wind" value={latest?.windSpeed === null || latest?.windSpeed === undefined ? "—" : fmt(latest.windSpeed, 1)} unit="m/s" />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <Kpi
                      label="24h change"
                      value={summary?.delta24h == null ? "—" : fmtSigned(summary.delta24h, 0)}
                      tone={summary?.delta24h == null ? "muted" : summary.delta24h > 0 ? "bad" : "good"}
                    />
                    <Kpi label="7-day mean" value={fmtAqi(summary?.avg7d)} tone="muted" />
                  </div>

                  <div>
                    <SectionTitle title="Source point" hint="Where this reading was sampled" />
                    <div className="rounded-xl border border-[var(--line)] divide-y divide-[var(--line)]">
                      <Row k="Coordinates" v={`${detail.station.lat.toFixed(3)}, ${detail.station.lon.toFixed(3)}`} mono />
                      <Row k="Elevation" v={detail.station.elevationM !== null ? `${Math.round(detail.station.elevationM)} m` : "—"} mono />
                      <Row k="Provider" v={detail.station.agency} />
                      <Row k="Source" v={detail.station.sourceLabel} />
                      <Row k="Readings held" v={`${fmtCompact(detail.station.observationCount)} hourly records`} mono />
                      <Row k="Coverage" v={`${detail.station.completeness.toFixed(1)}% of pollutant fields`} mono />
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--line)] bg-white/[0.02] p-3">
                    <div className="flex items-center gap-2 mb-1.5">
                      <Icon name="info" size={12} className="text-[var(--accent)]" />
                      <span className="label">What this is</span>
                    </div>
                    <p className="text-[10.5px] leading-relaxed text-[var(--muted)]">{detail.station.notes}</p>
                  </div>
                </div>
              )}

              {tab === "pollutants" && (
                <div className="flex flex-col gap-4">
                  <SectionTitle
                    title="Current concentrations"
                    hint="Bar length is the pollutant's CPCB sub-index, not its mass"
                    right={
                      <span className="mono text-[8.5px] tracking-[0.12em] uppercase text-[var(--ghost)]">
                        {latest ? fmtDate(latest.observedAt, "datetime") : ""}
                      </span>
                    }
                  />
                  <div>
                    {POLLUTANT_KEYS.map((k) => (
                      <PollutantRow key={k} pollutant={k} value={latest?.[k] ?? null} subIndex={detail.aqi.subIndices.find((s) => s.pollutant === k)?.subIndex ?? null} />
                    ))}
                  </div>
                  <div className="rounded-xl border border-[var(--line)] p-3">
                    <SectionTitle title="Sub-index composition" hint="AQI equals the largest sub-index" />
                    <div className="subindex-bar">
                      {detail.aqi.subIndices.length === 0 && <div className="w-full text-center mono text-[9px] py-1 text-[var(--ghost)]">NO SUB-INDICES</div>}
                      {detail.aqi.subIndices
                        .slice()
                        .sort((a, b) => b.subIndex - a.subIndex)
                        .map((s) => (
                          <div
                            key={s.pollutant}
                            className="subindex-seg"
                            style={{
                              width: `${(s.subIndex / Math.max(1, detail.aqi.subIndices.reduce((m, x) => Math.max(m, x.subIndex), 1))) * 100}%`,
                              background: categoryColor(s.subIndex),
                            }}
                            title={`${POLLUTANTS[s.pollutant].label} → ${s.subIndex}`}
                          />
                        ))}
                    </div>
                    <div className="flex justify-between mt-1.5 mono text-[8px] text-[var(--ghost)]">
                      <span>0</span>
                      <span>{detail.aqi.subIndices.reduce((m, x) => Math.max(m, x.subIndex), 0)} max sub-index</span>
                      <span>500</span>
                    </div>
                  </div>
                  <p className="mono text-[9px] leading-relaxed text-[var(--ghost)]">
                    Concentrations are stored in canonical units (µg/m³; CO in mg/m³). Sub-indices use CPCB 24-hour breakpoints.
                  </p>
                </div>
              )}

              {tab === "trend" && (
                <div className="flex flex-col gap-3">
                  <RangePicker range={range} dataEnd={meta?.range.to ?? null} dataStart={meta?.range.from ?? null} onChange={onRange} />
                  <div className="rounded-xl border border-[var(--line)] bg-black/20 p-2 pt-3">
                    {history && history.length > 1 ? (
                      <ResponsiveContainer width="100%" height={186}>
                        <AreaChart data={chartData} margin={{ top: 4, right: 6, left: -18, bottom: 0 }}>
                          <defs>
                            <linearGradient id="detailFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={chartColor} stopOpacity={0.34} />
                              <stop offset="100%" stopColor={chartColor} stopOpacity={0.01} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 8.5, fontFamily: "JetBrains Mono", fill: "rgba(233,240,245,0.36)" }}
                            axisLine={false}
                            tickLine={false}
                            minTickGap={26}
                          />
                          <YAxis
                            tick={{ fontSize: 8.5, fontFamily: "JetBrains Mono", fill: "rgba(233,240,245,0.36)" }}
                            axisLine={false}
                            tickLine={false}
                            width={42}
                          />
                          <Tooltip content={<ChartTooltip unit="AQI" />} cursor={{ stroke: "rgba(255,255,255,0.18)" }} />
                          <ReferenceLine y={100} stroke="rgba(245,197,66,0.25)" strokeDasharray="3 4" />
                          <ReferenceLine y={200} stroke="rgba(245,138,60,0.25)" strokeDasharray="3 4" />
                          <Area type="monotone" dataKey="value" name="AQI" stroke={chartColor} strokeWidth={1.7} fill="url(#detailFill)" dot={false} />
                        </AreaChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="h-[186px] grid place-items-center mono text-[10px] text-[var(--ghost)]">NO READINGS IN THIS WINDOW</div>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <Kpi label="Window min" value={stats ? fmtAqi(stats.min) : "—"} tone="good" />
                    <Kpi label="Window mean" value={stats ? fmtAqi(stats.avg) : "—"} tone="muted" />
                    <Kpi label="Window max" value={stats ? fmtAqi(stats.max) : "—"} tone="bad" />
                  </div>
                  <div className="flex items-center gap-2 p-2.5 rounded-lg border border-[var(--line)] bg-white/[0.02]">
                    <Icon name="clock" size={12} className="text-[var(--faint)]" />
                    <span className="mono text-[9px] text-[var(--ghost)] leading-relaxed">
                      {range.preset === "24h" ? "Hourly means" : "Daily means"} · IST calendar · source timestamps normalised to UTC
                    </span>
                  </div>
                </div>
              )}

              {tab === "quality" && (
                <div className="flex flex-col gap-4">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="kpi">
                      <div className="kpi-k">Validation state</div>
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full" style={{ background: QUALITY_FLAG_META[detail.quality.flag].color }} />
                        <span className="text-[13px] font-medium">{QUALITY_FLAG_META[detail.quality.flag].label}</span>
                      </div>
                      <p className="text-[9.5px] text-[var(--ghost)] mt-1 leading-snug">{QUALITY_FLAG_META[detail.quality.flag].description}</p>
                    </div>
                    <div className="kpi">
                      <div className="kpi-k">Field completeness</div>
                      <div className="kpi-v">{detail.station.completeness.toFixed(1)}<span className="text-[11px] text-[var(--ghost)]">%</span></div>
                      <div className="bar-track mt-2">
                        <div className="bar-fill" style={{ width: `${detail.station.completeness}%`, background: "var(--accent)" }} />
                      </div>
                    </div>
                  </div>

                  <div>
                    <SectionTitle title="Per-pollutant coverage" hint="Share of hourly records where the field is populated" />
                    <div className="flex flex-col gap-2">
                      {POLLUTANT_KEYS.map((k) => {
                        const pct = detail.quality.completenessByPollutant[k] ?? 0;
                        return (
                          <div key={k} className="flex items-center gap-2.5">
                            <span className="mono text-[10px] w-12 text-[var(--muted)]">{POLLUTANTS[k].label}</span>
                            <div className="bar-track flex-1">
                              <div className="bar-fill" style={{ width: `${pct}%`, background: pct > 90 ? "var(--accent)" : pct > 50 ? "var(--warn)" : "var(--danger)" }} />
                            </div>
                            <span className="mono text-[9px] w-10 text-right text-[var(--ghost)]">{pct.toFixed(0)}%</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {(["valid", "corrected", "suspect", "incomplete"] as const).map((f) => (
                      <div key={f} className="rounded-lg border border-[var(--line)] p-2 text-center">
                        <div className="numeral text-[13px] font-semibold" style={{ color: QUALITY_FLAG_META[f].color }}>
                          {fmtCompact(f === "valid" ? detail.quality.accepted : detail.quality[f])}
                        </div>
                        <div className="mono text-[7px] uppercase tracking-[0.1em] text-[var(--ghost)] mt-0.5">{f}</div>
                      </div>
                    ))}
                  </div>

                  <div>
                    <SectionTitle title="Validation events" hint="Rules that fired for this location" />
                    {detail.quality.issues.length === 0 ? (
                      <div className="rounded-lg border border-[var(--line)] p-3 mono text-[9.5px] text-[var(--ghost)]">
                        No validation rules fired for this location.
                      </div>
                    ) : (
                      <div className="rounded-lg border border-[var(--line)] divide-y divide-[var(--line)]">
                        {detail.quality.issues.map((i) => (
                          <div key={i.code} className="p-2.5">
                            <div className="flex items-center gap-2">
                              <span className="mono text-[9px] tracking-[0.08em] text-[var(--warn)]">{i.code}</span>
                              <span className="mono text-[9px] text-[var(--ghost)] ml-auto">×{i.count}</span>
                            </div>
                            <div className="text-[9.5px] text-[var(--faint)] mt-1 leading-snug">{i.lastMessage}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <button className="btn w-full" onClick={() => onLineage(detail.station.id)}>
                    <Icon name="lineage" size={13} /> Trace raw → processed records
                  </button>
                </div>
              )}
            </div>
          </div>
        </>
      ) : null}
    </aside>
  );
}

function Metric({ icon, label, value, unit }: { icon: "thermometer" | "droplet" | "wind"; label: string; value: string; unit: string }) {
  return (
    <div className="metric-cell">
      <div className="flex items-center gap-1.5 text-[var(--ghost)]">
        <Icon name={icon} size={10} />
        <span className="mono text-[7.5px] uppercase tracking-[0.12em]">{label}</span>
      </div>
      <div className="numeral text-[15px] font-medium mt-1.5">
        {value}
        <span className="text-[9px] text-[var(--ghost)] ml-1 font-normal">{unit}</span>
      </div>
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone: "good" | "bad" | "muted" }) {
  const color = tone === "good" ? "var(--accent)" : tone === "bad" ? "var(--danger)" : "var(--text)";
  return (
    <div className="rounded-xl border border-[var(--line)] px-2.5 py-2">
      <div className="mono text-[7.5px] uppercase tracking-[0.13em] text-[var(--ghost)]">{label}</div>
      <div className="numeral text-[15px] font-semibold mt-1" style={{ color }}>
        {value}
      </div>
    </div>
  );
}

function Row({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2">
      <span className="mono text-[8.5px] uppercase tracking-[0.12em] text-[var(--ghost)]">{k}</span>
      <span className={`text-[10.5px] text-[var(--muted)] text-right ${mono ? "mono" : ""}`}>{v}</span>
    </div>
  );
}

function PollutantRow({ pollutant, value, subIndex }: { pollutant: PollutantKey; value: number | null; subIndex: number | null }) {
  const meta = POLLUTANTS[pollutant];
  const pct = subIndex === null ? 0 : Math.min(100, (subIndex / 400) * 100);
  const color = subIndex === null ? "rgba(255,255,255,0.15)" : categoryColor(subIndex);
  return (
    <div className="pollutant-row">
      <div>
        <div className="text-[11px] font-medium">{meta.label}</div>
        <div className="mono text-[8px] text-[var(--ghost)]">{meta.unit}</div>
      </div>
      <div>
        <div className="pollutant-track">
          <div className="pollutant-fill" style={{ width: `${Math.max(2, pct)}%`, background: color }} />
        </div>
        <div className="mono text-[8px] text-[var(--ghost)] mt-1">{subIndex === null ? "no sub-index" : `sub-index ${subIndex}`}</div>
      </div>
      <div className="text-right">
        <div className="numeral text-[13px] font-medium" style={{ color: value === null ? "var(--ghost)" : "var(--text)" }}>
          {value === null ? "—" : fmt(value, meta.decimals)}
        </div>
        <div className="mono text-[7.5px] text-[var(--ghost)]">{value === null ? "not reported" : meta.unit}</div>
      </div>
    </div>
  );
}

function DetailSkeleton({ onClose }: { onClose: () => void }) {
  return (
    <div className="p-4 flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="skeleton h-4 w-32" />
        <button className="btn-icon" onClick={onClose} aria-label="Close">
          <Icon name="close" size={14} />
        </button>
      </div>
      <div className="flex gap-4">
        <div className="skeleton w-24 h-24 rounded-full" />
        <div className="flex-1 flex flex-col gap-2 justify-center">
          <div className="skeleton h-5 w-24" />
          <div className="skeleton h-3 w-full" />
          <div className="skeleton h-3 w-2/3" />
        </div>
      </div>
      <div className="skeleton h-9 w-full" />
      <div className="skeleton h-24 w-full" />
      <div className="skeleton h-24 w-full" />
    </div>
  );
}
