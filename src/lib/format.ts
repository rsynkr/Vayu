import { categoryForAqi } from "@shared/aqi";

export const IST = "Asia/Kolkata";

export function fmt(value: number | null | undefined, decimals = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return value.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function fmtAqi(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return String(Math.round(value));
}

export function fmtSigned(value: number | null | undefined, decimals = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const s = fmt(Math.abs(value), decimals);
  if (value === 0) return s;
  return `${value > 0 ? "+" : "−"}${s}`;
}

export function fmtCompact(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)}k`;
  return String(value);
}

export function fmtDate(iso: string | null | undefined, style: "short" | "long" | "time" | "datetime" = "short"): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  if (style === "time") {
    return new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: IST }).format(d);
  }
  if (style === "long") {
    return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: IST }).format(d);
  }
  if (style === "datetime") {
    return new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: IST,
    }).format(d);
  }
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", timeZone: IST }).format(d);
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "—";
  const diff = Date.now() - t;
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} d ago`;
  return fmtDate(iso, "short");
}

export function timeOfDayLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: IST }).format(new Date(iso));
}

export function dayLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", timeZone: IST }).format(new Date(iso));
}

/** yyyy-mm-dd in IST — used for <input type="date"> values. */
export function istDateInput(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: IST }).formatToParts(
    new Date(iso),
  );
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function isoFromDateInput(date: string, endOfDay = false): string {
  return new Date(`${date}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}+05:30`).toISOString();
}

export function categoryColor(value: number | null | undefined): string {
  return categoryForAqi(value).color;
}

export function categoryLabel(value: number | null | undefined): string {
  if (value === null || value === undefined) return "No index";
  return categoryForAqi(value).label;
}

export function gradeColor(grade: string): string {
  switch (grade) {
    case "A":
      return "#2FD48F";
    case "B":
      return "#A9D95B";
    case "C":
      return "#F5C542";
    default:
      return "#EF4E4E";
  }
}
