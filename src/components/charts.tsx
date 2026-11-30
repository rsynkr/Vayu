import { useState } from "react";
import { Icon } from "./Icons";
import { RANGE_PRESETS, daysBetween, type DateRange } from "@/lib/range";
import { dayLabel, fmt, istDateInput, isoFromDateInput, timeOfDayLabel } from "@/lib/format";

export function ChartTooltip({
  active,
  payload,
  label,
  unit,
  labelFormatter,
}: {
  active?: boolean;
  payload?: { value?: number | string | null; name?: string; color?: string; dataKey?: string | number }[];
  label?: string | number;
  unit?: string;
  labelFormatter?: (l: string) => string;
}) {
  if (!active || !payload?.length) return null;
  const shown = payload.filter((p) => p.value !== null && p.value !== undefined);
  if (!shown.length) return null;
  return (
    <div
      className="rounded-lg border px-2.5 py-2"
      style={{ background: "rgba(6,10,14,0.97)", borderColor: "var(--line-strong)", boxShadow: "0 16px 40px -18px #000" }}
    >
      <div className="mono text-[8.5px] uppercase tracking-[0.14em] text-[var(--ghost)] mb-1.5">
        {labelFormatter ? labelFormatter(String(label)) : String(label)}
      </div>
      <div className="flex flex-col gap-1">
        {shown.map((p, i) => (
          <div key={i} className="flex items-center gap-2 text-[11px]">
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: p.color }} />
            <span className="text-[var(--muted)]">{p.name ?? p.dataKey}</span>
            <span className="mono ml-auto font-medium text-[var(--text)]">
              {typeof p.value === "number" ? fmt(p.value, p.value < 10 ? 2 : 1) : String(p.value)}
              {unit ? <span className="text-[var(--ghost)] ml-1">{unit}</span> : null}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function RangePicker({
  range,
  dataEnd,
  dataStart,
  onChange,
  compact = false,
}: {
  range: DateRange;
  dataEnd: string | null;
  dataStart: string | null;
  onChange: (r: DateRange) => void;
  compact?: boolean;
}) {
  const [customOpen, setCustomOpen] = useState(range.preset === "custom");
  const end = dataEnd ?? new Date().toISOString();
  const [customFrom, setCustomFrom] = useState(istDateInput(range.from));
  const [customTo, setCustomTo] = useState(istDateInput(range.to));

  const applyCustom = () => {
    onChange({
      from: isoFromDateInput(customFrom),
      to: isoFromDateInput(customTo, true),
      preset: "custom",
    });
  };

  const minDays = dataStart ? istDateInput(dataStart) : undefined;
  const maxDays = dataEnd ? istDateInput(dataEnd) : undefined;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div className="flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--line)] bg-white/[0.025]">
        {RANGE_PRESETS.map((p) => {
          const disabled = dataStart ? new Date(end).getTime() - p.days * 86400_000 < new Date(dataStart).getTime() - 86400_000 : false;
          return (
            <button
              key={p.key}
              disabled={disabled}
              onClick={() => {
                setCustomOpen(false);
                const to = new Date(end);
                const from = new Date(to.getTime() - p.days * 86400_000);
                onChange({ from: from.toISOString(), to: to.toISOString(), preset: p.key });
              }}
              className="h-6 px-2 rounded-md text-[10px] mono tracking-wider transition-colors disabled:opacity-35"
              style={{
                background: range.preset === p.key ? "rgba(110,231,199,0.14)" : "transparent",
                color: range.preset === p.key ? "var(--accent)" : "var(--faint)",
              }}
              title={`Last ${p.days} day${p.days > 1 ? "s" : ""} of available data`}
            >
              {p.label}
            </button>
          );
        })}
        <button
          onClick={() => setCustomOpen((v) => !v)}
          className="h-6 px-2 rounded-md text-[10px] mono tracking-wider transition-colors"
          style={{
            background: range.preset === "custom" ? "rgba(110,231,199,0.14)" : "transparent",
            color: range.preset === "custom" ? "var(--accent)" : "var(--faint)",
          }}
        >
          <Icon name="grid" size={10} />
        </button>
      </div>
      {!compact && (
        <span className="mono text-[9px] tracking-[0.08em] text-[var(--ghost)]">
          {dayLabel(range.from)} → {dayLabel(range.to)} · {daysBetween(range.from, range.to)}d
        </span>
      )}
      {customOpen && (
        <div className="flex items-center gap-1.5 w-full mt-1.5">
          <input
            type="date"
            className="field h-7 text-[10px] px-2 flex-1"
            value={customFrom}
            min={minDays}
            max={maxDays}
            onChange={(e) => setCustomFrom(e.target.value)}
          />
          <span className="text-[var(--ghost)] text-[10px]">→</span>
          <input
            type="date"
            className="field h-7 text-[10px] px-2 flex-1"
            value={customTo}
            min={minDays}
            max={maxDays}
            onChange={(e) => setCustomTo(e.target.value)}
          />
          <button className="btn h-7 px-2 text-[10px]" onClick={applyCustom}>
            Apply
          </button>
        </div>
      )}
    </div>
  );
}

export function SectionTitle({
  title,
  hint,
  right,
}: {
  title: string;
  hint?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-3 mb-2.5">
      <div>
        <div className="label">{title}</div>
        {hint && <div className="text-[10.5px] text-[var(--ghost)] mt-0.5">{hint}</div>}
      </div>
      {right}
    </div>
  );
}

export function EmptyState({ title, hint, icon = "info" }: { title: string; hint?: string; icon?: "info" | "database" }) {
  return (
    <div className="empty-state">
      <Icon name={icon} size={18} />
      <div className="text-[12px] text-[var(--muted)]">{title}</div>
      {hint && <div className="mono text-[9.5px] max-w-[280px] leading-relaxed">{hint}</div>}
    </div>
  );
}

export { timeOfDayLabel, dayLabel };
