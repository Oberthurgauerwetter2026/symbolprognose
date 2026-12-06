import { useEffect, useId, useMemo, useRef, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { WeatherIcon } from "@/components/weather-icons";
import { formatDateShort, weatherLabel, weekdayLong, type ForecastResponse } from "@/lib/weather";
import { CURVE_FADE, curveDomain, curveRuns, curveY, leadSegments, segmentsPath, type CurveDomain } from "@/lib/temp-curve";

import { forecastTemperature } from "@/lib/forecast-temperature";

type ForecastDay = { iso: string; date: Date; idx: number };

/** Daily highs and lows span at least this many degrees, so calm weeks stay calm on screen. */
const DAY_MIN_SPAN = 12;

const degrees = (v: number | undefined) => (typeof v === "number" && Number.isFinite(v) ? forecastTemperature(v) : null);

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
        <div data-forecast-day-track style={{ "--day-count": Math.max(1, days.length) } as CSSProperties}>
          {days.map((day, i) => {
            const di = day.idx;
            const prob = d.precipitation_probability_max?.[di] ?? 0;
            const probLabel = prob === 0 ? "0 %" : prob < 5 ? "<5 %" : `${prob} %`;
            const precipitation = d.precipitation_sum[di];
            return (
              <div key={day.iso} data-forecast-day-column style={{ gridColumn: i + 1 }}>
              <Button type="button" variant="ghost" data-forecast-day
                ref={(el) => { if (el) dayRefs.current.set(i, el); else dayRefs.current.delete(i); }}
                aria-pressed={i === selectedIdx}
                aria-label={i === 0 ? "Heute" : i === 1 ? "Morgen" : weekdayLong(day.date)}
                onClick={() => onSelect(i)}
                className="h-auto w-full min-w-0 snap-start rounded-none border-0 text-foreground"
                aria-describedby={`forecast-day-${day.iso}`} />
                <span id={`forecast-day-${day.iso}`} className="sr-only">{weatherLabel(d.weathercode[di])}, Tiefst {degrees(lows[i]) ?? "unbekannt"}, Höchst {degrees(highs[i]) ?? "unbekannt"}, {typeof precipitation === "number" && Number.isFinite(precipitation) ? `${precipitation.toFixed(1)} mm` : "unbekannter Niederschlag"} · {probLabel}</span>
                <span data-day-band="weekday" className="text-sm font-bold">{i === 0 ? "Heute" : i === 1 ? "Morgen" : weekdayLong(day.date).slice(0, 2)}</span>
                <span data-day-band="date" className="text-[11px] font-normal text-muted-foreground">{formatDateShort(day.date)}</span>
                <span data-day-band="symbol" className="flex h-11 items-center justify-center" title={weatherLabel(d.weathercode[di])}>
                  <WeatherIcon code={d.weathercode[di]} size={40} scope="daily" precip={d.precipitation_sum[di]} precipProb={d.precipitation_probability_max?.[di]} precipHours={d.precipitation_hours?.[di]} thunderHours={d.thunderstorm_hours?.[di]} isSnow={(d.snowfall_sum?.[di] ?? 0) > 0.1} temp={d.temperature_2m_max?.[di]} sunshineRatio={(d.sunshine_duration?.[di] ?? 0) / (15 * 3600)} cloudLow={d.cloud_cover_low_mean?.[di]} cloudMid={d.cloud_cover_mid_mean?.[di]} cloudHigh={d.cloud_cover_high_mean?.[di]} />
                </span>
                {/* The curve overlay draws the values in this band; screen readers get them as text. */}
                <span data-day-band="temperature"><span className="sr-only">Tiefst {degrees(lows[i]) ?? "unbekannt"}, Höchst {degrees(highs[i]) ?? "unbekannt"}</span></span>
                <span data-day-band="precipitation" className="text-[11px] font-normal tabular-nums text-muted-foreground">{typeof precipitation === "number" && Number.isFinite(precipitation) ? `${precipitation.toFixed(1)} mm` : "– mm"} · {probLabel}</span>
              </div>
            );
          })}
          <DayTemperatureCurves highs={highs} lows={lows} />
        </div>
      </div>
    </section>
  );
}

type LineRun = { d: string; from: number; to: number };

/** Columns are one unit wide and each value sits at its column centre; every run reaches its outer column edges. */
function lineRuns(values: readonly (number | undefined)[], domain: CurveDomain): LineRun[] {
  return curveRuns(values).map((run) => ({
    d: segmentsPath(leadSegments(run.values.map((v, k) => ({ x: run.start + k + 0.5, y: curveY(v, domain) * 100 })), 0.5, 0.5)),
    from: run.start,
    to: run.start + run.values.length,
  }));
}

/** A run of the line, fading in from its first column edge and out to its last. */
function FadingLine({ run, kind, id }: { run: LineRun; kind: "high" | "low"; id: string }) {
  const fade = (0.5 * CURVE_FADE) / (run.to - run.from);
  return (
    <>
      <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={run.from} y1={0} x2={run.to} y2={0}>
        <stop data-curve-stop={kind} offset={0} stopOpacity={0} />
        <stop data-curve-stop={kind} offset={fade} stopOpacity={1} />
        <stop data-curve-stop={kind} offset={1 - fade} stopOpacity={1} />
        <stop data-curve-stop={kind} offset={1} stopOpacity={0} />
      </linearGradient>
      <path data-curve-line={kind} d={run.d} style={{ stroke: `url(#${id})` }} />
    </>
  );
}

function DayTemperatureCurves({ highs, lows }: { highs: readonly (number | undefined)[]; lows: readonly (number | undefined)[] }) {
  const count = Math.max(1, highs.length);
  const domain = useMemo(() => curveDomain([highs, lows], DAY_MIN_SPAN), [highs, lows]);
  const paths = useMemo(() => (domain ? { high: lineRuns(highs, domain), low: lineRuns(lows, domain) } : null), [highs, lows, domain]);
  const gradientId = useId();
  if (!domain || !paths) return <div data-forecast-day-curves aria-hidden="true" />;
  const marks = (values: readonly (number | undefined)[], kind: "high" | "low") => values.map((value, i) => {
    const label = degrees(value);
    if (label == null) return null;
    const at = { left: `${((i + 0.5) / count) * 100}%`, top: `${curveY(value as number, domain) * 100}%` };
    return (
      <span key={`${kind}-${i}`}>
        <span data-curve-label={kind} style={at}>{label}</span>
      </span>
    );
  });
  return (
    <div data-forecast-day-curves aria-hidden="true">
      <div data-curve-plot>
        <svg viewBox={`0 0 ${count} 100`} preserveAspectRatio="none">
          {paths.low.map((run) => <FadingLine key={`low-${run.from}`} run={run} kind="low" id={`${gradientId}-low-${run.from}`} />)}
          {paths.high.map((run) => <FadingLine key={`high-${run.from}`} run={run} kind="high" id={`${gradientId}-high-${run.from}`} />)}
        </svg>
        {marks(lows, "low")}
        {marks(highs, "high")}
      </div>
    </div>
  );
}
