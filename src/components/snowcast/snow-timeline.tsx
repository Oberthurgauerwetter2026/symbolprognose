import { Pause, Play } from "lucide-react";
import type { SectionHour } from "@/lib/snowcast-data";
import { SC, WET_MM, type HourPreview } from "@/lib/snowcast-view";

const day = (iso: string) => new Date(iso).toLocaleDateString("de-CH", { weekday: "short" }).replace(".", "");
const fmtTime = (iso: string) => new Date(iso).toLocaleString("de-CH", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const PHASE_FILL = { snow: SC.white, sleet: "#9fb6d0", rain: "#5fa8e0" } as const;

/** Zeitleiste mit Stundenmarken, Niederschlagsbalken und dem Verlauf der tiefsten Schneefallgrenze. */
export function SnowTimeline({ hours, previews, idx, pos, nowIdx, playing, onToggle, onChange }: {
  hours: SectionHour[]; previews: HourPreview[]; idx: number; pos: number; nowIdx: number; playing: boolean; onToggle: () => void; onChange: (i: number) => void;
}) {
  const n = Math.max(1, hours.length), hour = hours[Math.min(idx, hours.length - 1)];
  const lines = previews.map((p) => p.snowMin).filter((v): v is number => v != null);
  const zMin = lines.length ? Math.min(...lines) : 0, zMax = lines.length ? Math.max(...lines) : 1;
  const ly = (z: number) => 78 - ((z - zMin) / Math.max(200, zMax - zMin)) * 62;
  const rel = idx - nowIdx;
  return (
    <div className="sc-glass flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl p-3 sm:flex-nowrap">
      <button onClick={onToggle} disabled={!hours.length} aria-label={playing ? "Pause" : "Abspielen"} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-foreground text-background shadow-lg transition-transform active:scale-95 disabled:opacity-40">
        {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-px" />}
      </button>
      <div className="min-w-0 shrink-0 sm:w-40">
        <div data-testid="snowcast-time" className="font-display text-base font-semibold leading-tight">{hour ? fmtTime(hour.time) : "–"}</div>
        <div className="text-xs text-muted-foreground">{hour ? (rel === 0 ? "jetzt" : `${rel > 0 ? "+" : "−"}${Math.abs(rel)} h ab jetzt`) : ""}</div>
      </div>
      <div className="relative h-[70px] min-w-0 basis-full sm:basis-0 sm:flex-1">
        <svg viewBox={`0 0 ${n} 100`} preserveAspectRatio="none" className="absolute inset-x-0 top-0 h-[50px] w-full overflow-visible" aria-hidden>
          {hours.map((h, i) => new Date(h.time).getHours() === 0 && i > 0 ? <line key={`d${i}`} x1={i} x2={i} y1={0} y2={100} stroke={SC.white} strokeOpacity={0.22} vectorEffect="non-scaling-stroke" /> : null)}
          {previews.map((p, i) => { if (p.precipMax < WET_MM) return null; const hgt = 10 + Math.min(1, p.precipMax / 4) * 58; const ph = p.phases.includes("snow") ? "snow" : p.phases.includes("sleet") ? "sleet" : "rain";
            return <rect key={i} x={i + 0.18} width={0.64} y={100 - hgt} height={hgt} rx={0.2} fill={PHASE_FILL[ph]} fillOpacity={0.55} />; })}
          <line x1={0} x2={n} y1={100} y2={100} stroke={SC.white} strokeOpacity={0.18} vectorEffect="non-scaling-stroke" />
          {lines.length > 1 && <polyline points={previews.map((p, i) => (p.snowMin == null ? "" : `${i + 0.5},${ly(p.snowMin).toFixed(1)}`)).join(" ")} fill="none" stroke={SC.ice} strokeWidth={1.6} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
        </svg>
        <div className="absolute inset-x-0 bottom-0 h-4 text-[10px] leading-4 text-muted-foreground" aria-hidden>
          {hours.map((h, i) => { const hr = new Date(h.time).getHours(); if (hr % 3 !== 0) return null;
            return <span key={i} className={`absolute -translate-x-1/2 tabular-nums ${hr === 0 ? "font-semibold text-foreground" : hr % 6 !== 0 ? "hidden md:inline" : ""}`} style={{ left: `${((i + 0.5) / n) * 100}%` }}>{hr === 0 ? day(h.time) : String(hr).padStart(2, "0")}</span>; })}
        </div>
        {nowIdx >= 0 && nowIdx < n && <div className="absolute top-0 h-[50px] w-px bg-foreground/35" style={{ left: `${((nowIdx + 0.5) / n) * 100}%` }} aria-hidden />}
        <div className="absolute top-[-3px] h-[56px] w-[3px] -translate-x-1/2 rounded-full bg-foreground shadow-[0_0_12px_2px_rgb(191_227_247/0.55)]" style={{ left: `${((pos + 0.5) / n) * 100}%` }} aria-hidden />
        <input type="range" min={0} max={Math.max(0, hours.length - 1)} value={idx} onChange={(e) => onChange(+e.target.value)} aria-label="Prognosezeit" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </div>
    </div>
  );
}
