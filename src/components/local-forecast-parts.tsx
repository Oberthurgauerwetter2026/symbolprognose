import type { ReactNode } from "react";
import { Droplet, Sun, Sunrise, Sunset } from "lucide-react";
import { WindsockIcon } from "@/components/warnings/hazard-icons";
import { formatDateShort, formatTimeHHMM, weekdayLong, type ForecastResponse } from "@/lib/weather";
import { curveDomain, curveRuns, curveY, daylightMinutes, daylightProgress, formatDaylight, monotoneSegments, segmentsPath, zeroLineY, type CurveSegment } from "@/lib/temp-curve";

/** Hourly temperatures span at least this many degrees, so a flat night does not look like a swing. */
const HOUR_MIN_SPAN = 10;

export type HourCurveCell = { x0: number; width: number; y: number | null; path: string };
export type HourCurve = { cells: HourCurveCell[]; zero: number | null };

/** One curve across all hour columns; every column draws only its own stretch of it. */
export function buildHourCurve(temps: readonly (number | null | undefined)[], widths: readonly number[]): HourCurve {
  const domain = curveDomain([temps], HOUR_MIN_SPAN);
  let x = 0;
  const starts = widths.map((w) => { const x0 = x; x += w; return x0; });
  const into = new Map<number, CurveSegment>();
  const outOf = new Map<number, CurveSegment>();
  if (domain) {
    for (const run of curveRuns(temps)) {
      const points = run.values.map((v, k) => ({ x: (starts[run.start + k] ?? 0) + (widths[run.start + k] ?? 0) / 2, y: curveY(v, domain) * 100 }));
      monotoneSegments(points).forEach((segment, k) => {
        outOf.set(run.start + k, segment);
        into.set(run.start + k + 1, segment);
      });
    }
  }
  const cells = widths.map((width, i) => {
    const value = temps[i];
    const segments = [into.get(i), outOf.get(i)].filter((g): g is CurveSegment => !!g);
    return {
      x0: starts[i] ?? 0,
      width,
      y: domain && typeof value === "number" && Number.isFinite(value) ? curveY(value, domain) : null,
      path: segmentsPath(segments),
    };
  });
  return { cells, zero: zeroLineY(domain) };
}

/** A column's piece of the shared curve, with its value at the data point. */
export function HourCurveCell({ cell, zero, inset = 0, label }: { cell: HourCurveCell | undefined; zero: number | null; inset?: number; label: string }) {
  if (!cell) return <div data-local-hour-temp data-local-hour-curve />;
  return (
    <div data-local-hour-temp data-local-hour-curve>
      <div data-curve-plot>
        <svg viewBox={`${cell.x0 + inset} 0 ${cell.width - inset} 100`} preserveAspectRatio="none" aria-hidden="true">
          {zero != null && <line data-curve-zero x1={cell.x0} x2={cell.x0 + cell.width} y1={zero * 100} y2={zero * 100} />}
          {cell.path && <path data-curve-line="high" d={cell.path} />}
        </svg>
        {cell.y != null && <span data-curve-dot="high" aria-hidden="true" style={{ top: `${cell.y * 100}%` }} />}
        <span data-curve-label="high" style={{ top: `${(cell.y ?? 0.5) * 100}%` }}>{label}</span>
      </div>
    </div>
  );
}

/** Sunrise to sunset as a low arc; the sun marks the current moment on today's arc only. */
function SunArc({ progress }: { progress: number | null }) {
  // Quadratic arc in a 200×40 box from (4,38) over the control point (100,-30) to (196,38).
  const sun = progress == null ? null : {
    left: `${((4 + 192 * progress) / 200) * 100}%`,
    top: `${(((1 - progress) ** 2 * 38 + 2 * (1 - progress) * progress * -30 + progress ** 2 * 38) / 40) * 100}%`,
  };
  return (
    <span data-sun-arc aria-hidden="true">
      <svg viewBox="0 0 200 40" preserveAspectRatio="none">
        <line x1="0" x2="200" y1="38" y2="38" data-sun-horizon />
        <path d="M4 38Q100 -30 196 38" />
      </svg>
      {sun && <span data-sun-now style={sun} />}
    </span>
  );
}

/** Overview of the selected day between the day strip and the hours. */
export function LocalDaySummary({ forecast, dayIdx, now, windArrow }: {
  forecast: ForecastResponse;
  dayIdx: number;
  now: Date;
  windArrow: ReactNode;
}) {
  const d = forecast.daily;
  const i = dayIdx;
  const iso = d.time[i];
  if (!iso) return null;
  const date = new Date(`${iso}T12:00:00`);
  const sunRaw = d.sunshine_duration?.[i];
  const sunH = sunRaw == null || !Number.isFinite(sunRaw) ? null : Math.round(sunRaw / 3600);
  const wind = Math.round(d.windspeed_10m_max?.[i] ?? 0);
  const rawGust = d.windgusts_10m_max?.[i] ?? 0;
  const gust = Math.round(rawGust > 0 ? rawGust : wind > 0 ? wind * 1.4 : 0);
  const mm = d.precipitation_sum?.[i];
  const prob = d.precipitation_probability_max?.[i] ?? 0;
  const probLabel = prob === 0 ? "0 %" : prob < 5 ? "<5 %" : `${prob} %`;
  const daylight = daylightMinutes(d.sunrise?.[i], d.sunset?.[i]);
  return (
    <section data-local-day-summary className="rounded-md border border-border bg-card text-foreground">
      <h3 className="font-[family-name:var(--font-display)] font-bold">
        {weekdayLong(date)} <span className="font-normal text-muted-foreground">{formatDateShort(date)}</span>
      </h3>
      <dl data-summary-metrics>
        <div>
          <dt><Sun aria-hidden="true" className="text-[var(--wx-sun-core)]" /><span>Sonne</span></dt>
          <dd>{sunH == null ? "–" : `${sunH} h`}</dd>
        </div>
        <div>
          <dt><Droplet aria-hidden="true" className="fill-[var(--wx-rain)] text-[var(--wx-rain)]" /><span>Niederschlag</span></dt>
          <dd>{typeof mm === "number" && Number.isFinite(mm) ? `${mm.toFixed(1)} mm` : "– mm"} <span className="font-normal text-muted-foreground">· {probLabel}</span></dd>
        </div>
        <div>
          <dt><WindsockIcon aria-hidden="true" /><span>Wind | Böen km/h</span></dt>
          <dd>{windArrow}<span className="font-normal text-muted-foreground">{wind} |</span> {gust}</dd>
        </div>
      </dl>
      <div data-summary-daylight>
        <span><Sunrise aria-label="Sonnenaufgang" className="text-[var(--wx-sun-core)]" />{formatTimeHHMM(d.sunrise?.[i] ?? "")}</span>
        <span data-sun-span>
          <SunArc progress={daylightProgress(d.sunrise?.[i], d.sunset?.[i], now.getTime())} />
          <span data-daylight>{daylight == null ? "Tageslicht –" : `${formatDaylight(daylight)} Tageslicht`}</span>
        </span>
        <span>{formatTimeHHMM(d.sunset?.[i] ?? "")}<Sunset aria-label="Sonnenuntergang" className="text-[var(--wx-sun-core)]" /></span>
      </div>
    </section>
  );
}
