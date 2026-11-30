import { Icon, type IconName } from "./Icons";

export type SheetKey = "trends" | "compare" | "rankings" | "quality" | "lineage" | "method";

interface Props {
  panel: "filters" | "layers" | null;
  sheet: SheetKey | null;
  onPanel: (p: "filters" | "layers" | null) => void;
  onSheet: (s: SheetKey | null) => void;
  hasSelection: boolean;
}

const tools: { icon: IconName; label: string; key: SheetKey }[] = [
  { icon: "trend", label: "AQI trends", key: "trends" },
  { icon: "compare", label: "City comparison", key: "compare" },
  { icon: "ranking", label: "Rankings", key: "rankings" },
  { icon: "quality", label: "Data quality", key: "quality" },
  { icon: "lineage", label: "Raw → processed lineage", key: "lineage" },
  { icon: "book", label: "Methodology", key: "method" },
];

export default function Rail({ panel, sheet, onPanel, onSheet, hasSelection }: Props) {
  return (
    <nav className="rail panel" aria-label="Dashboard tools">
      <button
        className="rail-btn"
        data-active={panel === "filters"}
        onClick={() => onPanel(panel === "filters" ? null : "filters")}
        aria-label="Search and filters"
      >
        <Icon name="search" size={17} />
        <span className="rail-tip">Search &amp; filters</span>
      </button>
      <button
        className="rail-btn"
        data-active={panel === "layers"}
        onClick={() => onPanel(panel === "layers" ? null : "layers")}
        aria-label="Map layers"
      >
        <Icon name="layers" size={17} />
        <span className="rail-tip">Map layers</span>
      </button>
      <div className="rail-divider" />
      {tools.map((t) => (
        <button
          key={t.key}
          className="rail-btn"
          data-active={sheet === t.key}
          onClick={() => onSheet(sheet === t.key ? null : t.key)}
          aria-label={t.label}
        >
          <Icon name={t.icon} size={17} />
          <span className="rail-tip">{t.label}</span>
        </button>
      ))}
      {hasSelection && (
        <>
          <div className="rail-divider" />
          <button className="rail-btn" data-active onClick={() => onSheet("lineage")} aria-label="Selected record lineage">
            <Icon name="target" size={17} />
            <span className="rail-tip">Selected location</span>
          </button>
        </>
      )}
    </nav>
  );
}
