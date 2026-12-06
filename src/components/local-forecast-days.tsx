import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { WeatherIcon } from "@/components/weather-icons";
import { formatDateShort, weatherLabel, weekdayLong, type ForecastResponse } from "@/lib/weather";
import { curveDomain, curveRuns, curveY, monotoneSegments, segmentsPath, zeroLineY, type CurveDomain } from "@/lib/temp-curve";

type ForecastDay = { iso: string; date: Date; idx: number };

/** Daily highs and lows span at least this many degrees, so calm weeks stay calm on screen. */
const DAY_MIN_SPAN = 12;

const degrees = (v: number | undefined) => (typeof v === "number" && Number.isFinite(v) ? `${Math.round(v)}°` : null);

/** One shared coordinate space: the day columns and the curves use the same grid track. */
export function LocalForecastDays({ forecast, days, selectedIdx, onSelect }: {
  forecast: ForecastResponse;
  days: ForecastDay[];
  selectedIdx: number;
  onSelect: (idx: number) => void;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const dayRefs = useRef(new Map<number, HTMLButtonElement>());
  const d = forecast.daily;

  useEffect(() => {
    const scroller = scrollerRef.current;
    const day = dayRefs.current.get(selectedIdx);
    if (!scroller || !day) return;
    const viewport = scroller.getBoundingClientRect();
    const bounds = day.getBoundingClientRect();
    const delta = bounds.left < viewport.left ? bounds.left - viewport.left
      : bounds.right > viewport.right ? bounds.right - viewport.right : 0;
    if (!delta) return;
    scroller.scrollTo({ left: scroller.scrollLeft + delta,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [selectedIdx]);

  const highs = useMemo(() => days.map((day) => d.temperature_2m_max[day.idx]), [days, d.temperature_2m_max]);
  const lows = useMemo(() => days.map((day) => d.temperature_2m_min[day.idx]), [days, d.temperature_2m_min]);

  return (
    <section data-forecast-days className="min-w-0 overflow-hidden rounded-md border border-border bg-card">
      <div ref={scrollerRef} role="group" aria-label="Prognosetag"
        className="no-scrollbar overflow-x-auto overscroll-x-contain snap-x snap-proximity">
        <div data-forecast-day-track style={{ "--day-count": Math.max(1, days.length), "--selected-day": selectedIdx } as CSSProperties}>
          {days.map((day, i) => {
            const di = day.idx;
            const prob = d.precipitation_probability_max?.[di] ?? 0;
            const probLabel = prob === 0 ? "0 %" : prob < 5 ? "<5 %" : `${prob} %`;
            const precipitation = d.precipitation_sum[di];
            return (
              <Button key={day.iso} type="button" variant="ghost" data-forecast-day
                ref={(el) => { if (el) dayRefs.current.set(i, el); else dayRefs.current.delete(i); }}
                aria-pressed={i === selectedIdx}
                aria-label={i === 0 ? "Heute" : i === 1 ? "Morgen" : weekdayLong(day.date)}
                onClick={() => onSelect(i)}
                style={{ gridColumn: i + 1 }}
                className="h-auto w-full min-w-0 snap-start rounded-none border-0 px-2 py-2.5 text-foreground [&_svg]:size-auto">
                <span data-day-band="weekday" className="text-sm font-bold">{i === 0 ? "Heute" : i === 1 ? "Morgen" : weekdayLong(day.date).slice(0, 2)}</span>
                <span data-day-band="date" className="text-[11px] font-normal text-muted-foreground">{formatDateShort(day.date)}</span>
                <span data-day-band="symbol" className="flex h-10 items-center justify-center" title={weatherLabel(d.weathercode[di])}>
                  <WeatherIcon code={d.weathercode[di]} size={36} scope="daily" precip={d.precipitation_sum[di]} precipProb={d.precipitation_probability_max?.[di]} precipHours={d.precipitation_hours?.[di]} thunderHours={d.thunderstorm_hours?.[di]} isSnow={(d.snowfall_sum?.[di] ?? 0) > 0.1} temp={d.temperature_2m_max?.[di]} sunshineRatio={(d.sunshine_duration?.[di] ?? 0) / (15 * 3600)} cloudLow={d.cloud_cover_low_mean?.[di]} cloudMid={d.cloud_cover_mid_mean?.[di]} cloudHigh={d.cloud_cover_high_mean?.[di]} />
                </span>
                {/* The curve overlay draws the values in this band; screen readers get them as text. */}
                <span data-day-band="temperature"><span className="sr-only">Tiefst {degrees(lows[i]) ?? "unbekannt"}, Höchst {degrees(highs[i]) ?? "unbekannt"}</span></span>
                <span data-day-band="precipitation" className="text-[11px] font-normal tabular-nums text-muted-foreground">{typeof precipitation === "number" && Number.isFinite(precipitation) ? `${precipitation.toFixed(1)} mm` : "– mm"} · {probLabel}</span>
              </Button>
            );
          })}
          <DayTemperatureCurves highs={highs} lows={lows} />
          <div data-forecast-day-indicator aria-hidden="true" />
        </div>
      </div>
    </section>
  );
}

/** Columns are one unit wide and each value sits at its column centre. */
function linePaths(values: readonly (number | undefined)[], domain: CurveDomain): string {
  return curveRuns(values)
    .map((run) => segmentsPath(monotoneSegments(run.values.map((v, k) => ({ x: run.start + k + 0.5, y: curveY(v, domain) * 100 })))))
    .join("");
}

/** Band between both curves, only across days where high and low are both known. */
function bandPaths(highs: readonly (number | undefined)[], lows: readonly (number | undefined)[], domain: CurveDomain): string {
  const both = highs.map((high, i) => (typeof high === "number" && Number.isFinite(high) && Number.isFinite(lows[i]) ? i : null));
  return curveRuns(both).map((run) => {
    if (run.values.length < 2) return "";
    const point = (series: readonly (number | undefined)[]) => (i: number) => ({ x: i + 0.5, y: curveY(series[i] as number, domain) * 100 });
    const top = monotoneSegments(run.values.map(point(highs)));
    // Mirrored in x so the return path is monotone too, then mapped back.
    const back = monotoneSegments([...run.values].reverse().map((i) => ({ x: -(i + 0.5), y: curveY(lows[i] as number, domain) * 100 })))
      .map((g) => ({ from: { ...g.from, x: -g.from.x }, c1: { ...g.c1, x: -g.c1.x }, c2: { ...g.c2, x: -g.c2.x }, to: { ...g.to, x: -g.to.x } }));
    const corner = back[0]?.from;
    return corner ? `${segmentsPath(top)}L${corner.x} ${corner.y.toFixed(2)}${segmentsPath(back, false)}Z` : "";
  }).join("");
}

function DayTemperatureCurves({ highs, lows }: { highs: readonly (number | undefined)[]; lows: readonly (number | undefined)[] }) {
  const count = Math.max(1, highs.length);
  const domain = useMemo(() => curveDomain([highs, lows], DAY_MIN_SPAN), [highs, lows]);
  const paths = useMemo(() => (domain ? { high: linePaths(highs, domain), low: linePaths(lows, domain), band: bandPaths(highs, lows, domain) } : null), [highs, lows, domain]);
  if (!domain || !paths) return <div data-forecast-day-curves aria-hidden="true" />;
  const zero = zeroLineY(domain);
  const marks = (values: readonly (number | undefined)[], kind: "high" | "low") => values.map((value, i) => {
    const label = degrees(value);
    if (label == null) return null;
    const at = { left: `${((i + 0.5) / count) * 100}%`, top: `${curveY(value as number, domain) * 100}%` };
    return (
      <span key={`${kind}-${i}`}>
        <span data-curve-dot={kind} style={at} />
        <span data-curve-label={kind} style={at}>{label}</span>
      </span>
    );
  });
  return (
    <div data-forecast-day-curves aria-hidden="true">
      <div data-curve-plot>
        <svg viewBox={`0 0 ${count} 100`} preserveAspectRatio="none">
          <defs>
            <linearGradient id="forecast-day-band" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--curve-high)" stopOpacity="0.2" />
              <stop offset="1" stopColor="var(--curve-low)" stopOpacity="0.14" />
            </linearGradient>
          </defs>
          {paths.band && <path d={paths.band} fill="url(#forecast-day-band)" />}
          {zero != null && <line data-curve-zero x1="0" x2={count} y1={zero * 100} y2={zero * 100} />}
          <path data-curve-line="low" d={paths.low} />
          <path data-curve-line="high" d={paths.high} />
        </svg>
        {zero != null && <span data-curve-zero-label style={{ top: `${zero * 100}%` }}>0°</span>}
        {marks(lows, "low")}
        {marks(highs, "high")}
      </div>
    </div>
  );
}
