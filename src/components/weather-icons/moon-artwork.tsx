import { createContext, useContext, useId, type ReactNode } from "react";

export type MoonArtwork = "previous" | "crescent" | "star" | "glow";
const MoonPreviewContext = createContext<MoonArtwork | null>(null);

/** Catalogue-only overrides; public weather symbols keep the previous moon until one is approved. */
export function MoonArtworkPreview({ variant, children }: { variant: MoonArtwork; children: ReactNode }) {
  return <MoonPreviewContext.Provider value={variant}>{children}</MoonPreviewContext.Provider>;
}

export function useMoonArtworkPreview() {
  return useContext(MoonPreviewContext);
}

/** Slim crescent outline: outer circle minus an offset inner circle, horns end in sharp points. */
function crescentPath(cx: number, cy: number, r: number) {
  const ox = r * 0.4;
  const oy = -r * 0.26;
  const r2 = r * 0.9;
  const d = Math.hypot(ox, oy);
  const ux = ox / d;
  const uy = oy / d;
  const a = (r * r - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r * r - a * a));
  const px = cx + a * ux;
  const py = cy + a * uy;
  const p1x = px - h * uy, p1y = py + h * ux;
  const p2x = px + h * uy, p2y = py - h * ux;
  const f = (n: number) => n.toFixed(3);
  return `M ${f(p1x)} ${f(p1y)} A ${f(r)} ${f(r)} 0 1 1 ${f(p2x)} ${f(p2y)} A ${f(r2)} ${f(r2)} 0 0 0 ${f(p1x)} ${f(p1y)} Z`;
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
      <path d={body} fill={moon} stroke={shade} strokeWidth={r * 0.07} strokeOpacity="0.8" strokeLinejoin="miter" />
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
