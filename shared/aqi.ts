/**
 * Shared air-quality domain model.
 *
 * Single source of truth for pollutant metadata, CPCB breakpoints, AQI
 * computation and category presentation. Imported by the ETL pipeline, the
 * API layer and the UI so that a value can never be coloured with one
 * methodology and calculated with another.
 *
 * Methodology: CPCB (Central Pollution Control Board) National Air Quality
 * Index, sub-index linear-interpolation method across the 24-hour averaging
 * breakpoints published in CPCB's AQI technical document. See
 * `docs/METHODOLOGY.md` for the full write-up.
 */

export const POLLUTANT_KEYS = ["pm25", "pm10", "no2", "so2", "co", "o3", "nh3"] as const;
export type PollutantKey = (typeof POLLUTANT_KEYS)[number];

export type AqiCategoryKey =
  | "good"
  | "satisfactory"
  | "moderate"
  | "poor"
  | "veryPoor"
  | "severe";

export interface PollutantMeta {
  key: PollutantKey;
  label: string;
  short: string;
  /** Canonical storage unit. */
  unit: string;
  /** Human label for the canonical unit. */
  unitLabel: string;
  decimals: number;
  /** Plausibility guard used by the validation stage. */
  plausibleMin: number;
  plausibleMax: number;
  /** CPCB 24h concentration breakpoints, ascending, 6 bands. */
  breakpoints: [number, number, number, number, number, number];
  /** Health note surfaced in the UI. */
  note: string;
}

export const POLLUTANTS: Record<PollutantKey, PollutantMeta> = {
  pm25: {
    key: "pm25",
    label: "PM2.5",
    short: "PM₂.₅",
    unit: "µg/m³",
    unitLabel: "micrograms per cubic metre",
    decimals: 1,
    plausibleMin: 0,
    plausibleMax: 1000,
    breakpoints: [30, 60, 90, 120, 250, 500],
    note: "Fine particulate matter below 2.5 µm. Penetrates deep into the lungs and bloodstream.",
  },
  pm10: {
    key: "pm10",
    label: "PM10",
    short: "PM₁₀",
    unit: "µg/m³",
    unitLabel: "micrograms per cubic metre",
    decimals: 1,
    plausibleMin: 0,
    plausibleMax: 1500,
    breakpoints: [50, 100, 250, 350, 430, 600],
    note: "Coarse particulate matter below 10 µm. Dust, road wear and construction sources.",
  },
  no2: {
    key: "no2",
    label: "NO₂",
    short: "NO₂",
    unit: "µg/m³",
    unitLabel: "micrograms per cubic metre",
    decimals: 1,
    plausibleMin: 0,
    plausibleMax: 800,
    breakpoints: [40, 80, 180, 280, 400, 800],
    note: "Nitrogen dioxide. Traffic and combustion marker; irritates the respiratory tract.",
  },
  so2: {
    key: "so2",
    label: "SO₂",
    short: "SO₂",
    unit: "µg/m³",
    unitLabel: "micrograms per cubic metre",
    decimals: 1,
    plausibleMin: 0,
    plausibleMax: 2500,
    breakpoints: [40, 80, 380, 800, 1600, 2500],
    note: "Sulphur dioxide. Coal and industrial fuel combustion; linked to acid aerosols.",
  },
  co: {
    key: "co",
    label: "CO",
    short: "CO",
    unit: "mg/m³",
    unitLabel: "milligrams per cubic metre",
    decimals: 2,
    plausibleMin: 0,
    plausibleMax: 60,
    breakpoints: [1, 2, 10, 17, 34, 60],
    note: "Carbon monoxide. Incomplete combustion; displaces oxygen in the bloodstream.",
  },
  o3: {
    key: "o3",
    label: "O₃",
    short: "O₃",
    unit: "µg/m³",
    unitLabel: "micrograms per cubic metre",
    decimals: 1,
    plausibleMin: 0,
    plausibleMax: 1200,
    breakpoints: [50, 100, 168, 208, 748, 1200],
    note: "Ground-level ozone. Formed photochemically; peaks on hot, sunny afternoons.",
  },
  nh3: {
    key: "nh3",
    label: "NH₃",
    short: "NH₃",
    unit: "µg/m³",
    unitLabel: "micrograms per cubic metre",
    decimals: 1,
    plausibleMin: 0,
    plausibleMax: 3000,
    breakpoints: [200, 400, 800, 1200, 1800, 3000],
    note: "Ammonia. Agricultural and waste sources; a precursor to secondary particulates.",
  },
};

export interface AqiCategory {
  key: AqiCategoryKey;
  label: string;
  min: number;
  max: number;
  color: string;
  colorSoft: string;
  textOn: string;
  advisory: string;
}

