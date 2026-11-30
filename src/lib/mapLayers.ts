import type { StyleSpecification } from "maplibre-gl";
import { AQI_CATEGORIES } from "@shared/aqi";
import type { StationSummary } from "@shared/types";

export const INDIA_BOUNDS: [[number, number], [number, number]] = [
  [67.9, 6.4],
  [97.6, 36.0],
];

export const INDIA_VIEW = {
  center: [82.55, 22.65] as [number, number],
  zoom: 4.02,
  pitch: 0,
  bearing: 0,
};

export const FOCUS_VIEW = {
  zoom: 9.1,
  pitch: 57,
  bearing: -19,
};

export const MAP_STYLE_URL = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

const SATELLITE_TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const TERRAIN_TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Terrain_Base/MapServer/tile/{z}/{y}/{x}";
const DEM_TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

export type BasemapMode = "orbit" | "satellite" | "terrain";

export const BASEMAP_LABELS: Record<BasemapMode, { label: string; hint: string }> = {
  orbit: { label: "Orbital", hint: "Vector basemap · dark matter" },
  satellite: { label: "Satellite", hint: "ESRI World Imagery + terrain relief" },
  terrain: { label: "Terrain", hint: "Elevation model + hillshade" },
};

/** Category match expression shared by the circle, halo and focus layers. */
export const CATEGORY_COLOR_EXPR: unknown = [
  "match",
  ["get", "category"],
  ...AQI_CATEGORIES.flatMap((c) => [c.key, c.color]),
  "#566371",
];

export interface StationFeatureProps {
  id: string;
  city: string;
  state: string;
  aqi: number;
  category: string;
  dominant: string | null;
  pm25: number | null;
}

export function stationsToGeoJSON(stations: StationSummary[]): GeoJSON.FeatureCollection<GeoJSON.Point, StationFeatureProps> {
  return {
    type: "FeatureCollection",
    features: stations
      .filter((s) => s.latest?.aqi !== null && s.latest?.aqi !== undefined)
      .map((s) => ({
        type: "Feature",
        id: s.id,
        geometry: { type: "Point", coordinates: [s.lon, s.lat] },
        properties: {
          id: s.id,
          city: s.city,
          state: s.state,
          aqi: Math.round(s.latest!.aqi as number),
          category: s.latest!.category ?? "moderate",
          dominant: s.latest!.dominantPollutant,
          pm25: s.latest!.pm25,
        },
      })),
  };
}

/** A geodesic-ish circle polygon used as the ground focus ring. */
export function circlePolygon(lon: number, lat: number, radiusKm = 2.4, steps = 72): GeoJSON.FeatureCollection {
  const coords: [number, number][] = [];
  const distX = radiusKm / (111.32 * Math.cos((lat * Math.PI) / 180));
  const distY = radiusKm / 110.57;
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    coords.push([lon + distX * Math.cos(theta), lat + distY * Math.sin(theta)]);
  }
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {},
        geometry: { type: "Polygon", coordinates: [coords] },
      },
    ],
  };
}

/** Lat/long graticule for the instrumented-map feel. */
export function graticule(): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (let lon = 60; lon <= 100; lon += 5) {
    features.push({
      type: "Feature",
      properties: { axis: "lon" },
      geometry: { type: "LineString", coordinates: Array.from({ length: 25 }, (_, i) => [lon, 4 + i * 1.35] as [number, number]) },
    });
  }
  for (let lat = 5; lat <= 38; lat += 5) {
    features.push({
      type: "Feature",
      properties: { axis: "lat" },
      geometry: { type: "LineString", coordinates: Array.from({ length: 33 }, (_, i) => [58 + i * 1.35, lat] as [number, number]) },
    });
  }
  return { type: "FeatureCollection", features };
}

/**
 * Recolour the stock CARTO dark style so the basemap recedes behind the data.
 * Applied on `style.load`; failures are non-fatal (stock styling remains).
 */
