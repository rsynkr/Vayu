export type RangePreset = "24h" | "7d" | "30d" | "45d" | "custom";

export interface DateRange {
  from: string;
  to: string;
  preset: RangePreset;
}

export const RANGE_PRESETS: { key: RangePreset; label: string; days: number }[] = [
  { key: "24h", label: "24H", days: 1 },
  { key: "7d", label: "7D", days: 7 },
  { key: "30d", label: "30D", days: 30 },
  { key: "45d", label: "45D", days: 45 },
];

export function rangeFromPreset(preset: Exclude<RangePreset, "custom">, dataEnd: string | null): DateRange {
  const end = dataEnd ? new Date(dataEnd) : new Date();
  const days = RANGE_PRESETS.find((p) => p.key === preset)?.days ?? 7;
  const from = new Date(end.getTime() - days * 86400_000);
  return { from: from.toISOString(), to: end.toISOString(), preset };
}

export function daysBetween(from: string, to: string): number {
  return Math.max(1, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400_000));
}
