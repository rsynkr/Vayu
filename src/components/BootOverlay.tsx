import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { api } from "@/lib/api";
import { BrandMark, Icon } from "./Icons";

interface Props {
  mode: "loading" | "empty" | "error";
  error?: string | null;
  onRetry: () => void;
  onIngest: () => Promise<void>;
}

export default function BootOverlay({ mode, error, onRetry, onIngest }: Props) {
  const [status, setStatus] = useState<{ running: boolean; lines: string[]; error: string | null; observations: number } | null>(null);
  const [starting, setStarting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    gsap.fromTo(rootRef.current, { opacity: 0 }, { opacity: 1, duration: 0.5 });
    let active = true;
    const poll = async () => {
      try {
        const s = await api.etlStatus();
        if (active) setStatus(s);
      } catch (err) {
        if (active) setLocalError((err as Error).message);
      }
    };
    poll();
    const id = window.setInterval(poll, 2000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [status?.lines.length]);

  const runIngest = async () => {
    setStarting(true);
    setLocalError(null);
    try {
      await onIngest();
    } catch (err) {
      setLocalError((err as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const lines = status?.lines ?? [];
  const running = starting || status?.running || false;

  return (
    <div className="boot" ref={rootRef}>
      <div className="boot-card panel corner-ticks">
        <div className="flex items-center gap-3.5">
          <BrandMark className="w-11 h-11" />
          <div>
            <div className="text-[17px] font-semibold tracking-[0.24em]">VAYU</div>
            <div className="mono text-[8.5px] uppercase tracking-[0.18em] text-[var(--faint)] mt-1">
              India air quality intelligence
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span className="pulse-dot" style={{ background: mode === "error" ? "var(--danger)" : "var(--accent)" }} />
            <span className="mono text-[9px] uppercase tracking-[0.14em] text-[var(--faint)]">
              {mode === "error" ? "Offline" : running ? "Ingesting" : mode === "empty" ? "Awaiting data" : "Connecting"}
            </span>
          </div>
        </div>

        <div className="mt-5 h-px bg-[var(--line)]" />

        {mode === "error" ? (
          <div className="mt-4">
            <div className="flex items-center gap-2 text-[var(--danger)]">
              <Icon name="alert" size={13} />
              <span className="text-[12px]">The API is not reachable</span>
            </div>
            <p className="mono text-[10px] text-[var(--ghost)] mt-2 leading-relaxed">{error ?? localError}</p>
            <button className="btn mt-3" onClick={onRetry}>
              <Icon name="refresh" size={12} /> Retry connection
            </button>
          </div>
        ) : (
          <>
            <p className="text-[11.5px] leading-relaxed text-[var(--muted)] mt-4">
              {mode === "empty"
                ? "No observations are loaded yet. The ingest pipeline will pull real hourly CAMS concentrations for 76 Indian city grid points, validate them, and calculate the CPCB index."
                : "Loading the observation store and preparing the geospatial layers."}
            </p>

            <div className="mt-4 rounded-xl border border-[var(--line)] bg-black/35 p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="label">Pipeline log</span>
                <span className="mono text-[9px] text-[var(--ghost)]">
                  {status ? `${status.observations.toLocaleString("en-IN")} obs` : "—"}
                </span>
              </div>
              <div ref={logRef} className="boot-log scroll-thin overflow-y-auto">
                {lines.length === 0 && <span className="text-[var(--ghost)]">waiting for the ingest worker…</span>}
                {lines.slice(-9).map((l, i) => (
                  <div key={i} className="whitespace-pre-wrap break-words">
                    <span className="text-[var(--ghost)]">{i === lines.slice(-9).length - 1 && running ? "▸ " : "  "}</span>
                    {l}
                  </div>
                ))}
              </div>
            </div>

            {(localError || status?.error) && (
              <p className="mono text-[9.5px] text-[var(--danger)] mt-2 leading-relaxed">{localError || status?.error}</p>
            )}

            <div className="flex items-center gap-2 mt-4">
              <button className="btn" data-variant="accent" onClick={runIngest} disabled={running}>
                <Icon name={running ? "refresh" : "play"} size={12} className={running ? "animate-spin" : ""} />
                {running ? "Ingest running…" : "Run ingest now"}
              </button>
              <button className="btn" onClick={onRetry} disabled={running}>
                <Icon name="refresh" size={12} /> Refresh state
              </button>
            </div>

            <p className="mono text-[8.5px] leading-relaxed text-[var(--ghost)] mt-3">
              Live source: Copernicus CAMS via Open-Meteo. AQI is calculated locally with the CPCB sub-index method — it is not an
              officially reported CPCB value.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
