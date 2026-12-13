import { analyseColumn } from './snowcast';
import type { SectionHour } from './snowcast-data';
import { applyObserved, type ObservedStation } from './snowcast-observed';
import { autoTop, forecastFromNow } from './snowcast-view';

/** Same measured adjustment and current-time interpolation as the full profile. */
export function snowcastStill(hours: SectionHour[], stations: ObservedStation[], now: number) {
  const start = hours[0], end = hours.at(-1);
  if (!start || !end || now < new Date(start.time).getTime() || now > new Date(end.time).getTime()) return null;
  const hour = forecastFromNow(applyObserved(hours, stations, now).hours, now)[0];
  if (!hour || hour.columns.length < 2) return null;
  const analyses = hour.columns.map(c => analyseColumn(c.levels, c.ground));
  const lines = analyses.map(a => a.snowLine).filter((z): z is number => z != null);
  if (!lines.length) return null;
  const top = autoTop(Math.max(...hour.columns.map(c => c.ground)), Math.max(...lines));
  return { hour, analyses, top };
}