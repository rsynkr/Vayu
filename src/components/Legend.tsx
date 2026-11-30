import { AQI_CATEGORIES, type AqiCategoryKey } from "@shared/aqi";
import { Icon } from "./Icons";

interface Props {
  counts: Record<string, number>;
  active: string[];
  onToggle: (key: AqiCategoryKey) => void;
  showHeat: boolean;
  onToggleHeat: () => void;
}

export default function Legend({ counts, active, onToggle, showHeat, onToggleHeat }: Props) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <aside className="legend panel corner-ticks" aria-label="AQI legend">
      <div className="flex items-center justify-between mb-2">
        <span className="label">CPCB index scale</span>
        <span className="mono text-[9px] text-[var(--ghost)]">{total} PTS</span>
      </div>
      <div className="flex flex-col gap-px">
        {AQI_CATEGORIES.map((c) => {
          const off = active.length > 0 && !active.includes(c.key);
          return (
            <button
              key={c.key}
              className="legend-row"
              data-off={off}
              onClick={() => onToggle(c.key)}
              title={`${c.advisory} Click to ${off ? "include" : "exclude"}.`}
            >
              <span className="legend-dot" style={{ background: c.color, boxShadow: off ? "none" : `0 0 8px ${c.color}66` }} />
              <span className="text-[10.5px] text-[var(--muted)]">{c.label}</span>
              <span className="mono text-[9px] text-[var(--ghost)] ml-auto mr-1">
                {c.min}–{c.max}
              </span>
              <span className="legend-count" style={{ color: off ? "var(--ghost)" : c.color }}>
                {counts[c.key] ?? 0}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-[var(--line)]">
        <span className="mono text-[8.5px] tracking-[0.14em] uppercase text-[var(--ghost)]">Calculated AQI</span>
        <button
          onClick={onToggleHeat}
          className="flex items-center gap-1.5 mono text-[9px] tracking-[0.1em] uppercase transition-colors"
          style={{ color: showHeat ? "var(--accent)" : "var(--ghost)" }}
          title="Toggle the pollution density bloom"
        >
          <Icon name="flame" size={10} />
          Bloom {showHeat ? "on" : "off"}
        </button>
      </div>
    </aside>
  );
}
