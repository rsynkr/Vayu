import { BASEMAP_LABELS, type BasemapMode } from "@/lib/mapLayers";
import { Icon, type IconName } from "./Icons";

interface Props {
  basemap: BasemapMode;
  onBasemap: (m: BasemapMode) => void;
  showHeat: boolean;
  onHeat: () => void;
  showGrid: boolean;
  onGrid: () => void;
  focused: boolean;
  onReturn: () => void;
  onClose: () => void;
}

const icons: Record<BasemapMode, IconName> = {
  orbit: "globe",
  satellite: "satellite",
  terrain: "layers-2",
};

export default function LayersPanel({
  basemap,
  onBasemap,
  showHeat,
  onHeat,
  showGrid,
  onGrid,
  focused,
  onReturn,
  onClose,
}: Props) {
  return (
    <div className="filter-card panel corner-ticks" style={{ width: 300 }}>
      <div className="flex items-center gap-2 px-3.5 pt-3.5 pb-2.5">
        <Icon name="layers" size={13} className="text-[var(--accent)]" />
        <span className="text-[12px] font-medium tracking-wide">Map composition</span>
        <button className="btn-icon ml-auto -mr-2" onClick={onClose} aria-label="Close">
          <Icon name="close" size={14} />
        </button>
      </div>

      <div className="px-3.5 pb-3.5 flex flex-col gap-2">
        {(Object.keys(BASEMAP_LABELS) as BasemapMode[]).map((mode) => {
          const active = basemap === mode;
          return (
            <button
              key={mode}
              onClick={() => onBasemap(mode)}
              className="flex items-center gap-3 p-2.5 rounded-xl border text-left transition-all"
              style={{
                borderColor: active ? "var(--accent-line)" : "var(--line)",
                background: active ? "var(--accent-soft)" : "rgba(255,255,255,0.022)",
              }}
            >
              <span
                className="w-8 h-8 rounded-lg grid place-items-center shrink-0"
                style={{ background: active ? "rgba(110,231,199,0.14)" : "rgba(255,255,255,0.04)", color: active ? "var(--accent)" : "var(--faint)" }}
              >
                <Icon name={icons[mode]} size={15} />
              </span>
              <span className="min-w-0">
                <span className="block text-[11.5px] font-medium" style={{ color: active ? "var(--accent)" : "var(--text)" }}>
                  {BASEMAP_LABELS[mode].label}
                </span>
                <span className="block mono text-[8.5px] text-[var(--ghost)] truncate">{BASEMAP_LABELS[mode].hint}</span>
              </span>
              {active && <Icon name="check" size={13} className="ml-auto text-[var(--accent)]" />}
            </button>
          );
        })}

        <div className="h-px bg-[var(--line)] my-1" />

        <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
          <span className="text-[11px] text-[var(--muted)] flex items-center gap-2">
            <Icon name="flame" size={12} className="text-[var(--faint)]" /> Pollution bloom
          </span>
          <button type="button" className="switch" data-on={showHeat} onClick={onHeat} aria-pressed={showHeat} />
        </label>
        <label className="flex items-center justify-between gap-3 py-0.5 cursor-pointer">
          <span className="text-[11px] text-[var(--muted)] flex items-center gap-2">
            <Icon name="grid" size={12} className="text-[var(--faint)]" /> Coordinate graticule
          </span>
          <button type="button" className="switch" data-on={showGrid} onClick={onGrid} aria-pressed={showGrid} />
        </label>

        <div className="mt-1 p-2.5 rounded-lg border border-[var(--line)] bg-white/[0.02]">
          <p className="mono text-[9px] leading-relaxed text-[var(--ghost)]">
            Terrain relief and satellite imagery stream from Esri World Imagery and the AWS Terrain Tiles DEM. Attribution
            is shown in the map corner.
          </p>
        </div>

        <button className="btn mt-1" onClick={onReturn} disabled={!focused}>
          <Icon name="back" size={13} /> Return to national view
        </button>
      </div>
    </div>
  );
}
