import { useEffect, useRef, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { WeatherIcon } from "@/components/weather-icons";
import { formatDateShort, weatherLabel, weekdayLong, type ForecastResponse } from "@/lib/weather";

type ForecastDay = { iso: string; date: Date; idx: number };

/** One shared coordinate space with aligned day bands, also suitable for a future cross-day curve. */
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

  return (
    <section data-forecast-days className="min-w-0 overflow-hidden rounded-md border border-border bg-card">
      <div ref={scrollerRef} role="group" aria-label="Prognosetag"
        className="no-scrollbar overflow-x-auto overscroll-x-contain snap-x snap-proximity">
        <div data-forecast-day-track style={{ "--day-count": Math.max(1, days.length), "--selected-day": selectedIdx } as CSSProperties}>
          {days.map((day, i) => {
            const di = day.idx;
            const prob = d.precipitation_probability_max?.[di] ?? 0;
            const probLabel = prob === 0 ? "0 %" : prob < 5 ? "<5 %" : `${prob} %`;
            return (
              <Button key={day.iso} type="button" variant="ghost" data-forecast-day
                ref={(el) => { if (el) dayRefs.current.set(i, el); else dayRefs.current.delete(i); }}
                aria-pressed={i === selectedIdx}
                aria-label={i === 0 ? "Heute" : i === 1 ? "Morgen" : weekdayLong(day.date)}
                onClick={() => onSelect(i)}
                className="h-auto min-h-40 w-full min-w-0 snap-start rounded-none border-0 px-2 py-2.5 text-foreground [&_svg]:size-auto">
                <span data-day-band="weekday" className="text-sm font-bold">{i === 0 ? "Heute" : i === 1 ? "Morgen" : weekdayLong(day.date).slice(0, 2)}</span>
                <span data-day-band="date" className="text-[11px] font-normal text-muted-foreground">{formatDateShort(day.date)}</span>
                <span data-day-band="symbol" className="flex h-10 items-center justify-center" title={weatherLabel(d.weathercode[di])}>
                  <WeatherIcon code={d.weathercode[di]} size={36} scope="daily" precip={d.precipitation_sum[di]} precipProb={d.precipitation_probability_max?.[di]} precipHours={d.precipitation_hours?.[di]} thunderHours={d.thunderstorm_hours?.[di]} isSnow={(d.snowfall_sum?.[di] ?? 0) > 0.1} temp={d.temperature_2m_max?.[di]} sunshineRatio={(d.sunshine_duration?.[di] ?? 0) / (15 * 3600)} cloudLow={d.cloud_cover_low_mean?.[di]} cloudMid={d.cloud_cover_mid_mean?.[di]} cloudHigh={d.cloud_cover_high_mean?.[di]} />
                </span>
                <span data-day-band="temperature" className="flex justify-center gap-1.5 text-sm tabular-nums"><span className="font-normal text-muted-foreground">{Number.isFinite(d.temperature_2m_min[di]) ? `${Math.round(d.temperature_2m_min[di])}°` : "–"}</span><span className="font-bold">{Number.isFinite(d.temperature_2m_max[di]) ? `${Math.round(d.temperature_2m_max[di])}°` : "–"}</span></span>
                <span data-day-band="precipitation" className="text-[11px] font-normal tabular-nums text-muted-foreground">{Number.isFinite(d.precipitation_sum[di]) ? `${d.precipitation_sum[di].toFixed(1)} mm` : "– mm"} · {probLabel}</span>
              </Button>
            );
          })}
          <div data-forecast-day-indicator aria-hidden="true" />
        </div>
      </div>
    </section>
  );
}