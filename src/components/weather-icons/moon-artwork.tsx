import { createContext, useContext, useId, type ReactNode } from "react";

import { crescentPath, moonPhasePath, type MoonLight } from "./moon-shape";

export type MoonArtwork = "previous" | "crescent" | "star" | "glow";
const MoonPreviewContext = createContext<MoonArtwork | null>(null);

/** Catalogue-only overrides; the public default is the approved borderless artwork A. */
export function MoonArtworkPreview({ variant, children }: { variant: MoonArtwork; children: ReactNode }) {
  return <MoonPreviewContext.Provider value={variant}>{children}</MoonPreviewContext.Provider>;
}

export function useMoonArtworkPreview() {
  return useContext(MoonPreviewContext);
}

/** Four-point star in the same softly tapered shape as the brilliance sun rays. */
function starPath(cx: number, cy: number, s: number) {
  const w = s * 0.22;
  return `M ${cx} ${cy - s} Q ${cx + w * 0.35} ${cy - w * 0.35} ${cx + s} ${cy} Q ${cx + w * 0.35} ${cy + w * 0.35} ${cx} ${cy + s} Q ${cx - w * 0.35} ${cy + w * 0.35} ${cx - s} ${cy} Q ${cx - w * 0.35} ${cy - w * 0.35} ${cx} ${cy - s} Z`;
}

export function PreviewMoon({ variant, cx, cy, r }: { variant: Exclude<MoonArtwork, "previous">; cx: number; cy: number; r: number }) {
  const glowId = `moon-glow-${useId().replace(/:/g, "")}`;
  const craterClipId = `${glowId}-craters`;
  const moon = "var(--wx-moon)";
  const shade = "var(--wx-moon-shade)";
  const body = crescentPath(cx, cy, r);
  return (
    <g>
      {variant === "glow" && (
        <>
          <defs>
            <radialGradient id={glowId}>
              <stop offset="55%" stopColor={moon} stopOpacity="0.38" />
              <stop offset="100%" stopColor={moon} stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx={cx - r * 0.12} cy={cy + r * 0.08} r={r * 1.55} fill={`url(#${glowId})`} />
        </>
      )}
      <path d={body} fill={moon} stroke={variant === "crescent" ? "none" : shade} strokeWidth={r * 0.07} strokeOpacity="0.8" strokeLinejoin="miter" />
      {variant === "star" && (
        <>
          <defs>
            <clipPath id={craterClipId}><path d={body} /></clipPath>
          </defs>
          <g clipPath={`url(#${craterClipId})`}>
            {[
              [-0.61, -0.15, 0.15],
              [-0.46, 0.42, 0.19],
              [-0.18, 0.73, 0.1],
              [-0.66, -0.47, 0.08],
            ].map(([x = 0, y = 0, radius = 0], i) => (
              <g key={i}>
                <ellipse cx={cx + r * x} cy={cy + r * y} rx={r * radius * 0.8} ry={r * radius} fill={shade} fillOpacity="0.16" stroke={shade} strokeOpacity="0.22" strokeWidth={r * 0.025} />
                <ellipse cx={cx + r * (x + 0.02)} cy={cy + r * (y + 0.025)} rx={r * radius * 0.57} ry={r * radius * 0.7} fill={moon} fillOpacity="0.5" />
              </g>
            ))}
          </g>
          <path d={starPath(cx + r * 0.62, cy - r * 0.42, r * 0.38)} fill={moon} stroke={shade} strokeWidth={r * 0.04} strokeOpacity="0.5" />
          <path d={starPath(cx + r * 0.2, cy - r * 0.95, r * 0.18)} fill={moon} stroke={shade} strokeWidth={r * 0.03} strokeOpacity="0.45" />
        </>
      )}
    </g>
  );
}


const CurrentMoonContext = createContext<MoonLight | null>(null);
/** Only the current weather symbol opts into astronomical phases; forecast hours keep the fixed crescent. */
export function CurrentMoonPhase({ light, children }: { light: MoonLight; children: ReactNode }) {
  return <CurrentMoonContext.Provider value={light}>{children}</CurrentMoonContext.Provider>;
}

export function useCurrentMoonPhase() { return useContext(CurrentMoonContext); }

export function PhaseMoon({ light, cx, cy, r }: { light: MoonLight; cx: number; cy: number; r: number }) {
  const id = `phase-moon-${useId().replace(/:/g, "")}`;
  const moon = "var(--wx-moon)";
  return <g data-moon="current" data-illumination={light.fraction.toFixed(4)}>
    <defs>
      <radialGradient id={id}>
        <stop offset="45%" stopColor={moon} stopOpacity="0.18" />
        <stop offset="72%" stopColor={moon} stopOpacity="0.07" />
        <stop offset="100%" stopColor={moon} stopOpacity="0" />
      </radialGradient>
    </defs>
    <circle cx={cx} cy={cy} r={r * 1.55} fill={`url(#${id})`} />
    {/* Faint earthshine keeps the dark disc legible at new moon without a false lit crescent. */}
    <circle cx={cx} cy={cy} r={r} fill={moon} fillOpacity={0.08 + (1 - light.fraction) * 0.04} />
    <path d={moonPhasePath(light, cx, cy, r)} fill={moon} />
  </g>;
}
