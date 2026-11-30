import type { SVGProps } from "react";

export type IconName =
  | "search"
  | "filter"
  | "layers"
  | "trend"
  | "compare"
  | "ranking"
  | "quality"
  | "lineage"
  | "book"
  | "close"
  | "back"
  | "chevron-down"
  | "target"
  | "refresh"
  | "play"
  | "download"
  | "alert"
  | "check"
  | "external"
  | "wind"
  | "thermometer"
  | "droplet"
  | "database"
  | "clock"
  | "arrow-up-right"
  | "info"
  | "globe"
  | "pin"
  | "grid"
  | "flame"
  | "satellite"
  | "layers-2"
  | "plus"
  | "minus"
  | "compass";

const PATHS: Record<IconName, React.ReactNode> = {
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.4 15.4 4.1 4.1" />
    </>
  ),
  filter: (
    <>
      <path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h12M20 17h0.01" />
      <circle cx="16" cy="7" r="1.8" />
      <circle cx="10" cy="12" r="1.8" />
      <circle cx="18" cy="17" r="1.8" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3 9 4.6-9 4.6-9-4.6L12 3Z" />
      <path d="m3.4 12.4 8.6 4.4 8.6-4.4" />
      <path d="m3.4 16.8 8.6 4.4 8.6-4.4" />
    </>
  ),
  "layers-2": (
    <>
      <path d="m12 3 9 4.6-9 4.6-9-4.6L12 3Z" />
      <path d="m3.4 12.4 8.6 4.4 8.6-4.4" />
    </>
  ),
  trend: (
    <>
      <path d="M3 17.5 8 11l4 3.4L21 4.5" />
      <path d="M15.5 4.5H21v5.4" />
      <path d="M3 21h18" opacity=".45" />
    </>
  ),
  compare: (
    <>
      <path d="M5 20V10M12 20V4M19 20v-7" />
      <path d="M2.5 20h19" opacity=".45" />
    </>
  ),
  ranking: (
    <>
      <path d="M4 6h3M4 12h7M4 18h11" />
      <path d="M20 6v0M20 12v0M20 18v0" opacity=".3" />
    </>
  ),
  quality: (
    <>
      <path d="M12 3 4.8 5.8v5.5c0 4.3 3 7.6 7.2 9.4 4.2-1.8 7.2-5.1 7.2-9.4V5.8L12 3Z" />
      <path d="m8.8 11.6 2.2 2.2 4.2-4.4" />
    </>
  ),
  lineage: (
    <>
      <circle cx="6" cy="5" r="2.2" />
      <circle cx="18" cy="8" r="2.2" />
      <circle cx="12" cy="19" r="2.2" />
      <path d="M6 7.2V13a2 2 0 0 0 2 2h2.2M18 10.2v2.6a2 2 0 0 1-2 2h-2.2" />
    </>
  ),
  book: (
    <>
      <path d="M4 5.2A2.2 2.2 0 0 1 6.2 3H19v15.4H6.2A2.2 2.2 0 0 0 4 20.6V5.2Z" />
      <path d="M4 20.6A2.2 2.2 0 0 1 6.2 18.4H19V21H6.2A2.2 2.2 0 0 1 4 20.6Z" opacity=".5" />
      <path d="M8 7h7M8 10.4h5" opacity=".6" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  back: (
    <>
      <path d="M19 12H5" />
      <path d="m11 6-6 6 6 6" />
    </>
  ),
  "chevron-down": <path d="m6 9 6 6 6-6" />,
  target: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="2.4" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 11a8 8 0 1 0-2.4 6.4" />
      <path d="M20 4.5V11h-6.4" />
    </>
  ),
  play: <path d="M8 5.2v13.6L19 12 8 5.2Z" />,
  download: (
    <>
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M4 20h16" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3.6 21 19.6H3L12 3.6Z" />
      <path d="M12 9.4v4.4M12 16.6v0" />
    </>
  ),
  check: <path d="m4.5 12.5 5 5 10-11" />,
  external: (
    <>
      <path d="M13 4h7v7" />
      <path d="M20 4 10.5 13.5" />
      <path d="M18 14.5V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V7.5A1.5 1.5 0 0 1 5 6h4.5" />
    </>
  ),
  wind: (
    <>
      <path d="M3 8.5h11.5a3 3 0 1 0-3-3" />
      <path d="M3 13h15.5a3 3 0 1 1-3 3" />
      <path d="M3 17.5h6.5" />
    </>
  ),
  thermometer: (
    <>
      <path d="M10 13.5V5.8a2.4 2.4 0 0 1 4.8 0v7.7a4.4 4.4 0 1 1-4.8 0Z" />
      <path d="M12.4 9.5v6" opacity=".6" />
    </>
  ),
  droplet: <path d="M12 3.5c3.3 4 5.6 6.4 5.6 9.4a5.6 5.6 0 0 1-11.2 0c0-3 2.3-5.4 5.6-9.4Z" />,
  database: (
    <>
      <ellipse cx="12" cy="6" rx="7.5" ry="3" />
      <path d="M4.5 6v12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6" />
      <path d="M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3" opacity=".6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 1.8" />
    </>
  ),
  "arrow-up-right": (
    <>
      <path d="M7 17 17 7" />
      <path d="M8.5 7H17v8.5" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.2M12 7.8v0" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17" />
      <path d="M12 3.5c2.4 2.4 3.6 5.3 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.3-3.6-8.5S9.6 5.9 12 3.5Z" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s6.5-6.2 6.5-11a6.5 6.5 0 1 0-13 0C5.5 14.8 12 21 12 21Z" />
      <circle cx="12" cy="10" r="2.4" />
    </>
  ),
  grid: (
    <>
      <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />
    </>
  ),
  flame: (
    <>
      <path d="M12 21c3.6 0 6.4-2.6 6.4-6 0-4.4-4.2-6.7-4.2-11.5C11.6 5.6 10 8.2 10 10.4c0 1.3.5 2.1.5 2.9 0 1-.8 1.6-1.6 1.6-1 0-1.6-.8-1.6-1.9 0-.5.1-.9.3-1.4C6 13 5.6 14 5.6 15c0 3.4 2.8 6 6.4 6Z" />
    </>
  ),
  satellite: (
    <>
      <path d="m8.2 10.6-3.6 3.6 5.2 5.2 3.6-3.6" />
      <path d="m13.4 3.6 6.6 6.6-4.2 4.2-6.6-6.6 4.2-4.2Z" />
      <path d="m9.4 13.4 1.9 1.9" />
      <path d="M15 16.4c1.5 1.5 1.5 4 0 5.5M18 13.4c2.5 2.5 2.5 6.5 0 9" opacity=".55" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  compass: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="m15.2 8.8-1.8 4.6-4.6 1.8 1.8-4.6 4.6-1.8Z" />
    </>
  ),
};

export function Icon({
  name,
  size = 16,
  strokeWidth = 1.55,
  ...rest
}: { name: IconName; size?: number; strokeWidth?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}

export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
      <circle cx="20" cy="20" r="17.5" stroke="rgba(110,231,199,0.28)" strokeWidth="0.9" />
      <circle cx="20" cy="20" r="12.5" stroke="rgba(110,231,199,0.5)" strokeWidth="0.9" strokeDasharray="1.5 3.5" />
      <circle cx="20" cy="20" r="7.5" stroke="#6EE7C7" strokeWidth="1.2" />
      <circle cx="20" cy="20" r="2.6" fill="#6EE7C7" />
      <path d="M20 2.5v4M20 33.5v4M2.5 20h4M33.5 20h4" stroke="rgba(110,231,199,0.6)" strokeWidth="0.9" />
      <path d="M20 7.5 22.6 17.4 20 20l-2.6-2.6L20 7.5Z" fill="rgba(110,231,199,0.35)" />
    </svg>
  );
}
