import { createContext, useContext, type ReactNode } from "react";

export type SunArtwork = "previous" | "needle" | "halo" | "brilliance";
const SunPreviewContext = createContext<SunArtwork | null>(null);

/** Catalogue-only overrides; public weather symbols use the approved brilliance sun. */
export function SunArtworkPreview({ variant, children }: { variant: SunArtwork; children: ReactNode }) {
  return <SunPreviewContext.Provider value={variant}>{children}</SunPreviewContext.Provider>;
}

export function useSunArtworkPreview() {
  return useContext(SunPreviewContext);
}

export function PreviewSun({ variant, cx, cy, r, rays }: {
  variant: SunArtwork; cx: number; cy: number; r: number; rays: boolean;
}) {
  const sun = "var(--wx-sun)";
  const core = "var(--wx-sun-core)";
  return (
    <g>
      {rays && variant === "needle" && Array.from({ length: 16 }, (_, i) => {
        const long = i % 2 === 0;
        return <line key={i} x1={cx} x2={cx} y1={cy - r * 1.35} y2={cy - r * (long ? 2.05 : 1.8)} stroke={sun} strokeWidth={r * 0.095} strokeLinecap="round" transform={`rotate(${i * 22.5} ${cx} ${cy})`} />;
      })}
      {rays && variant === "halo" && <circle cx={cx} cy={cy} r={r * 1.5} fill="none" stroke={sun} strokeWidth={r * 0.09} />}
      {rays && variant === "brilliance" && Array.from({ length: 8 }, (_, i) => {
        const tip = cy - r * (i % 2 === 0 ? 2.05 : 1.78);
        const base = cy - r * 1.3;
        const half = r * 0.12;
        return <path key={i} d={`M ${cx} ${tip} Q ${cx + half * 0.4} ${base - r * 0.18} ${cx + half} ${base} Q ${cx} ${base + r * 0.08} ${cx - half} ${base} Q ${cx - half * 0.4} ${base - r * 0.18} ${cx} ${tip} Z`} fill={sun} transform={`rotate(${i * 45} ${cx} ${cy})`} />;
      })}
      <circle cx={cx} cy={cy} r={r} fill={sun} />
      <circle cx={cx - r * 0.1} cy={cy - r * 0.1} r={r * 0.83} fill={core} />
    </g>
  );
}