export function recolourBasemap(map: {
  getStyle: () => StyleSpecification;
  setPaintProperty: (layer: string, prop: string, value: unknown) => void;
  getLayer: (id: string) => unknown;
}) {
  const safe = (layer: string, prop: string, value: unknown) => {
    try {
      if (map.getLayer(layer)) map.setPaintProperty(layer, prop, value);
    } catch {
      /* layer absent in this style revision */
    }
  };

  safe("background", "background-color", "#0a1016");
  safe("water", "fill-color", "#040a0f");
  safe("water_shadow", "fill-color", "rgba(2,6,9,0.7)");
  safe("waterway", "line-color", "#0a1a24");
  safe("landcover", "fill-color", "#0b1218");
  safe("landuse_residential", "fill-color", "rgba(20,28,36,0.55)");
  safe("landuse", "fill-color", "rgba(14,20,26,0.5)");
  safe("park_national_park", "fill-color", "rgba(16,32,28,0.5)");
  safe("park_nature_reserve", "fill-color", "rgba(16,32,28,0.4)");
  safe("building", "fill-color", "rgba(255,255,255,0.035)");
  safe("building-top", "fill-color", "rgba(255,255,255,0.05)");
  safe("boundary_country_outline", "line-color", "rgba(110,231,199,0.5)");
  safe("boundary_country_outline", "line-width", ["interpolate", ["linear"], ["zoom"], 3, 0.6, 8, 1.4]);
  safe("boundary_country_outline", "line-blur", 0.2);
  safe("boundary_country_inner", "line-color", "rgba(110,231,199,0.22)");
  safe("boundary_state", "line-color", "rgba(140,190,190,0.11)");
  safe("boundary_county", "line-color", "rgba(140,190,190,0.06)");

  for (const layer of ["road_mot_fill_noramp", "road_trunk_fill_noramp", "road_pri_fill_noramp", "road_sec_fill_noramp", "road_minor_fill", "road_service_fill"]) {
    safe(layer, "line-color", "rgba(38,49,60,0.55)");
  }
  for (const layer of ["rail", "rail_dash"]) {
    safe(layer, "line-color", "rgba(60,74,86,0.5)");
  }
  for (const layer of ["place_city_r6", "place_city_r5", "place_town", "place_villages"]) {
    safe(layer, "text-color", "rgba(198,214,224,0.5)");
    safe(layer, "text-halo-color", "rgba(3,7,10,0.85)");
  }
  safe("place_state", "text-color", "rgba(210,226,234,0.38)");
  safe("place_country_1", "text-color", "rgba(220,235,242,0.34)");
  safe("place_country_2", "text-color", "rgba(220,235,242,0.28)");
  safe("watername_ocean", "text-color", "rgba(120,160,180,0.3)");
  safe("watername_sea", "text-color", "rgba(120,160,180,0.26)");
}

export interface AqiLayerIds {
  heat: string;
  halo: string;
  dot: string;
  label: string;
}

export const LAYER_IDS: AqiLayerIds = {
  heat: "aqi-heat",
  halo: "aqi-halo",
  dot: "aqi-dot",
  label: "aqi-label",
};

