import type { DatasetMeta } from "@shared/types";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/useAsync";
import { AQI_CATEGORIES } from "@shared/aqi";
import { fmtDate } from "@/lib/format";
import { EmptyState, SectionTitle } from "../charts";
import { Icon } from "../Icons";

export default function MethodologyView({ meta }: { meta: DatasetMeta | null }) {
  const { data, loading, error } = useAsync(() => api.methodology(), []);

  if (loading && !data) return <div className="skeleton h-[420px]" />;
  if (error) return <EmptyState title="Methodology unavailable" hint={error} icon="database" />;
  if (!data) return null;

  return (
    <div className="flex flex-col gap-5 max-w-[1180px]">
      {meta?.dataMode === "demo" && (
        <div className="rounded-xl border p-3 flex items-start gap-2.5" style={{ borderColor: "rgba(242,184,75,0.4)", background: "rgba(242,184,75,0.07)" }}>
          <Icon name="alert" size={14} className="text-[var(--warn)] mt-0.5 shrink-0" />
          <div>
            <div className="text-[11.5px] font-medium text-[var(--warn)]">DEMO DATA ACTIVE</div>
            <p className="text-[10px] leading-relaxed text-[var(--muted)] mt-1">
              The database currently contains synthetic readings generated locally. They are explicitly labelled throughout the
              interface and must not be interpreted as real air quality.
            </p>
          </div>
        </div>
      )}

      <section className="grid grid-cols-1 lg:grid-cols-[1.25fr_1fr] gap-4">
        <div>
          <SectionTitle title="Index methodology" hint={data.aqi.source} />
          <div className="rounded-2xl border border-[var(--line)] p-4">
            <div className="mono text-[11px] text-[var(--accent)] mb-3">AQI = MAX( sub-index(pollutant) )</div>
            <p className="text-[11px] leading-relaxed text-[var(--muted)]">{data.aqi.method}</p>
            <div className="mt-3 p-3 rounded-lg bg-black/30 border border-[var(--line)]">
              <div className="mono text-[9px] text-[var(--ghost)] leading-relaxed">
                I = ((I<sub>hi</sub> − I<sub>lo</sub>) / (C<sub>hi</sub> − C<sub>lo</sub>)) × (C − C<sub>lo</sub>) + I<sub>lo</sub>
              </div>
              <p className="text-[9.5px] text-[var(--ghost)] mt-2 leading-relaxed">
                Linear interpolation between the CPCB breakpoint band containing the concentration. A valid index requires at least{" "}
                {data.aqi.minPollutants} pollutants; below that the value is withheld rather than imputed.
              </p>
            </div>
            <p className="text-[10.5px] leading-relaxed text-[var(--muted)] mt-3">{data.aqi.dominantRule}</p>
          </div>
        </div>

        <div>
          <SectionTitle title="Reported vs calculated" hint="These are never interchangeable" />
          <div className="rounded-2xl border border-[var(--line)] p-4 flex flex-col gap-3">
            <div className="p-2.5 rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)]">
              <div className="flex items-center gap-2">
                <Icon name="check" size={11} className="text-[var(--accent)]" />
                <span className="mono text-[9px] tracking-[0.12em] uppercase text-[var(--accent)]">Calculated AQI</span>
              </div>
              <p className="text-[10px] text-[var(--muted)] mt-1.5 leading-relaxed">
                Derived in this system from pollutant concentrations using the CPCB sub-index method. Always available when ≥3
                pollutants exist.
              </p>
            </div>
            <div className="p-2.5 rounded-lg border border-[var(--line)] bg-white/[0.02]">
              <div className="flex items-center gap-2">
                <Icon name="info" size={11} className="text-[var(--faint)]" />
                <span className="mono text-[9px] tracking-[0.12em] uppercase text-[var(--faint)]">Reported AQI</span>
              </div>
              <p className="text-[10px] text-[var(--muted)] mt-1.5 leading-relaxed">
                Stored only when an authority publishes it (CPCB connector). It is never back-filled from the calculated value.
              </p>
            </div>
            <div className="mono text-[9px] text-[var(--ghost)] leading-relaxed border-t border-[var(--line)] pt-2">
              {meta?.reportedAqiAvailable ? "Reported AQI values are present in this dataset." : "No officially reported AQI is available for the active source — every badge in the app reads CALCULATED."}
            </div>
          </div>
        </div>
      </section>

      <section>
        <SectionTitle title="CPCB categories" hint="Six bands, 0–500" />
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
          {AQI_CATEGORIES.map((c) => (
            <div key={c.key} className="rounded-xl border p-3" style={{ borderColor: `${c.color}33`, background: `${c.color}0d` }}>
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-sm" style={{ background: c.color }} />
                <span className="text-[11px] font-medium" style={{ color: c.color }}>
                  {c.label}
                </span>
              </div>
              <div className="mono text-[15px] font-semibold mt-1.5" style={{ color: c.color }}>
                {c.min}–{c.max}
              </div>
              <p className="text-[9px] text-[var(--ghost)] leading-snug mt-1">{c.advisory}</p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <SectionTitle title="Concentration breakpoints" hint="CPCB 24-hour averaging bands used for each sub-index" />
        <div className="rounded-xl border border-[var(--line)] overflow-x-auto">
          <table className="dtable">
            <thead>
              <tr>
                <th>Pollutant</th>
                <th>Unit</th>
                <th colSpan={6}>Breakpoint concentration by AQI band</th>
                <th>Health note</th>
              </tr>
            </thead>
            <tbody>
              {data.aqi.pollutants.map((p) => (
                <tr key={p.key}>
                  <td className="text-[11px] font-medium whitespace-nowrap">{p.label}</td>
                  <td className="mono text-[9px] text-[var(--ghost)]">{p.unit}</td>
                  {p.breakpoints.map((b, i) => (
                    <td key={i} className="mono text-[9.5px]" style={{ color: AQI_CATEGORIES[i]?.color ?? "var(--muted)" }}>
                      ≤{b}
                    </td>
                  ))}
                  <td className="text-[9.5px] text-[var(--ghost)] max-w-[280px] leading-snug">{p.healthNote}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mono text-[9px] text-[var(--ghost)] mt-1.5">
          Bands map to AQI 0–50, 51–100, 101–200, 201–300, 301–400 and 401–500 respectively.
        </p>
      </section>

      <section>
        <SectionTitle title="Pipeline & guarantees" hint="Six stages, each with an auditable contract" />
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
          {data.pipeline.map((p, i) => (
            <div key={p.stage} className="rounded-xl border border-[var(--line)] p-3">
              <div className="flex items-center gap-2">
                <span className="mono text-[9px] text-[var(--accent)] opacity-70">{String(i + 1).padStart(2, "0")}</span>
                <span className="text-[11.5px] font-medium">{p.stage}</span>
              </div>
              <p className="text-[9.5px] leading-relaxed text-[var(--ghost)] mt-1.5">{p.description}</p>
              <ul className="mt-2 flex flex-col gap-1">
                {p.guarantees.map((g) => (
                  <li key={g} className="flex items-start gap-1.5">
                    <span className="w-1 h-1 rounded-full bg-[var(--accent)] mt-1.5 shrink-0 opacity-70" />
                    <span className="text-[9px] text-[var(--muted)] leading-snug">{g}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section>
          <SectionTitle title="Validation rules" hint={`${data.validationRules.length} configured guards`} />
          <div className="rounded-xl border border-[var(--line)] overflow-hidden max-h-[300px] overflow-y-auto scroll-thin">
            <table className="dtable">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Description</th>
                  <th>Severity</th>
                </tr>
              </thead>
              <tbody>
                {data.validationRules.map((r) => (
                  <tr key={r.code}>
                    <td className="mono text-[9px] text-[var(--muted)] whitespace-nowrap">{r.code}</td>
                    <td className="text-[10px] text-[var(--ghost)]">{r.description}</td>
                    <td className="mono text-[9px] text-[var(--faint)]">{r.severity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <SectionTitle title="Unit standardisation" hint="Applied during normalisation, logged per field" />
          <div className="rounded-xl border border-[var(--line)] overflow-hidden">
            <table className="dtable">
              <thead>
                <tr>
                  <th>From</th>
                  <th>To</th>
                  <th>Factor</th>
                </tr>
              </thead>
              <tbody>
                {data.units.map((u) => (
                  <tr key={u.from}>
                    <td className="text-[10px] text-[var(--muted)]">{u.from}</td>
                    <td className="text-[10px] text-[var(--muted)]">{u.to}</td>
                    <td className="mono text-[9.5px] text-[var(--accent)]">{u.factor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section>
        <SectionTitle title="Sources" hint="Every reading is attributed to one of these" right={<span className="mono text-[9px] text-[var(--ghost)]">DB {meta ? `${(meta.database.sizeBytes / 1024 / 1024).toFixed(0)} MB` : ""}</span>} />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          {data.sources.map((s) => (
            <div key={s.id} className="rounded-xl border border-[var(--line)] p-3">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: s.kind === "synthetic" ? "var(--warn)" : s.kind === "live-station" ? "var(--accent)" : "#7FB3FF" }} />
                <span className="text-[10.5px] font-medium">{s.label}</span>
              </div>
              <div className="mono text-[8px] uppercase tracking-[0.12em] text-[var(--ghost)] mt-1">{s.kind}</div>
              <p className="text-[9.5px] leading-relaxed text-[var(--faint)] mt-1.5">{s.note}</p>
              {s.url && (
                <a href={s.url} target="_blank" rel="noreferrer" className="mono text-[9px] text-[var(--accent)] inline-flex items-center gap-1 mt-2 hover:underline">
                  Documentation <Icon name="external" size={9} />
                </a>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-[var(--line)] bg-white/[0.02] p-4">
        <SectionTitle title="Disclaimer" hint={data.dataMode === "demo" ? "DEMO DATA" : "Active dataset"} />
        <p className="text-[10.5px] leading-relaxed text-[var(--muted)]">{data.disclaimer}</p>
        <p className="text-[10px] leading-relaxed text-[var(--ghost)] mt-2">{meta?.modeNote}</p>
        <div className="flex items-center gap-4 mt-3 pt-3 border-t border-[var(--line)] mono text-[9px] text-[var(--ghost)]">
          <span>DB BUILT {fmtDate(meta?.generatedAt, "datetime")}</span>
          <span>{meta?.observationCount.toLocaleString("en-IN")} OBSERVATIONS</span>
          <span>{meta?.rawCount.toLocaleString("en-IN")} RAW ROWS</span>
        </div>
      </section>
    </div>
  );
}
