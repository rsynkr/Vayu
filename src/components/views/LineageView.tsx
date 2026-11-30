import { Fragment, useEffect, useState } from "react";
import type { StationSummary, TraceDetail } from "@shared/types";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/useAsync";
import { fmt, fmtAqi, fmtDate } from "@/lib/format";
import { EmptyState, SectionTitle } from "../charts";
import { Icon } from "../Icons";

const STATUSES = [
  { key: "all", label: "All" },
  { key: "accepted", label: "Accepted" },
  { key: "corrected", label: "Corrected" },
  { key: "rejected", label: "Rejected" },
  { key: "duplicate", label: "Duplicates" },
];

const STATUS_TONE: Record<string, { color: string; label: string }> = {
  accepted: { color: "#2FD48F", label: "ACCEPTED" },
  corrected: { color: "#F2B84B", label: "CORRECTED" },
  rejected: { color: "#EF4E4E", label: "REJECTED" },
  duplicate: { color: "#F58A3C", label: "DUPLICATE" },
};

export default function LineageView({
  stations,
  stationFilter,
  onChangeStation,
}: {
  stations: StationSummary[];
  stationFilter: string | null;
  onChangeStation: (id: string | null) => void;
}) {
  const [status, setStatus] = useState("all");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [detail, setDetail] = useState<TraceDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const { data, loading, error, reload } = useAsync(
    () => api.trace({ limit: 60, status, station: stationFilter ?? undefined }),
    [status, stationFilter],
  );

  useEffect(() => {
    if (expanded === null) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);
    api
      .traceDetail(expanded)
      .then((d) => {
        if (!cancelled) {
          setDetail(d);
          setDetailLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setDetailError((err as Error).message);
          setDetailLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [expanded]);

  const stationName = stationFilter ? stations.find((s) => s.id === stationFilter)?.city : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {STATUSES.map((s) => (
            <button
              key={s.key}
              onClick={() => setStatus(s.key)}
              className="h-7 px-2.5 rounded-lg mono text-[10px] tracking-wide transition-colors"
              style={{
                background: status === s.key ? "rgba(110,231,199,0.13)" : "rgba(255,255,255,0.025)",
                color: status === s.key ? "var(--accent)" : "var(--faint)",
                border: `1px solid ${status === s.key ? "var(--accent-line)" : "var(--line)"}`,
              }}
            >
              {s.label}
            </button>
          ))}
          {stationName && (
            <span className="chip" data-on>
              <Icon name="pin" size={9} /> {stationName}
              <button onClick={() => onChangeStation(null)} aria-label="Clear station filter">
                <Icon name="close" size={9} />
              </button>
            </span>
          )}
        </div>
        <button className="btn btn-ghost h-7 px-2 text-[10px]" onClick={reload}>
          <Icon name="refresh" size={11} /> Refresh
        </button>
      </div>

      <div className="rounded-xl border border-[var(--line)] bg-white/[0.02] p-3">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Step n="01" title="Extract" text="Upstream payload stored verbatim with source and source record id." />
          <Step n="02" title="Normalise" text="Units and timestamps standardised; original remains in payload_json." />
          <Step n="03" title="Validate" text="Rules fire into validation_issues, keyed to the raw row." />
          <Step n="04" title="Load" text="Processed row references its raw row by raw_id — a real foreign key." />
        </div>
      </div>

      {loading && !data ? (
        <div className="skeleton h-[340px]" />
      ) : error ? (
        <EmptyState title="Lineage unavailable" hint={error} icon="database" />
      ) : !data || data.length === 0 ? (
        <EmptyState title="No raw records match" hint="Try another status filter or clear the station filter." icon="database" />
      ) : (
        <div className="rounded-xl border border-[var(--line)] overflow-hidden">
          <div className="max-h-[52vh] overflow-y-auto scroll-thin">
            <table className="dtable">
              <thead>
                <tr>
                  <th>Raw</th>
                  <th>Location</th>
                  <th>Observed (IST)</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>AQI</th>
                  <th>Issues</th>
                  <th>Hash</th>
                </tr>
              </thead>
              <tbody>
                {data.map((row) => {
                  const tone = STATUS_TONE[row.status] ?? { color: "var(--faint)", label: row.status.toUpperCase() };
                  const open = expanded === row.rawId;
                  return (
                    <Fragment key={row.rawId}>
                      <tr key={row.rawId} data-click role="button" tabIndex={0} onClick={() => setExpanded(open ? null : row.rawId)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setExpanded(open ? null : row.rawId); } }}>
                        <td className="mono text-[var(--ghost)]">
                          <span className="flex items-center gap-1.5">
                            <Icon name={open ? "chevron-down" : "arrow-up-right"} size={9} className="opacity-50" />
                            #{row.rawId}
                          </span>
                        </td>
                        <td>
                          <div className="text-[11px]">{row.city}</div>
                          <div className="mono text-[8px] uppercase tracking-[0.08em] text-[var(--ghost)]">{row.state}</div>
                        </td>
                        <td className="mono text-[10px] text-[var(--muted)]">{fmtDate(row.observedAt, "datetime")}</td>
                        <td>
                          <span className="badge" style={{ color: tone.color, background: `${tone.color}12`, borderColor: `${tone.color}33` }}>
                            {tone.label}
                          </span>
                        </td>
                        <td className="mono text-right text-[var(--muted)]">{fmtAqi(row.aqi)}</td>
                        <td className="mono text-[9px] text-[var(--warn)] max-w-[190px] truncate" title={row.issues ?? ""}>
                          {row.issues ?? <span className="text-[var(--ghost)]">none</span>}
                        </td>
                        <td className="mono text-[9px] text-[var(--ghost)]">{row.rawHash.slice(0, 10)}…</td>
                      </tr>
                      {open && (
                        <tr key={`${row.rawId}-detail`}>
                          <td colSpan={7} style={{ padding: 0, background: "rgba(0,0,0,0.22)" }}>
                            <TraceDetailPanel detail={detail} loading={detailLoading} error={detailError} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <p className="mono text-[9px] leading-relaxed text-[var(--ghost)]">
        Hash = SHA-256 of <span className="text-[var(--faint)]">source | station | observed_at</span>, truncated to 32 hex chars. A repeat of the same triple is blocked before it
        can reach a chart, and is retained once as a duplicate for inspection.
      </p>
    </div>
  );
}

function Step({ n, title, text }: { n: string; title: string; text: string }) {
  return (
    <div className="flex gap-2">
      <span className="mono text-[9px] text-[var(--accent)] opacity-70">{n}</span>
      <div>
        <div className="text-[10.5px] font-medium">{title}</div>
        <p className="text-[9.5px] leading-snug text-[var(--ghost)] mt-0.5">{text}</p>
      </div>
    </div>
  );
}

function TraceDetailPanel({ detail, loading, error }: { detail: TraceDetail | null; loading: boolean; error: string | null }) {
  if (loading) return <div className="p-4 skeleton h-32 m-3" />;
  if (error) return <div className="p-4 mono text-[10px] text-[var(--danger)]">{error}</div>;
  if (!detail) return null;

  const changed = detail.fieldDiff.filter((f) => f.changed);
  const same = detail.fieldDiff.filter((f) => !f.changed && f.rawValue !== null);

  return (
    <div className="p-3.5 grid grid-cols-1 lg:grid-cols-[1fr_1.15fr] gap-3">
      <div>
        <SectionTitle
          title="Raw payload"
          hint={`source: ${detail.raw.source} · record ${detail.raw.sourceRecordId ?? "—"}`}
          right={<span className="badge badge-outline">{detail.raw.status}</span>}
        />
        <pre className="mono text-[9px] leading-relaxed text-[var(--muted)] bg-black/40 border border-[var(--line)] rounded-lg p-2.5 max-h-[220px] overflow-auto scroll-thin whitespace-pre-wrap break-words">
          {JSON.stringify(detail.raw.payload, null, 2)}
        </pre>
      </div>
      <div>
        <SectionTitle
          title="Field trace"
          hint={`${changed.length} field(s) transformed · hash ${detail.raw.hash.slice(0, 12)}…`}
          right={
            <span className="mono text-[8.5px] text-[var(--ghost)]">
              ingested {fmtDate(detail.raw.ingestedAt, "datetime")}
            </span>
          }
        />
        <div className="rounded-lg border border-[var(--line)] overflow-hidden">
          <table className="dtable">
            <thead>
              <tr>
                <th>Field</th>
                <th>Raw</th>
                <th>Processed</th>
              </tr>
            </thead>
            <tbody>
              {detail.fieldDiff.map((f) => (
                <tr key={f.field} style={f.changed ? { background: "rgba(242,184,75,0.06)" } : undefined}>
                  <td className="mono text-[9.5px] text-[var(--muted)]">
                    {f.changed && <span className="inline-block w-1 h-1 rounded-full bg-[var(--warn)] mr-1.5 align-middle" />}
                    {f.field}
                  </td>
                  <td className="mono text-[9.5px] text-[var(--ghost)]">{f.rawValue ?? "—"}</td>
                  <td className="mono text-[9.5px]" style={{ color: f.changed ? "var(--warn)" : "var(--muted)" }}>
                    {f.processedValue === null ? "—" : fmt(Number(f.processedValue), Math.abs(Number(f.processedValue)) < 10 ? 2 : 1)}
                  </td>
                </tr>
              ))}
              {same.length === 0 && changed.length === 0 && (
                <tr>
                  <td colSpan={3} className="mono text-[9.5px] text-[var(--ghost)] p-3">
                    Raw payload has no per-field values (duplicate summary record).
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {detail.issues.length > 0 && (
          <div className="mt-2 flex flex-col gap-1">
            {detail.issues.map((i, idx) => (
              <div key={idx} className="flex items-start gap-2 rounded-md border border-[var(--line)] px-2 py-1.5">
                <span className="mono text-[8.5px] text-[var(--warn)] shrink-0">{i.code}</span>
                <span className="text-[9.5px] text-[var(--faint)] leading-snug">{i.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