/** Install all custom sources and layers on top of the dark basemap. */
export function installMapLayers(map: maplibregl.Map) {
  map.addSource("satellite", {
    type: "raster",
    tiles: [SATELLITE_TILES],
    tileSize: 256,
    maxzoom: 18,
    attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
  });
  map.addSource("terrain-base", {
    type: "raster",
    tiles: [TERRAIN_TILES],
    tileSize: 256,
    maxzoom: 13,
    attribution: "Terrain © Esri",
  });
  map.addSource("dem", {
    type: "raster-dem",
    tiles: [DEM_TILES],
    tileSize: 256,
    encoding: "terrarium",
    maxzoom: 12,
    attribution: "Elevation © Mapzen / AWS Open Data",
  });
  // Separate instance for hillshade so terrain exaggeration does not degrade it.
  map.addSource("dem-hillshade", {
    type: "raster-dem",
    tiles: [DEM_TILES],
    tileSize: 256,
    encoding: "terrarium",
    maxzoom: 12,
  });
  map.addSource("graticule", { type: "geojson", data: graticule() });
  map.addSource("aqi-points", {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource("aqi-bloom", {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource("focus-area", {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });

  // Rasters + hillshade go below the first label layer so the basemap keeps
  // its place labels on top of the imagery.
  const style = map.getStyle();
  const firstSymbol = style.layers?.find((l) => l.type === "symbol")?.id;

  map.addLayer(
    {
      id: "satellite-raster",
      type: "raster",
      source: "satellite",
      layout: { visibility: "none" },
      paint: {
        "raster-opacity": 0,
        "raster-brightness-min": 0,
        "raster-brightness-max": 0.68,
        "raster-saturation": -0.38,
        "raster-contrast": 0.1,
        "raster-resampling": "linear",
      },
    },
    firstSymbol,
  );

  map.addLayer(
    {
      id: "terrain-raster",
      type: "raster",
      source: "terrain-base",
      layout: { visibility: "none" },
      paint: { "raster-opacity": 0, "raster-brightness-min": 0.02, "raster-brightness-max": 0.24, "raster-saturation": -0.9, "raster-contrast": 0.1 },
    },
    firstSymbol,
  );

  map.addLayer(
    {
      id: "terrain-hillshade",
      type: "hillshade",
      source: "dem-hillshade",
      layout: { visibility: "visible" },
      paint: {
        "hillshade-illumination-anchor": "viewport",
        "hillshade-exaggeration": 0.55,
        "hillshade-shadow-color": "rgba(3,8,12,0.85)",
        "hillshade-highlight-color": "rgba(120,170,180,0.28)",
        "hillshade-accent-color": "rgba(30,60,70,0.4)",
      },
    },
    firstSymbol,
  );

  map.addLayer(
    {
      id: "graticule-line",
      type: "line",
      source: "graticule",
      paint: {
        "line-color": "rgba(110,231,199,0.18)",
        "line-width": 0.6,
        "line-dasharray": [3, 6],
      },
    },
    firstSymbol,
  );

  map.addLayer({
    id: LAYER_IDS.heat,
    type: "heatmap",
    source: "aqi-bloom",
    layout: { visibility: "none" },
    paint: {
      "heatmap-weight": ["interpolate", ["linear"], ["get", "aqi"], 0, 0.04, 500, 1],
      "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 3, 0.55, 7, 0.9, 11, 1.1],
      "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 3, 26, 6, 46, 9, 80, 12, 110],
      "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 3, 0.45, 8, 0.34, 11, 0.2],
      "heatmap-color": [
        "interpolate",
        ["linear"],
        ["heatmap-density"],
        0,
        "rgba(5,12,16,0)",
        0.12,
        "rgba(47,212,143,0.18)",
        0.3,
        "rgba(169,217,91,0.3)",
        0.48,
        "rgba(245,197,66,0.38)",
        0.64,
        "rgba(245,138,60,0.46)",
        0.8,
        "rgba(239,78,78,0.55)",
        1,
        "rgba(178,58,85,0.62)",
      ],
    },
  });

  map.addLayer({
    id: "focus-area-fill",
    type: "fill",
    source: "focus-area",
    paint: { "fill-color": "rgba(110,231,199,0.10)" },
  });
  map.addLayer({
    id: "focus-area-line",
    type: "line",
    source: "focus-area",
    paint: { "line-color": "rgba(110,231,199,0.85)", "line-width": 1.2, "line-dasharray": [2, 2] },
  });

  map.addLayer({
    id: LAYER_IDS.halo,
    type: "circle",
    source: "aqi-points",
    paint: {
      "circle-color": CATEGORY_COLOR_EXPR as never,
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 3.5, 8, 6, 13, 10, 22],
      "circle-opacity": ["interpolate", ["linear"], ["zoom"], 3.5, 0.16, 8, 0.1],
      "circle-blur": 1,
    },
  });

  map.addLayer({
    id: LAYER_IDS.dot,
    type: "circle",
    source: "aqi-points",
    paint: {
      "circle-color": CATEGORY_COLOR_EXPR as never,
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 3.5, 3.4, 6, 4.6, 9, 5.8, 12, 8],
      "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 3.5, 1.1, 8, 1.8],
      "circle-stroke-color": "rgba(4,8,11,0.9)",
      "circle-opacity": 1,
    },
  });

  map.addLayer({
    id: LAYER_IDS.label,
    type: "symbol",
    source: "aqi-points",
    minzoom: 2.6,
    layout: {
      "text-field": ["to-string", ["get", "aqi"]],
      "text-font": ["Open Sans Bold"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 2.6, 7.5, 4, 8.5, 6, 10, 9, 11.5, 12, 13],
      "text-offset": [0, -1.5],
      "text-anchor": "bottom",
      "text-allow-overlap": false,
      "text-ignore-placement": false,
      "text-optional": true,
      "text-padding": 1,
      "symbol-sort-key": ["-", ["get", "aqi"]],
    },
    paint: {
      "text-color": "#F1F7FA",
      "text-halo-color": "rgba(3,7,10,0.94)",
      "text-halo-width": 2.4,
      "text-halo-blur": 0.2,
    },
  });
}

export async function setBasemapMode(map: maplibregl.Map, mode: BasemapMode, animate = true) {
  const showSat = mode === "satellite";
  const showTerrain = mode === "terrain";

  const setVisibility = (id: string, visible: boolean) => {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
  };

  setVisibility("satellite-raster", showSat);
  setVisibility("terrain-raster", showTerrain);
  setVisibility("terrain-hillshade", true);
  if (map.getLayer("terrain-hillshade")) {
    map.setPaintProperty("terrain-hillshade", "hillshade-exaggeration", showTerrain ? 0.72 : showSat ? 0.42 : 0.3);
  }

  const target = showSat ? 0.9 : 0;
  const terrainTarget = showTerrain ? 0.72 : 0;

  if (animate) {
    const start = performance.now();
    const from = Number(map.getPaintProperty("satellite-raster", "raster-opacity") ?? 0);
    const fromTerrain = Number(map.getPaintProperty("terrain-raster", "raster-opacity") ?? 0);
    const dur = 420;
    const step = () => {
      const p = Math.min(1, (performance.now() - start) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      map.setPaintProperty("satellite-raster", "raster-opacity", from + (target - from) * e);
      map.setPaintProperty("terrain-raster", "raster-opacity", fromTerrain + (terrainTarget - fromTerrain) * e);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  } else {
    map.setPaintProperty("satellite-raster", "raster-opacity", target);
    map.setPaintProperty("terrain-raster", "raster-opacity", terrainTarget);
  }
}
