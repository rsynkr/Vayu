import { useEffect, useRef } from "react";
import gsap from "gsap";
import type { DatasetMeta, SchedulerStatus, StationSummary } from "@shared/types";
import type { DateRange } from "@/lib/range";
import type { SheetKey } from "./Rail";
import { Icon, type IconName } from "./Icons";
import TrendsView from "./views/TrendsView";
import CompareView from "./views/CompareView";
import RankingsView from "./views/RankingsView";
import QualityView from "./views/QualityView";
import LineageView from "./views/LineageView";
import MethodologyView from "./views/MethodologyView";

const TABS: { key: SheetKey; label: string; icon: IconName; title: string; sub: string }[] = [
  { key: "trends", label: "Trends", icon: "trend", title: "Temporal analysis", sub: "National and per-city AQI series" },
  { key: "compare", label: "Compare", icon: "compare", title: "City comparison", sub: "Aligned daily series and pollutant profiles" },
  { key: "rankings", label: "Rankings", icon: "ranking", title: "Extremes", sub: "Highest and lowest pollution in the window" },
  { key: "quality", label: "Data quality", icon: "quality", title: "Data quality", sub: "Validation, completeness, freshness and runs" },
  { key: "lineage", label: "Lineage", icon: "lineage", title: "Raw → processed lineage", sub: "Every transform, correction and rejection" },
  { key: "method", label: "Methodology", icon: "book", title: "Methodology & sources", sub: "How every number in this app is produced" },
];

interface Props {
  sheet: SheetKey;
  onClose: () => void;
  onTab: (s: SheetKey) => void;
  range: DateRange;
  onRange: (r: DateRange) => void;
  stations: StationSummary[];
  allStations: StationSummary[];
  meta: DatasetMeta | null;
  onSelect: (id: string) => void;
  compareIds: string[];
  onChangeCompare: (ids: string[]) => void;
  lineageStation: string | null;
  onChangeLineageStation: (id: string | null) => void;
  scheduler: SchedulerStatus | null;
  onToggleScheduler: () => void;
}

export default function AnalyticsSheet({
  sheet,
  onClose,
  onTab,
  range,
  onRange,
  stations,
  allStations,
  meta,
  onSelect,
  compareIds,
  onChangeCompare,
  lineageStation,
  onChangeLineageStation,
  scheduler,
  onToggleScheduler,
}: Props) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const isMobile = window.innerWidth < 980;
    const tl = gsap.timeline();
    tl.fromTo(backdropRef.current, { opacity: 0 }, { opacity: 1, duration: 0.25 })
      .fromTo(
        sheetRef.current,
        { yPercent: isMobile ? 100 : 8, y: isMobile ? 0 : 46, opacity: isMobile ? 1 : 0 },
        { yPercent: 0, y: 0, opacity: 1, duration: 0.48, ease: "power3.out" },
        0,
      );
    return () => {
      tl.kill();
    };
  }, []);

  const requestClose = () => {
    const isMobile = window.innerWidth < 980;
    const tl = gsap.timeline({ onComplete: onClose });
    tl.to(sheetRef.current, { yPercent: isMobile ? 100 : 4, y: isMobile ? 0 : 30, opacity: isMobile ? 1 : 0, duration: 0.26, ease: "power2.in" }).to(
      backdropRef.current,
      { opacity: 0, duration: 0.2 },
      0.05,
    );
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const active = TABS.find((t) => t.key === sheet)!;

  return (
    <>
      <div ref={backdropRef} className="sheet-backdrop" onClick={requestClose} />
      <section ref={sheetRef} className="sheet panel corner-ticks" role="dialog" aria-label={active.title}>
        <header className="sheet-head">
          <span className="sheet-grip hidden md:block" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Icon name={active.icon} size={13} className="text-[var(--accent)]" />
              <h2 className="text-[13px] font-medium tracking-wide truncate">{active.title}</h2>
            </div>
            <div className="mono text-[8.5px] uppercase tracking-[0.14em] text-[var(--ghost)] mt-0.5 truncate">{active.sub}</div>
          </div>
          <div className="sheet-tabs ml-2 hidden md:flex">
            {TABS.map((t) => (
              <button key={t.key} className="dock-btn" data-active={sheet === t.key} onClick={() => onTab(t.key)}>
                <Icon name={t.icon} size={12} />
                <span>{t.label}</span>
              </button>
            ))}
          </div>
          <button className="btn-icon ml-auto shrink-0" onClick={requestClose} aria-label="Close panel">
            <Icon name="close" size={16} />
          </button>
        </header>

        <div className="md:hidden flex items-center gap-1 px-3 py-2 border-b border-[var(--line)] overflow-x-auto scroll-thin">
          {TABS.map((t) => (
            <button key={t.key} className="chip shrink-0" data-on={sheet === t.key} onClick={() => onTab(t.key)}>
              <Icon name={t.icon} size={10} /> {t.label}
            </button>
          ))}
        </div>

        <div className="sheet-body scroll-thin">
          {sheet === "trends" && <TrendsView range={range} onRange={onRange} stations={stations} meta={meta} onSelect={onSelect} />}
          {sheet === "compare" && (
            <CompareView
              compareIds={compareIds}
              onChange={onChangeCompare}
              stations={allStations}
              range={range}
              onRange={onRange}
              meta={meta}
              onSelect={onSelect}
            />
          )}
          {sheet === "rankings" && <RankingsView range={range} onRange={onRange} meta={meta} onSelect={onSelect} />}
          {sheet === "quality" && (
            <QualityView range={range} onRange={onRange} meta={meta} scheduler={scheduler} onToggleScheduler={onToggleScheduler} />
          )}
          {sheet === "lineage" && (
            <LineageView stations={allStations} stationFilter={lineageStation} onChangeStation={onChangeLineageStation} />
          )}
          {sheet === "method" && <MethodologyView meta={meta} />}
        </div>
      </section>
    </>
  );
}
