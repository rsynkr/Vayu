import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import gsap from "gsap";
import type { StationSummary } from "@shared/types";
import {
  BASEMAP_LABELS,
  FOCUS_VIEW,
  INDIA_BOUNDS,
  INDIA_VIEW,
  LAYER_IDS,
  MAP_STYLE_URL,
  circlePolygon,
  installMapLayers,
  recolourBasemap,
  setBasemapMode,
  stationsToGeoJSON,
  type BasemapMode,
} from "@/lib/mapLayers";
import { categoryColor, categoryLabel, fmt, fmtAqi } from "@/lib/format";
import { Icon } from "./Icons";

interface Props {
  stations: StationSummary[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  basemap: BasemapMode;
  showHeat: boolean;
  showGrid: boolean;
  onReady?: () => void;
}

interface CameraState {
  lon: number;
  lat: number;
  zoom: number;
  pitch: number;
  bearing: number;
}

interface TooltipState {
  x: number;
  y: number;
  city: string;
  state: string;
  aqi: number;
  category: string;
  dominant: string | null;
}

export default function MapStage({ stations, selectedId, onSelect, basemap, showHeat, showGrid, onReady }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const selectedMarkerRef = useRef<maplibregl.Marker | null>(null);
  const cameraRef = useRef<CameraState>({ lon: INDIA_VIEW.center[0], lat: INDIA_VIEW.center[1], zoom: 3.1, pitch: 0, bearing: 0 });
  const homeRef = useRef<CameraState>({ lon: INDIA_VIEW.center[0], lat: INDIA_VIEW.center[1], zoom: INDIA_VIEW.zoom, pitch: 0, bearing: 0 });
  const cameraTweenRef = useRef<gsap.core.Tween | null>(null);
  const readyRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const [readout, setReadout] = useState({ zoom: INDIA_VIEW.zoom, pitch: 0, lat: INDIA_VIEW.center[1], lon: INDIA_VIEW.center[0] });
  const animateProxy = useRef({ value: 0 }).current;
  const firstCamera = useRef(true);

  const selected = stations.find((s) => s.id === selectedId) ?? null;
  const focused = Boolean(selected);

  /* ---------------------------------------------------------------------- */
  /* Map bootstrap                                                          */
  /* ---------------------------------------------------------------------- */
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE_URL,
      center: INDIA_VIEW.center,
      zoom: 3.1,
      pitch: 0,
      bearing: 0,
      minZoom: 2.4,
      maxZoom: 15.5,
      maxPitch: 72,
      attributionControl: { compact: true },
      fadeDuration: 200,
      dragRotate: true,
      pitchWithRotate: true,
    });
    mapRef.current = map;

    map.on("error", (e) => {
      const message = (e.error as Error | undefined)?.message ?? "Basemap could not be loaded";
      if (/style|fetch|network|Failed/i.test(message)) setMapError(message);
      console.warn("[map]", message);
    });

    map.on("load", () => {
      recolourBasemap(map);
      installMapLayers(map);
      map.setTerrain({ source: "dem", exaggeration: 1.35 });
      try {
        map.setSky({
          "sky-color": "#0b1a24",
          "horizon-color": "#173040",
          "fog-color": "#04070a",
          "sky-horizon-blend": 0.55,
          "horizon-fog-blend": 0.6,
          "fog-ground-blend": 0.35,
          "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 4, 0.9, 8, 0.45, 12, 0],
        } as never);
      } catch {
        /* older MapLibre builds */
      }

      readyRef.current = true;
      setReady(true);
      onReady?.();

      // Fit the country to the actual viewport, leaving room for the HUD.
      const compact = window.innerWidth < 980;
      map.fitBounds(INDIA_BOUNDS, {
        padding: compact ? { top: 58, bottom: 116, left: 12, right: 12 } : { top: 72, bottom: 96, left: 82, right: 28 },
        animate: false,
        maxZoom: 5.2,
      });
      const fitted = map.getCenter();
      homeRef.current = { lon: fitted.lng, lat: fitted.lat, zoom: map.getZoom(), pitch: 0, bearing: 0 };

      const target = { ...homeRef.current };
      cameraRef.current.zoom = Math.max(2.6, target.zoom - 0.9);
      cameraRef.current.lon = target.lon;
      cameraRef.current.lat = target.lat;
      gsap.to(cameraRef.current, {
        ...target,
        duration: 2.1,
        ease: "power3.out",
        onUpdate: () => {
          const c = cameraRef.current;
          map.jumpTo({ center: [c.lon, c.lat], zoom: c.zoom, pitch: c.pitch, bearing: c.bearing });
        },
      });
    });

    const syncReadout = () => {
      const c = map.getCenter();
      setReadout({ zoom: map.getZoom(), pitch: map.getPitch(), lat: c.lat, lon: c.lng });
    };
    map.on("move", syncReadout);
    map.on("resize", syncReadout);

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      selectedMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
      readyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------------------------------------------------------------------- */
  /* Data layers                                                            */
  /* ---------------------------------------------------------------------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const geojson = stationsToGeoJSON(stations);
    (map.getSource("aqi-points") as maplibregl.GeoJSONSource | undefined)?.setData(geojson);
    (map.getSource("aqi-bloom") as maplibregl.GeoJSONSource | undefined)?.setData(geojson);

    gsap.fromTo(
      animateProxy,
      { value: 0 },
      {
        value: 1,
        duration: 0.6,
        ease: "power2.out",
        onUpdate: () => {
          try {
            map.setPaintProperty(LAYER_IDS.dot, "circle-opacity", animateProxy.value);
            map.setPaintProperty(LAYER_IDS.halo, "circle-opacity", 0.14 * animateProxy.value);
          } catch {
            /* layer not ready */
          }
        },
      },
    );
  }, [stations, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (map.getLayer(LAYER_IDS.heat)) {
      map.setLayoutProperty(LAYER_IDS.heat, "visibility", showHeat ? "visible" : "none");
    }
  }, [showHeat, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (map.getLayer("graticule-line")) {
      map.setLayoutProperty("graticule-line", "visibility", showGrid ? "visible" : "none");
    }
  }, [showGrid, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    setBasemapMode(map, basemap);
  }, [basemap, ready]);

  /* ---------------------------------------------------------------------- */
  /* Hover + click                                                          */
  /* ---------------------------------------------------------------------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const interactiveLayers = [LAYER_IDS.dot, LAYER_IDS.label];

    const onMove = (e: maplibregl.MapMouseEvent) => {
      const features = map.queryRenderedFeatures(e.point, { layers: interactiveLayers });
      if (features.length > 0) {
        const f = features[0];
        const p = f.properties as Record<string, unknown>;
        map.getCanvas().style.cursor = "pointer";
        setTooltip({
          x: e.originalEvent.clientX,
          y: e.originalEvent.clientY,
          city: String(p.city),
          state: String(p.state),
          aqi: Number(p.aqi),
          category: String(p.category),
          dominant: p.dominant ? String(p.dominant) : null,
        });
      } else {
        map.getCanvas().style.cursor = "";
        setTooltip(null);
      }
    };

    const onClick = (e: maplibregl.MapMouseEvent) => {
      const features = map.queryRenderedFeatures(e.point, { layers: interactiveLayers });
      if (features.length > 0) {
        onSelect(String(features[0].properties?.id ?? ""));
      }
    };

    map.on("mousemove", onMove);
    map.on("mouseout", () => setTooltip(null));
    map.on("click", onClick);
    return () => {
      map.off("mousemove", onMove);
      map.off("click", onClick);
    };
  }, [ready, onSelect]);

  /* ---------------------------------------------------------------------- */
  /* Camera choreography (GSAP drives the MapLibre camera directly)          */
  /* ---------------------------------------------------------------------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (firstCamera.current && !selected) {
      firstCamera.current = false;
      return;
    }
    firstCamera.current = false;

    cameraTweenRef.current?.kill();

    const from = {
      lon: map.getCenter().lng,
      lat: map.getCenter().lat,
      zoom: map.getZoom(),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
    };

    let target: CameraState;
    let duration = 1.5;
    let ease = "power3.inOut";
    let arc = 0;
    const reducedMotion = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (selected) {
      target = {
        lon: selected.lon,
        lat: selected.lat - 0.028,
        zoom: FOCUS_VIEW.zoom,
        pitch: FOCUS_VIEW.pitch,
        bearing: FOCUS_VIEW.bearing,
      };
      duration = 1.65;
      ease = "power3.inOut";
      arc = from.zoom < 6 ? 0.55 : 0.12;
      map.setTerrain({ source: "dem", exaggeration: 1.55 });
    } else {
      target = {
        lon: homeRef.current.lon,
        lat: homeRef.current.lat,
        zoom: homeRef.current.zoom,
        pitch: 0,
        bearing: 0,
      };
      duration = 1.45;
      ease = "power3.inOut";
      map.setTerrain({ source: "dem", exaggeration: 1.2 });
    }

    const proxy = { t: 0 };
    const start = { ...from };
    const easeFn = gsap.parseEase(ease);
    if (reducedMotion) {
      arc = 0;
      duration = 0.01;
    }
    cameraTweenRef.current = gsap.to(proxy, {
      t: 1,
      duration,
      ease,
      onUpdate: () => {
        const p = easeFn(proxy.t);
        const lift = arc * Math.sin(Math.PI * p);
        const lon = start.lon + (target.lon - start.lon) * p;
        const lat = start.lat + (target.lat - start.lat) * p;
        const zoom = start.zoom + (target.zoom - start.zoom) * p - lift;
        const pitch = start.pitch + (target.pitch - start.pitch) * (selected ? Math.min(1, p * 1.25) : p);
        const bearing = start.bearing + (target.bearing - start.bearing) * p;
        map.jumpTo({ center: [lon, lat], zoom, pitch, bearing });
      },
    });
  }, [selected, ready]);

  /* ---------------------------------------------------------------------- */
  /* Selected marker + ground ring                                          */
  /* ---------------------------------------------------------------------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;

    selectedMarkerRef.current?.remove();
    selectedMarkerRef.current = null;

    const source = map.getSource("focus-area") as maplibregl.GeoJSONSource | undefined;
    if (!selected) {
      source?.setData({ type: "FeatureCollection", features: [] });
      return;
    }

    source?.setData(circlePolygon(selected.lon, selected.lat, 2.6));
    if (map.getLayer("focus-area-fill")) {
      const proxy = { value: 0 };
      gsap.to(proxy, {
        value: 1,
        duration: 0.8,
        delay: 0.5,
        ease: "power2.out",
        onUpdate: () => {
          try {
            map.setPaintProperty("focus-area-fill", "fill-opacity", proxy.value);
            map.setPaintProperty("focus-area-line", "line-opacity", proxy.value);
          } catch {
            /* layer removed */
          }
        },
      });
    }

    const el = document.createElement("div");
    el.className = "focus-marker";
    el.innerHTML = `
      <div class="ring"></div>
      <div class="ring delay"></div>
      <div class="core"></div>
      <div class="tag">${selected.city} · ${fmtAqi(selected.latest?.aqi)}</div>
    `;
    const marker = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([selected.lon, selected.lat]).addTo(map);
    selectedMarkerRef.current = marker;

    gsap.set(el.querySelector(".core"), { scale: 0 });
    gsap.to(el.querySelector(".core"), { scale: 1, duration: 0.5, delay: 0.55, ease: "back.out(2.6)" });
    gsap.set(el.querySelector(".tag"), { opacity: 0, y: 6 });
    gsap.to(el.querySelector(".tag"), { opacity: 1, y: 0, duration: 0.5, delay: 0.75 });

    const rings = el.querySelectorAll(".ring");
    rings.forEach((ring, i) => {
      gsap.fromTo(
        ring,
        { scale: 0.2, opacity: 0.9 },
        {
          scale: 1,
          opacity: 0,
          duration: 2.4,
          delay: 0.6 + i * 0.35,
          repeat: -1,
          ease: "power1.out",
        },
      );
    });
  }, [selected, ready]);

  /* Keyboard: escape returns to the national view */
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && focused) onSelect(null);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [focused, onSelect]);

  return (
    <>
      <div className="map-shell" ref={containerRef} />
      <div className="map-vignette" />
      <div className="map-grid-overlay" style={{ opacity: focused ? 0.08 : 0.16 }} />
      <div className="scanlines" />

      {!ready && (
        <div className="absolute inset-0 z-20 grid place-items-center pointer-events-none">
          <div className="flex flex-col items-center gap-3">
            <div className="w-9 h-9 rounded-full border border-[var(--accent-line)] border-t-[var(--accent)] animate-spin" />
            <div className="label">Calibrating basemap</div>
          </div>
        </div>
      )}

      {mapError && (
        <div className="absolute left-1/2 top-[74px] -translate-x-1/2 z-20 panel px-3 py-2 flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--warn)]" />
          <span className="mono text-[10px] tracking-wider text-[var(--muted)]">
            BASEMAP TILES UNAVAILABLE — DATA LAYER STILL ACTIVE
          </span>
        </div>
      )}

      {/* live coordinate / camera readout */}
      <div className="geo-readout">
        <span>LAT {readout.lat.toFixed(3)}°N</span>
        <span>LON {readout.lon.toFixed(3)}°E</span>
        <span>ZOOM {readout.zoom.toFixed(2)}</span>
        <span>PITCH {Math.round(readout.pitch)}°</span>
        <span className="text-[var(--accent)] opacity-80">{BASEMAP_LABELS[basemap].label.toUpperCase()}</span>
      </div>

      <div className="map-controls" style={{ right: selected ? 452 : 14 }}>
        <button className="map-control" onClick={() => mapRef.current?.zoomIn({ duration: 320 })} aria-label="Zoom in" title="Zoom in">
          <Icon name="plus" size={14} />
        </button>
        <button className="map-control" onClick={() => mapRef.current?.zoomOut({ duration: 320 })} aria-label="Zoom out" title="Zoom out">
          <Icon name="minus" size={14} />
        </button>
        <div className="map-control-sep" />
        <button
          className="map-control"
          onClick={() => {
            mapRef.current?.resetNorthPitch({ duration: 500 });
            onSelect(null);
          }}
          aria-label="Reset to India"
          title="Reset to the national view"
        >
          <Icon name="compass" size={15} />
        </button>
      </div>

      {tooltip && (
        <div className="aqi-tooltip" style={{ left: tooltip.x, top: tooltip.y }}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[12.5px] font-medium leading-tight">{tooltip.city}</div>
              <div className="mono text-[8.5px] tracking-[0.14em] uppercase text-[var(--faint)] mt-0.5">{tooltip.state}</div>
            </div>
            <div className="numeral text-[22px] font-semibold leading-none" style={{ color: categoryColor(tooltip.aqi) }}>
              {fmtAqi(tooltip.aqi)}
            </div>
          </div>
          <div className="flex items-center gap-1.5 mt-2">
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: categoryColor(tooltip.aqi) }} />
            <span className="mono text-[9px] uppercase tracking-[0.12em]" style={{ color: categoryColor(tooltip.aqi) }}>
              {categoryLabel(tooltip.aqi)}
            </span>
            {tooltip.dominant && (
              <span className="mono text-[9px] uppercase tracking-[0.1em] text-[var(--faint)] ml-auto">
                {tooltip.dominant.toUpperCase()} DOMINANT
              </span>
            )}
          </div>
          <div className="mono text-[9px] text-[var(--ghost)] mt-1.5">Click to inspect {fmt(tooltip.aqi)} AQI</div>
        </div>
      )}
    </>
  );
}
