import type { DatasetMeta, SchedulerStatus } from "@shared/types";
import type { DateRange } from "@/lib/range";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/useAsync";
import { fmt, fmtCompact, fmtDate, fmtSigned, gradeColor, relativeTime } from "@/lib/format";
import { EmptyState, RangePicker, SectionTitle } from "../charts";
import { Icon } from "../Icons";

function until(iso: string | null): string {
  if (!iso) return "—";
  const ms = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(ms)) return "—";
  if (ms <= 1_000) return "now";
  const m = Math.floor(ms / 60_000);
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  if (m >= 1) return `in ${m}m`;
  return `in ${Math.max(1, Math.round(ms / 1000))}s`;
}

export default function QualityView({
  range,
  onRange,
  meta,
  scheduler,
  onToggleScheduler,
}: {
  range: DateRange;
  onRange: (r: DateRange) => void;
  meta: DatasetMeta | null;
  scheduler: SchedulerStatus | null;
  onToggleScheduler: () => void;
}) {
  const { data, loading, error, reload } = useAsync(() => api.dataQuality({ from: range.from, to: range.to }), [range.from, range.to]);

  if (loading && !data) {
    return (
      <div className="flex flex-col gap-4">
        <div className="skeleton h-10 w-64" />
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="skeleton h-20" />
          ))}
        </div>
        <div className="skeleton h-64" />
      </div>
    );
  }
  if (error) return <EmptyState title="Quality report unavailable" hint={error} icon="database" />;
  if (!data) return null;

  const t = data.totals;
  const totalRawAttempts = t.raws;
  const funnel = [
    { label: "Raw records seen", value: totalRawAttempts, color: "var(--muted)" },
    { label: "Duplicates blocked", value: t.duplicates, color: "var(--warn)" },
    { label: "Rejected by validation", value: t.rejected, color: "var(--danger)" },
    { label: "Accepted", value: t.observations, color: "var(--accent)" },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="badge badge-outline">{fmtDate(data.range.from)} → {fmtDate(data.range.to)}</span>
          <span className="mono text-[9px] text-[var(--ghost)]">IST calendar window</span>
        </div>
        <div className="flex items-center gap-2">
          <RangePicker range={range} dataEnd={meta?.range.to ?? null} dataStart={meta?.range.from ?? null} onChange={onRange} />
          <button className="btn btn-ghost h-7 px-2 text-[10px]" onClick={reload}>
            <Icon name="refresh" size={11} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
        <Kpi label="Observations" value={fmt(t.observations)} tone="text" />
        <Kpi label="With valid AQI" value={fmt(t.withAqi)} tone="good" />
        <Kpi label="Corrections applied" value={fmtSigned(t.corrected)} tone={t.corrected ? "warn" : "text"} />
        <Kpi label="Rejected" value={fmt(t.rejected)} tone={t.rejected ? "bad" : "text"} />
        <Kpi label="Duplicates blocked" value={fmt(t.duplicates)} tone={t.duplicates ? "warn" : "text"} />
        <Kpi label="Unit-standardised fields" value={fmtCompact(t.standardisedFields)} tone="text" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1.15fr_1fr] gap-4">
        <section>
          <SectionTitle title="Ingest funnel" hint="Every raw attempt is accounted for" />
          <div className="rounded-2xl border border-[var(--line)] p-3.5 flex flex-col gap-3">
            {funnel.map((f) => {
              const pct = totalRawAttempts ? (f.value / totalRawAttempts) * 100 : 0;
              return (
                <div key={f.label}>
                  <div className="flex items-baseline justify-between mb-1">
                    <span className="text-[10.5px] text-[var(--muted)]">{f.label}</span>
                    <span className="mono text-[10.5px]" style={{ color: f.color }}>
                      {fmt(f.value)}
                      <span className="text-[var(--ghost)] ml-1.5">{pct.toFixed(1)}%</span>
                    </span>
                  </div>
                  <div className="bar-track">
                    <div className="bar-fill" style={{ width: `${Math.max(1, pct)}%`, background: f.color }} />
                  </div>
                </div>
              );
            })}
            <div className="mt-1 p-2.5 rounded-lg border border-[var(--line)] bg-white/[0.02]">
              <p className="mono text-[9px] leading-relaxed text-[var(--ghost)]">
                {t.rejected === 0
                  ? "No record failed validation in this window. The upstream model is structurally complete; the quality constraint here is spatial resolution (~40 km), not row integrity."
                  : "Rejected records remain queryable in the lineage view with their rejection reason and the rule that fired."}
              </p>
            </div>
          </div>
        </section>

        <section>
          <SectionTitle title="Field completeness" hint="Populated pollutant values / total observations" />
          <div className="rounded-2xl border border-[var(--line)] p-3.5 flex flex-col gap-2.5">
            {data.completeness.map((c) => (
              <div key={c.pollutant}>
                <div className="flex items-baseline justify-between mb-1">
                  <span className="mono text-[9.5px] text-[var(--muted)]">{c.label}</span>
                  <span className="mono text-[9px] text-[var(--ghost)]">
                    {fmt(c.present)} / {fmt(c.total)} · {c.pct.toFixed(1)}%
                  </span>
                </div>
                <div className="bar-track">
                  <div
                    className="bar-fill"
                    style={{ width: `${c.pct}%`, background: c.pct > 97 ? "var(--accent)" : c.pct > 80 ? "var(--warn)" : "var(--danger)" }}
                  />
                </div>
              </div>
            ))}
            <div className="mt-2 pt-2.5 border-t border-[var(--line)]">
              <div className="flex items-center justify-between mb-1.5">
                <span className="mono text-[8px] uppercase tracking-[0.14em] text-[var(--ghost)]">Freshness distribution</span>
                <span className="mono text-[8px] text-[var(--ghost)]">{data.freshness.length} stations</span>
              </div>
              <div className="flex h-1.5 rounded-full overflow-hidden bg-white/[0.06]">
                {data.freshnessBuckets.map((b, i) => (
                  <div
                    key={b.label}
                    style={{
                      width: `${(b.count / Math.max(1, data.freshness.length)) * 100}%`,
                      background: ["var(--accent)", "#A9D95B", "#F5C542", "#F58A3C", "#EF4E4E"][i],
                      opacity: b.count ? 1 : 0,
                    }}
                    title={`${b.label}: ${b.count} station(s)`}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5">
                {data.freshnessBuckets.map((b, i) => (
                  <span key={b.label} className="mono text-[7.5px] text-[var(--ghost)] flex items-center gap-1">
                    <span className="w-1 h-1 rounded-full" style={{ background: ["var(--accent)", "#A9D95B", "#F5C542", "#F58A3C", "#EF4E4E"][i] }} />
                    {b.label} · {b.count}
                  </span>
                ))}
              </div>
            </div>
            {data.completeness.some((c) => c.pct < 5) && (
              <p className="mono text-[8.5px] leading-relaxed text-[var(--warn)] mt-1 border-t border-[var(--line)] pt-2">
                {data.completeness.filter((c) => c.pct < 5).map((c) => c.label).join(", ")} is not populated by the active source — the
                column is retained, but no sub-index is calculated from it.
              </p>
            )}
          </div>
        </section>
      </div>

      <section>
        <SectionTitle title="Validation rules" hint="Configured guards and how often each fired in the window" right={<span className="mono text-[9px] text-[var(--ghost)]">{data.rules.filter((r) => r.fired > 0).length} of {data.rules.length} fired</span>} />
        <div className="rounded-xl border border-[var(--line)] overflow-hidden">
          <table className="dtable">
            <thead>
              <tr>
                <th>Rule</th>
                <th>Description</th>
                <th>Severity</th>
                <th style={{ textAlign: "right" }}>Fired</th>
              </tr>
            </thead>
            <tbody>
              {data.rules.map((r) => (
                <tr key={r.code}>
                  <td className="mono text-[9.5px] text-[var(--muted)] whitespace-nowrap">{r.code}</td>
                  <td className="text-[var(--faint)] text-[10.5px]">{r.description}</td>
                  <td>
                    <SeverityBadge severity={r.severity} />
                  </td>
                  <td className="mono text-right" style={{ color: r.fired > 0 ? "var(--warn)" : "var(--ghost)" }}>
                    {r.fired}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-[1.2fr_1fr] gap-4">
        <section>
          <SectionTitle title="Station freshness & coverage" hint="Score = 65% completeness + 35% recency" right={<span className="mono text-[9px] text-[var(--ghost)]">{data.freshness.length} stations</span>} />
          <div className="rounded-xl border border-[var(--line)] overflow-hidden max-h-[280px] overflow-y-auto scroll-thin">
            <table className="dtable">
              <thead>
                <tr>
                  <th>City</th>
                  <th>Grade</th>
                  <th style={{ textAlign: "right" }}>Coverage</th>
                  <th style={{ textAlign: "right" }}>Lag</th>
                  <th style={{ textAlign: "right" }}>Rows</th>
                </tr>
              </thead>
              <tbody>
                {data.freshness.map((f) => (
                  <tr key={f.stationId}>
                    <td>
                      <div className="text-[11px]">{f.city}</div>
                      <div className="mono text-[8px] uppercase tracking-[0.08em] text-[var(--ghost)]">{f.state}</div>
                    </td>
                    <td>
                      <span className="mono text-[10px] font-semibold" style={{ color: gradeColor(f.grade) }}>
                        {f.grade}
                      </span>
                    </td>
                    <td className="mono text-right">{f.completeness.toFixed(0)}%</td>
                    <td className="mono text-right" style={{ color: (f.lagHours ?? 0) > 3 ? "var(--warn)" : "var(--ghost)" }}>
                      {f.lagHours === null ? "—" : `${f.lagHours}h`}
                    </td>
                    <td className="mono text-right text-[var(--ghost)]">{f.observationCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <SectionTitle
            title="Automatic ingest"
            hint="Scheduled inside the API process · incremental fetches"
            right={
              <button
                className="switch"
                data-on={scheduler?.enabled ?? false}
                aria-pressed={Boolean(scheduler?.enabled)}
                onClick={onToggleScheduler}
                title={scheduler?.enabled ? "Pause automatic ingest" : "Resume automatic ingest"}
              />
            }
          />
          <div className="rounded-xl border border-[var(--line)] p-3 mb-3">
            <div className="flex items-center gap-2">
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ background: scheduler?.enabled ? "var(--accent)" : "var(--ghost)", boxShadow: scheduler?.enabled ? "0 0 8px var(--accent)" : "none" }}
              />
              <span className="mono text-[9.5px] uppercase tracking-[0.1em]" style={{ color: scheduler?.enabled ? "var(--accent)" : "var(--faint)" }}>
                {scheduler?.enabled ? "Scheduler armed" : "Scheduler paused"}
              </span>
              <span className="mono text-[8.5px] text-[var(--ghost)] ml-auto">
                {scheduler ? `every ${scheduler.intervalMinutes}m` : "—"}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 mt-2.5">
              <MiniStat k="next run" v={scheduler?.enabled ? until(scheduler?.nextRunAt ?? null) : "paused"} color="var(--accent)" />
              <MiniStat
                k="last auto run"
                v={scheduler?.lastRunAt ? relativeTime(scheduler.lastRunAt) : "—"}
              />
              <MiniStat
                k="last accepted"
                v={scheduler?.lastRun ? fmtCompact(scheduler.lastRun.accepted) : "—"}
                color={scheduler?.lastRun && scheduler.lastRun.accepted > 0 ? "var(--accent)" : undefined}
              />
              <MiniStat
                k="failures"
                v={scheduler ? String(scheduler.consecutiveFailures) : "—"}
                color={scheduler?.consecutiveFailures ? "var(--danger)" : undefined}
              />
            </div>
            {scheduler?.lastError && (
              <p className="mono text-[8.5px] text-[var(--danger)] mt-2 leading-relaxed break-words">{scheduler.lastError}</p>
            )}
            {!scheduler && <p className="mono text-[9px] text-[var(--ghost)] mt-2">Scheduler status unavailable.</p>}
          </div>

          <SectionTitle title="Pipeline runs" hint="Reconciliation counters per ingest" />
          <div className="flex flex-col gap-2">
            {data.runs.map((r) => (
              <div key={r.id} className="rounded-xl border border-[var(--line)] p-3">
                <div className="flex items-center gap-2">
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ background: r.status === "success" ? "var(--accent)" : r.status === "running" ? "var(--warn)" : "var(--danger)" }}
                  />
                  <span className="mono text-[9.5px] text-[var(--muted)]">RUN #{r.id}</span>
                  <span className="badge badge-outline ml-auto">{r.source}</span>
                </div>
                <div className="grid grid-cols-4 gap-1 mt-2">
                  <MiniStat k="in" v={fmtCompact(r.recordsIn)} />
                  <MiniStat k="ok" v={fmtCompact(r.accepted)} color="var(--accent)" />
                  <MiniStat k="rej" v={fmtCompact(r.rejected)} color={r.rejected ? "var(--danger)" : undefined} />
                  <MiniStat k="dup" v={fmtCompact(r.duplicates)} color={r.duplicates ? "var(--warn)" : undefined} />
                </div>
                <div className="flex items-center justify-between mt-2 mono text-[8.5px] text-[var(--ghost)]">
                  <span>{r.finishedAt ? relativeTime(r.finishedAt) : "in progress"}</span>
                  <span>{r.durationMs === null ? "—" : `${(r.durationMs / 1000).toFixed(1)}s`} · {fmtCompact(r.conversions)} conv.</span>
                </div>
              </div>
            ))}
            {data.runs.length === 0 && <div className="empty-state text-[11px]">No pipeline runs recorded</div>}
          </div>
        </section>
      </div>

      <div className="rounded-xl border border-[var(--line)] bg-white/[0.02] p-3 flex items-start gap-2.5">
        <Icon name="info" size={12} className="text-[var(--accent)] mt-0.5 shrink-0" />
        <p className="text-[10px] leading-relaxed text-[var(--muted)]">
          Unit standardisations are counted per field, not per record: one CO conversion and one wind conversion per observation.
          They are deliberate, documented transforms — not data-quality defects — and they never alter a stored concentration
          without leaving the original in <span className="mono text-[9px]">payload_json</span>.
        </p>
      </div>
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "text" | "good" | "bad" | "warn" }) {  const color = tone === "good" ? "var(--accent)" : tone === "bad" ? "var(--danger)" : tone === "warn" ? "var(--warn)" : "var(--text)";
  return (
    <div className="kpi">
      <div className="kpi-k">{label}</div>
      <div className="kpi-v" style={{ color }}>
        {value}
      </div>
    </div>
  );
}

function MiniStat({ k, v, color }: { k: string; v: string; color?: string }) {  return (
    <div className="rounded-md bg-white/[0.025] px-1.5 py-1">
      <div className="mono text-[7px] uppercase tracking-[0.1em] text-[var(--ghost)]">{k}</div>
      <div className="mono text-[11px]" style={{ color: color ?? "var(--muted)" }}>
        {v}
      </div>
    </div>
  );
}

function SeverityBadge({ severity }: { severity: string }) {
  const map: Record<string, string> = { critical: "var(--danger)", high: "var(--warn)", medium: "#F5C542", low: "var(--faint)" };
  const c = map[severity] ?? "var(--faint)";
  return (
    <span className="badge" style={{ color: c, background: `${c}12`, borderColor: `${c}30` }}>
      {severity}
    </span>
  );
}
