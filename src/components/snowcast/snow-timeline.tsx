import { useMemo, useRef, useState } from "react";
import { Clock, CloudDrizzle, CloudRain, CloudSnow, Pause, Play, Snowflake, type LucideIcon } from "lucide-react";
import { FilmstripTimeline } from "@/components/maps/filmstrip-timeline";
import type { Playhead } from "@/components/maps/radar-playback";
import { useIsMobile } from "@/hooks/use-mobile";
import type { SectionHour } from "@/lib/snowcast-data";
import { PHASE_LABEL, SC, WET_MM, fmtM, phaseCss, type HourPreview, type Phase } from "@/lib/snowcast-view";

const day = (iso: string) => new Date(iso).toLocaleDateString("de-CH", { weekday: "short" }).replace(".", "");
const fmtTime = (iso: string) => new Date(iso).toLocaleString("de-CH", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
/** Ein Zeichensatz für alle Niederschlagsarten im SnowCast. */
export const PHASE_ICON: Record<Phase, LucideIcon> = { freezing: CloudDrizzle, snow: Snowflake, sleet: CloudSnow, rain: CloudRain };
export const SPEEDS = [0.5, 1, 2] as const;
const QUARTER_MS = 900_000, WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
/** Uhrzeit über dem Filmstreifen, ruhig in 5-Minuten-Schritten. */
const bubble = (d: Date) => { const r = new Date(Math.round(d.getTime() / 300_000) * 300_000); return `${WD[r.getDay()]}, ${String(r.getHours()).padStart(2, "0")}:${String(r.getMinutes()).padStart(2, "0")}`; };

/** Zeitleiste: Filmstreifen wie im Radar (Viertelstunden), darunter der Verlauf der tiefsten Schneefallgrenze über die ganze Prognose; Niederschlagsbalken in beiden Ansichten, Wetterzeichen nur in «Experte». */
export function SnowTimeline({ hours, previews, idx, frac = 0, nowPos, pos, nowIdx, playing, onToggle, onNow, atNow = false, onChange, speed, onSpeed, dropAt, simple = false }: {
  hours: SectionHour[]; previews: HourPreview[]; idx: number; /** Anteil der laufenden Stunde (Viertelstunden). */ frac?: number; /** «Jetzt» auf dem Viertelstundenraster. */ nowPos?: number; pos: number; nowIdx: number; playing: boolean; onToggle: () => void; /** Zurück auf die laufende Viertelstunde. */ onNow?: () => void; atNow?: boolean; onChange: (i: number) => void;
  speed: number; onSpeed: (s: number) => void; /** Stunde, in der das stärkste Absinken endet. */ dropAt: number | null; /** Standardansicht: ohne Tempowahl. */ simple?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const n = Math.max(1, hours.length), hour = hours[Math.min(idx, hours.length - 1)];
  const lines = previews.map((p) => p.snowMin).filter((v): v is number => v != null);
  const precipMax = Math.max(0, ...previews.map((p) => p.precipMax));
  const zMin = lines.length ? Math.min(...lines) : 0, zMax = lines.length ? Math.max(...lines) : 1;
  const ly = (z: number) => 78 - ((z - zMin) / Math.max(200, zMax - zMin)) * 62;
  const lowIdx = previews.reduce((m, p, i) => (p.snowMin != null && (m < 0 || p.snowMin < (previews[m]?.snowMin ?? Infinity)) ? i : m), -1), low = lowIdx >= 0 ? previews[lowIdx]?.snowMin ?? null : null;
  const left = (i: number) => `${((i + 0.5) / n) * 100}%`;
  // Standard ohne Zeichenreihe: die Kurve rückt nach oben
  const top0 = simple ? 3 : 18, curveH = 28;
  const isMobile = useIsMobile();
  // Ein Bild je Viertelstunde; der Streifen folgt der weich laufenden Anzeigezeit
  const frames = useMemo(() => {
    const out: { ms: number }[] = [];
    hours.forEach((h, i) => { const t = new Date(h.time).getTime(); for (let k = 0; k < (i < hours.length - 1 ? 4 : 1); k++) out.push({ ms: t + k * QUARTER_MS }); });
    return out;
  }, [hours]);
  const t0 = frames[0]?.ms ?? 0, posMs = useRef<number | null>(null);
  posMs.current = frames.length ? t0 + pos * 4 * QUARTER_MS : null;
  const playhead = useMemo<Playhead>(() => ({ get: () => posMs.current, set: () => {}, subscribe: () => () => {} }), []);
  const hp = hover != null ? previews[hover] : undefined, hh = hover != null ? hours[hover] : undefined;
  return (
    <div className="sc-glass rounded-md px-2.5 py-1.5">
    <div className="flex items-end gap-2">
      <button onClick={onToggle} disabled={!hours.length} aria-label={playing ? "Pause" : "Abspielen"} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground shadow-sm transition-transform active:scale-95 disabled:opacity-40">
        {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-px" />}
      </button>
      {onNow && <button type="button" data-testid="snowcast-now" onClick={onNow} disabled={atNow || !hours.length} aria-label="Auf die aktuelle Zeit zurückspringen" className="sc-glass inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-foreground transition-opacity disabled:opacity-50">
        <Clock className="h-3.5 w-3.5" /><span>Jetzt</span>
      </button>}
      {!simple && <div className="flex shrink-0 rounded-md bg-accent/10 p-0.5" role="group" aria-label="Abspieltempo">
        {SPEEDS.map((s) => <button key={s} aria-pressed={speed === s} onClick={() => onSpeed(s)} className={`rounded-sm px-2 py-1 text-[11px] font-semibold tabular-nums transition-colors ${speed === s ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"}`}>{s === 0.5 ? "½" : s}×</button>)}
      </div>}
      <div className="min-w-0 flex-1">
        {frames.length > 1 && <FilmstripTimeline frames={frames} idx={Math.round((idx + frac) * 4)} onChange={(i) => onChange(i / 4)} isMobile={isMobile} compact playing={playing} playhead={playhead}
          color="#2561a1" bandMode="measurement-forecast" formatBubble={bubble} ariaLabel="Prognosezeit" compressAfterMs={t0} compressedPxPerHour={isMobile ? 72 : 88} />}
      </div>
    </div>
    <div data-testid="snowcast-trend" className="relative mt-1 cursor-pointer touch-manipulation" style={{ height: top0 + curveH + 16 }}
        onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); onChange(Math.max(0, Math.min(hours.length - 1, Math.floor(((e.clientX - box.left) / box.width) * n)))); }}
        onPointerMove={(e) => { if (e.pointerType !== "mouse") return; const box = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(hours.length - 1, Math.floor(((e.clientX - box.left) / box.width) * n)))); }}
        onPointerLeave={() => setHover(null)}>
        {/* Wetterzeichen alle drei Stunden */}
        {!simple && <div className="absolute inset-x-0 top-0 h-4" aria-hidden>
          {hours.map((h, i) => { const hr = new Date(h.time).getHours(); if (hr % 3 !== 0) return null;
            const slot = previews.slice(i, i + 3), ph = slot.flatMap((p) => p.phases)[0] ?? null, mm = Math.max(0, ...slot.map((p) => p.precipMax));
            const wet = ph != null && mm >= WET_MM, Icon = wet ? PHASE_ICON[ph] : null;
            return <span key={i} className={`absolute top-0 flex h-4 w-4 -translate-x-1/2 items-center justify-center ${hr % 6 !== 0 ? "hidden md:flex" : ""}`} style={{ left: `${((i + 1.5) / n) * 100}%` }}>
              {Icon && wet ? <Icon className="h-3.5 w-3.5" strokeWidth={2} style={{ color: phaseCss(ph, Math.max(mm, 0.3)) }} /> : <span className="h-1 w-1 rounded-full bg-foreground/25" />}
            </span>; })}
        </div>}
        <svg viewBox={`0 0 ${n} 100`} preserveAspectRatio="none" className="absolute inset-x-0 h-[28px] w-full overflow-visible" style={{ top: top0 }} aria-hidden>
          {hours.map((h, i) => new Date(h.time).getHours() === 0 && i > 0 ? <line key={`d${i}`} x1={i} x2={i} y1={0} y2={100} stroke={SC.white} strokeOpacity={0.22} vectorEffect="non-scaling-stroke" /> : null)}
          {previews.map((p, i) => { if (p.precipMax < WET_MM || !p.phases.length) return null;
            const hgt = (p.precipMax / Math.max(0.1, precipMax)) * 72, part = hgt / p.phases.length;
            // Unten Regen, darüber Schneeregen und Schnee, wenn die Strecke mehrere Arten hat
            return [...p.phases].reverse().map((ph, k) => <rect data-testid="snowcast-precip-bar" key={`${i}-${ph}`} x={i + 0.14} width={0.72} y={100 - part * (k + 1)} height={part} fill={phaseCss(ph, p.precipMax)} fillOpacity={simple ? 0.5 : 0.8} />); })}
          <line x1={0} x2={n} y1={100} y2={100} stroke={SC.white} strokeOpacity={0.18} vectorEffect="non-scaling-stroke" />
          {lines.length > 1 && <polyline points={previews.map((p, i) => (p.snowMin == null ? "" : `${i + 0.5},${ly(p.snowMin).toFixed(1)}`)).join(" ")} fill="none" stroke={SC.white} strokeOpacity={0.9} strokeWidth={simple ? 2 : 1.6} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
        </svg>
        {lines.length > 1 && zMax - zMin >= 100 && <div className="pointer-events-none absolute right-0 flex h-[28px] flex-col items-end justify-between text-[9.5px] font-medium leading-none tabular-nums text-muted-foreground" style={{ top: top0 }} aria-hidden><span>{fmtM(zMax)} m</span><span>{fmtM(zMin)} m</span></div>}
        <div className="absolute inset-x-0 bottom-0 h-4 text-[10px] leading-4 text-muted-foreground" aria-hidden>
          {hours.map((h, i) => { const hr = new Date(h.time).getHours(); if (hr % 3 !== 0) return null;
            return <span key={i} className={`absolute -translate-x-1/2 tabular-nums ${hr === 0 ? "font-semibold text-foreground" : hr % 6 !== 0 ? "hidden md:inline" : ""}`} style={{ left: left(i) }}>{hr === 0 ? day(h.time) : String(hr).padStart(2, "0")}</span>; })}
        </div>
        {low != null && lines.length > 1 && <div className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--sc-ink)] bg-[var(--sc-ice)]" style={{ left: left(lowIdx), top: top0 + (ly(low) / 100) * curveH }} aria-hidden />}
        {dropAt != null && dropAt < n && <div className="absolute h-0 w-0 -translate-x-1/2 border-x-[5px] border-t-[7px] border-x-transparent border-t-[var(--sc-teal)]" style={{ left: left(dropAt), top: top0 + curveH - 2 }} aria-hidden />}
        {nowIdx >= 0 && nowIdx < n && <div className="absolute -translate-x-1/2" style={{ left: `${(((nowPos ?? nowIdx) + 0.5) / n) * 100}%`, top: top0 - 4 }} aria-hidden>
          <div className="mx-auto h-[34px] w-0.5 rounded-full bg-[var(--sc-teal)] opacity-70" />
          <div className="absolute -top-px left-1/2 -translate-x-1/2 rounded-sm bg-[var(--sc-teal)] px-1.5 text-[9px] font-bold uppercase leading-[13px] tracking-wide text-[var(--sc-ink)]">Jetzt</div>
        </div>}
        <div data-testid="snowcast-trend-cursor" className="absolute h-[32px] w-[3px] -translate-x-1/2 rounded-full bg-foreground shadow-[0_0_12px_2px_rgb(191_227_247/0.55)]" style={{ left: `${((pos + 0.5) / n) * 100}%`, top: top0 - 2 }} aria-hidden />
        {hover != null && hover !== idx && <div className="absolute h-[28px] -translate-x-1/2 rounded-sm bg-foreground/15" style={{ left: left(hover), width: `${100 / n}%`, top: top0 }} aria-hidden />}
        {hp && hh && <div data-testid="snowcast-hover" className="sc-glass sc-tip pointer-events-none absolute bottom-full z-20 mb-2 w-48 rounded-md px-3 py-2 text-xs text-foreground" style={{ left: `clamp(0px, calc(${left(hover!)} - 6rem), calc(100% - 12rem))` }}>
          <div className="font-semibold">{fmtTime(hh.time)}</div>
          <div className="mt-1 flex items-center gap-1.5">
            {hp.phases.length ? hp.phases.map((ph) => { const Icon = PHASE_ICON[ph]; return <Icon key={ph} className="h-3.5 w-3.5 shrink-0" style={{ color: phaseCss(ph, Math.max(hp.precipMax, 0.3)) }} />; }) : null}
            <span className="truncate">{hp.phases.length ? `${hp.phases.map((ph) => PHASE_LABEL[ph]).join(", ")} · bis ${hp.precipMax.toFixed(1)} mm/h` : "Trocken"}</span>
          </div>
          <div className="mt-0.5 text-muted-foreground">Schneefallgrenze {hp.snowMin == null ? "–" : hp.allToGround ? "am Boden" : `ab ${fmtM(hp.snowMin)} m`}</div>
        </div>}
      </div>
    {low != null && lines.length > 1 && hours[lowIdx] && <div data-testid="snowcast-curve" className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0 text-[10px] leading-[13px] text-muted-foreground">
      <span className="flex items-center gap-1.5" title="Stündlicher Höchstwert entlang der Strecke, keine Streckensumme">Balken: Niederschlag · max. {precipMax.toFixed(1)} mm/h</span>
      <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded-full bg-[var(--sc-white)]" />{simple ? "Verlauf der Schneefallgrenze" : "Tiefste Schneefallgrenze entlang der Strecke"}</span>
      <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[var(--sc-ice)]" />Tiefststand {fmtTime(hours[lowIdx]!.time)}: {fmtM(low)} m</span>
    </div>}
    </div>
  );
}