/** CPCB six-band AQI scale. Hues follow the CPCB convention, tuned for a dark UI. */
export const AQI_CATEGORIES: AqiCategory[] = [
  {
    key: "good",
    label: "Good",
    min: 0,
    max: 50,
    color: "#2FD48F",
    colorSoft: "rgba(47, 212, 143, 0.16)",
    textOn: "#04150E",
    advisory: "Air quality is satisfactory and poses little or no risk.",
  },
  {
    key: "satisfactory",
    label: "Satisfactory",
    min: 51,
    max: 100,
    color: "#A9D95B",
    colorSoft: "rgba(169, 217, 91, 0.16)",
    textOn: "#111A05",
    advisory: "Minor breathing discomfort possible for highly sensitive people.",
  },
  {
    key: "moderate",
    label: "Moderate",
    min: 101,
    max: 200,
    color: "#F5C542",
    colorSoft: "rgba(245, 197, 66, 0.16)",
    textOn: "#1B1300",
    advisory: "Breathing discomfort for people with lung disease, asthma, heart disease.",
  },
  {
    key: "poor",
    label: "Poor",
    min: 201,
    max: 300,
    color: "#F58A3C",
    colorSoft: "rgba(245, 138, 60, 0.18)",
    textOn: "#1C0C02",
    advisory: "Breathing discomfort to most people on prolonged exposure.",
  },
  {
    key: "veryPoor",
    label: "Very Poor",
    min: 301,
    max: 400,
    color: "#EF4E4E",
    colorSoft: "rgba(239, 78, 78, 0.18)",
    textOn: "#1C0202",
    advisory: "Respiratory illness on prolonged exposure. Avoid outdoor exertion.",
  },
  {
    key: "severe",
    label: "Severe",
    min: 401,
    max: 500,
    color: "#B23A55",
    colorSoft: "rgba(178, 58, 85, 0.22)",
    textOn: "#FFF1F4",
    advisory: "Affects healthy people and seriously impacts those with existing disease.",
  },
];

export const AQI_MAX = 500;
export const AQI_MIN_POLLUTANTS = 3;

export function categoryForAqi(aqi: number | null | undefined): AqiCategory {
  if (aqi === null || aqi === undefined || Number.isNaN(aqi)) return AQI_CATEGORIES[0];
  const v = Math.max(0, Math.min(AQI_MAX, aqi));
  for (const c of AQI_CATEGORIES) if (v <= c.max) return c;
  return AQI_CATEGORIES[AQI_CATEGORIES.length - 1];
}

export function categoryColor(aqi: number | null | undefined): string {
  return categoryForAqi(aqi).color;
}

export interface SubIndex {
  pollutant: PollutantKey;
  concentration: number;
  subIndex: number;
}

export interface AqiResult {
  aqi: number | null;
  category: AqiCategory | null;
  dominantPollutant: PollutantKey | null;
  subIndices: Partial<Record<PollutantKey, number>>;
  used: SubIndex[];
  /** Number of pollutants with a usable concentration. */
  pollutantsUsed: number;
  /** CPCB requires >= 3 pollutants for a valid index. */
  insufficient: boolean;
  method: "cpcb-subindex";
}

const AQI_BANDS = [50, 100, 200, 300, 400, 500];

/** Linear interpolation of a single pollutant concentration onto the AQI scale. */
export function subIndexFor(pollutant: PollutantKey, concentration: number | null | undefined): number | null {
  if (concentration === null || concentration === undefined) return null;
  if (!Number.isFinite(concentration) || concentration < 0) return null;
  const bp = POLLUTANTS[pollutant].breakpoints;
  let lowerC = 0;
  for (let i = 0; i < bp.length; i++) {
    if (concentration <= bp[i] || i === bp.length - 1) {
      const upperC = bp[i];
      const lowerI = i === 0 ? 0 : AQI_BANDS[i - 1];
      const upperI = AQI_BANDS[i];
      if (upperC === lowerC) return upperI;
      const value = ((upperI - lowerI) / (upperC - lowerC)) * (Math.min(concentration, upperC) - lowerC) + lowerI;
      // +1e-6 absorbs binary floating-point drift at exact band midpoints.
      return Math.round(Math.max(0, Math.min(AQI_MAX, value)) + 1e-6);
    }
    lowerC = bp[i];
  }
  return AQI_MAX;
}

/**
 * CPCB AQI: AQI = max(sub-index). The pollutant holding the maximum
 * sub-index is the "dominant pollutant" reported to the public.
 */
export function computeAqi(concentrations: Partial<Record<PollutantKey, number | null | undefined>>): AqiResult {
  const used: SubIndex[] = [];
  const subIndices: Partial<Record<PollutantKey, number>> = {};
  for (const key of POLLUTANT_KEYS) {
    const si = subIndexFor(key, concentrations[key]);
    if (si !== null) {
      subIndices[key] = si;
      used.push({ pollutant: key, concentration: concentrations[key] as number, subIndex: si });
    }
  }
  if (used.length === 0) {
    return {
      aqi: null,
      category: null,
      dominantPollutant: null,
      subIndices,
      used,
      pollutantsUsed: 0,
      insufficient: true,
      method: "cpcb-subindex",
    };
  }
  const max = used.reduce((a, b) => (b.subIndex > a.subIndex ? b : a), used[0]);
  const insufficient = used.length < AQI_MIN_POLLUTANTS;
  const aqi = insufficient ? null : max.subIndex;
  return {
    aqi,
    category: aqi === null ? null : categoryForAqi(aqi),
    dominantPollutant: max.pollutant,
    subIndices,
    used,
    pollutantsUsed: used.length,
    insufficient,
    method: "cpcb-subindex",
  };
}

export type QualityFlag = "valid" | "corrected" | "suspect" | "incomplete";

export const QUALITY_FLAG_META: Record<QualityFlag, { label: string; color: string; description: string }> = {
  valid: { label: "Valid", color: "#2FD48F", description: "All validation rules passed without modification." },
  corrected: { label: "Corrected", color: "#F2B84B", description: "Accepted after an automated, logged correction." },
  suspect: { label: "Suspect", color: "#F58A3C", description: "Stored, but a physical-consistency rule was violated." },
  incomplete: { label: "Incomplete", color: "#8B96A3", description: "Too few pollutants for a valid CPCB index." },
};

