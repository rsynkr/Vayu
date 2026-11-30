import { Icon, type IconName } from "./Icons";
import type { SheetKey } from "./Rail";

interface Props {
  sheet: SheetKey | null;
  onSheet: (s: SheetKey | null) => void;
  focused: boolean;
  onReturn: () => void;
  onFilters: () => void;
  onLayers: () => void;
}

const items: { key: SheetKey; label: string; icon: IconName }[] = [
  { key: "trends", label: "Trends", icon: "trend" },
  { key: "compare", label: "Compare", icon: "compare" },
  { key: "rankings", label: "Rankings", icon: "ranking" },
  { key: "quality", label: "Quality", icon: "quality" },
];

export default function Dock({ sheet, onSheet, focused, onReturn, onFilters, onLayers }: Props) {
  return (
    <div className="dock" role="toolbar" aria-label="Analytics">
      {focused && (
        <>
          <button className="dock-btn" onClick={onReturn} title="Return to the national view (Esc)">
            <Icon name="back" size={14} />
            <span>National view</span>
          </button>
          <div className="dock-sep" />
        </>
      )}
      {items.map((i) => (
        <button key={i.key} className="dock-btn" data-active={sheet === i.key} onClick={() => onSheet(sheet === i.key ? null : i.key)}>
          <Icon name={i.icon} size={14} />
          <span>{i.label}</span>
        </button>
      ))}
      <div className="dock-sep" />
      <button className="dock-btn" onClick={onFilters} title="Search & filters">
        <Icon name="filter" size={14} />
        <span>Filter</span>
      </button>
      <button className="dock-btn" onClick={onLayers} title="Map layers">
        <Icon name="layers-2" size={14} />
        <span>Layers</span>
      </button>
      <div className="dock-sep" />
      <button
        className="dock-btn"
        data-active={sheet === "lineage"}
        onClick={() => onSheet(sheet === "lineage" ? null : "lineage")}
        title="Raw → processed lineage"
      >
        <Icon name="lineage" size={14} />
        <span>Lineage</span>
      </button>
      <button className="dock-btn" data-active={sheet === "method"} onClick={() => onSheet(sheet === "method" ? null : "method")}>
        <Icon name="book" size={14} />
        <span>Method</span>
      </button>
    </div>
  );
}
