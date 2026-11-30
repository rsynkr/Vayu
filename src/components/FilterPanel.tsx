import { useEffect, useRef } from "react";
import { AQI_CATEGORIES } from "@shared/aqi";
import type { DatasetMeta, StationSummary } from "@shared/types";
import { Icon } from "./Icons";
import { categoryColor, fmtAqi, fmtDate } from "@/lib/format";

export interface Filters {
  search: string;
  state: string;
  categories: string[];
  onlyComplete: boolean;
}

interface Props {
  filters: Filters;
  onChange: (next: Filters) => void;
  stations: StationSummary[];
  filtered: StationSummary[];
  meta: DatasetMeta | null;
  onSelect: (id: string) => void;
  onClose: () => void;
}

export function FilterPanel({ filters, onChange, stations, filtered, meta, onSelect, onClose }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const counts = AQI_CATEGORIES.reduce<Record<string, number>>((acc, c) => {
    acc[c.key] = stations.filter((s) => s.latest?.category === c.key).length;
    return acc;
  }, {});

  const toggleCategory = (key: string) => {
    const set = new Set(filters.categories);
    if (set.has(key)) set.delete(key);
    else set.add(key);
    onChange({ ...filters, categories: [...set] });
  };

  const reset = () => onChange({ search: "", state: "all", categories: [], onlyComplete: false });

  const results = [...filtered].sort((a, b) => (b.latest?.aqi ?? -1) - (a.latest?.aqi ?? -1)).slice(0, 7);

  return (
    <div className="filter-card panel corner-ticks">
      <div className="flex items-center gap-2 px-3.5 pt-3.5 pb-2.5">
        <Icon name="filter" size={13} className="text-[var(--accent)]" />
        <span className="text-[12px] font-medium tracking-wide">Explore locations</span>
        <button className="btn-icon ml-auto -mr-2" onClick={onClose} aria-label="Close">
          <Icon name="close" size={14} />
        </button>
      </div>

      <div className="px-3.5 pb-3 flex flex-col gap-2.5">
        <div className="relative">
          <Icon name="search" size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ghost)]" />
          <input
            ref={inputRef}
            className="field pl-9"
            placeholder="City, state or station…"
            value={filters.search}
            onChange={(e) => onChange({ ...filters, search: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && results[0]) onSelect(results[0].id);
              if (e.key === "Escape") onClose();
            }}
          />
          {filters.search && (
            <button
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--ghost)] hover:text-[var(--text)]"
              onClick={() => onChange({ ...filters, search: "" })}
              aria-label="Clear search"
            >
              <Icon name="close" size={12} />
            </button>
          )}
        </div>

        <select className="field" value={filters.state} onChange={(e) => onChange({ ...filters, state: e.target.value })}>
          <option value="all">All states &amp; union territories</option>
          {(meta?.states ?? []).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <div>
          <div className="label mb-1.5">Pollution category</div>
          <div className="flex flex-wrap gap-1.5">
            {AQI_CATEGORIES.map((c) => {
              const on = filters.categories.includes(c.key);
              return (
                <button key={c.key} className="chip" data-on={on} onClick={() => toggleCategory(c.key)}>
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: c.color }} />
                  {c.label}
                  <span className="mono text-[8.5px] text-[var(--ghost)]">{counts[c.key] ?? 0}</span>
                </button>
              );
            })}
          </div>
        </div>

        <label className="flex items-center justify-between gap-3 py-1 cursor-pointer select-none">
          <span className="text-[11px] text-[var(--muted)]">Only complete datasets (≥ 95%)</span>
          <button
            type="button"
            className="switch"
            data-on={filters.onlyComplete}
            aria-pressed={filters.onlyComplete}
            onClick={() => onChange({ ...filters, onlyComplete: !filters.onlyComplete })}
          />
        </label>

        <div className="flex items-center justify-between pt-1.5 border-t border-[var(--line)]">
          <span className="mono text-[9px] tracking-[0.12em] uppercase text-[var(--faint)]">
            {filtered.length} of {stations.length} locations
          </span>
          <button className="btn btn-ghost h-6 px-2 text-[10px]" onClick={reset}>
            Reset
          </button>
        </div>
      </div>

      <div className="mx-2 mb-2 rounded-xl border border-[var(--line)] overflow-hidden">
        <div className="px-3 py-1.5 bg-white/[0.02] border-b border-[var(--line)] flex items-center justify-between">
          <span className="label">Ranked by AQI</span>
          <span className="mono text-[8.5px] text-[var(--ghost)]">{fmtDate(stations[0]?.latest?.observedAt, "datetime")}</span>
        </div>
        <div className="max-h-[190px] overflow-y-auto scroll-thin p-1">
          {results.length === 0 && (
            <div className="px-3 py-6 text-center mono text-[10px] text-[var(--ghost)]">NO LOCATION MATCHES</div>
          )}
          {results.map((s) => (
            <button key={s.id} className="result-row" onClick={() => onSelect(s.id)}>
              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: categoryColor(s.latest?.aqi) }} />
              <span className="min-w-0 flex-1">
                <span className="block text-[11.5px] leading-tight truncate">{s.city}</span>
                <span className="block mono text-[8.5px] uppercase tracking-[0.1em] text-[var(--ghost)] truncate">{s.state}</span>
              </span>
              <span className="numeral text-[13px] font-semibold" style={{ color: categoryColor(s.latest?.aqi) }}>
                {fmtAqi(s.latest?.aqi)}
              </span>
              <Icon name="arrow-up-right" size={11} className="text-[var(--ghost)]" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
