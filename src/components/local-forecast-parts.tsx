import type { ReactNode } from "react";
import { Droplet, Sun, Sunrise, Sunset } from "lucide-react";
import { WindsockIcon } from "@/components/warnings/hazard-icons";
import { formatDateShort, formatTimeHHMM, weekdayLong, type ForecastResponse } from "@/lib/weather";
import { curveDomain, curveRuns, curveY, daylightMinutes, formatDaylight, monotoneSegments, segmentsPath, type CurveSegment } from "@/lib/temp-curve";

/** Hourly temperatures span at least this many degrees, so a flat night does not look like a swing. */
const HOUR_MIN_SPAN = 10;

/** Fixed labels inside the chart, independent of the horizontally scrolling hours. */
export function InlineChartScale({ values, unit }: { values: readonly number[]; unit: string }) {
  const maximum = values[0];
  if (maximum == null || maximum <= 0) return null;
  return (
    <div data-inline-chart-scale className="relative h-[48px]" aria-label={`Skala in ${unit}`}>
      {values.map((value) => (
        <span
          key={value}
          className="absolute left-1 whitespace-nowrap text-[9px] leading-none tabular-nums text-muted-foreground"
          style={{ top: `${(1 - value / maximum) * 100}%`, transform: value === 0 ? "translateY(-100%)" : value === maximum ? "none" : "translateY(-50%)" }}
        >
          {value}{value === maximum ? ` ${unit}` : ""}
        </span>
      ))}
    </div>
  );
}

export type HourCurveCell = { x0: number; width: number; y: number | null; path: string };
export type HourCurve = { cells: HourCurveCell[] };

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
  return { cells };
}

/** A column's piece of the shared curve, with its value at the data point. */
export function HourCurveCell({ cell, inset = 0, label }: { cell: HourCurveCell | undefined; inset?: number; label: string }) {
  if (!cell) return <div data-local-hour-temp data-local-hour-curve />;
  return (
    <div data-local-hour-temp data-local-hour-curve>
      <div data-curve-plot>
        <svg viewBox={`${cell.x0 + inset} 0 ${cell.width - inset} 100`} preserveAspectRatio="none" aria-hidden="true">
          {cell.path && <path data-curve-line="high" d={cell.path} />}
        </svg>
        {cell.y != null && <span data-curve-dot="high" aria-hidden="true" style={{ top: `${cell.y * 100}%` }} />}
        <span data-curve-label="high" style={{ top: `${(cell.y ?? 0.5) * 100}%` }}>{label}</span>
      </div>
    </div>
  );
}

/** Overview of the selected day between the day strip and the hours. */
export function LocalDaySummary({ forecast, dayIdx, windArrow }: {
  forecast: ForecastResponse;
  dayIdx: number;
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
          <dt><Sun aria-label="Sonnenscheindauer" className="text-[var(--wx-sun-core)]" /></dt>
          <dd>{sunH == null ? "–" : `${sunH} h`}</dd>
        </div>
        <div>
          <dt><Droplet aria-label="Niederschlag" className="fill-[var(--wx-rain)] text-[var(--wx-rain)]" /></dt>
          <dd>{typeof mm === "number" && Number.isFinite(mm) ? `${mm.toFixed(1)} mm` : "– mm"} <span className="font-normal text-muted-foreground">· {probLabel}</span></dd>
        </div>
        <div>
          <dt><WindsockIcon aria-label="Wind und Böen" /></dt>
          <dd>{windArrow}<span className="font-normal text-muted-foreground">{wind} |</span> {gust} <span className="font-normal text-muted-foreground">km/h</span></dd>
        </div>
      </dl>
      <div data-summary-daylight>
        <span><Sunrise aria-label="Sonnenaufgang" className="text-[var(--wx-sun-core)]" />{formatTimeHHMM(d.sunrise?.[i] ?? "")}</span>
        <span data-sun-span>
          <span data-daylight>{daylight == null ? "Tageslicht –" : `${formatDaylight(daylight)} Tageslicht`}</span>
        </span>
        <span>{formatTimeHHMM(d.sunset?.[i] ?? "")}<Sunset aria-label="Sonnenuntergang" className="text-[var(--wx-sun-core)]" /></span>
      </div>
    </section>
  );
}
