import type { StationExtreme } from './station-extremes';

export const GUST_PAST_HOURS = [12, 24, 48, 72] as const;
export type GustPastHours = typeof GUST_PAST_HOURS[number];
export function parseGustPastHours(raw: unknown): GustPastHours | undefined {
  return GUST_PAST_HOURS.find(h => String(h) === String(raw));
}
export function gustWindow(now: number, hours: GustPastHours) {
  return { from: new Date(now - hours * 3_600_000).toISOString(), to: new Date(now).toISOString() };
}
export const pastGustLabel = (hours: GustPastHours) => `Stärkste Böen vergangene ${hours} h`;
/** Already selected maximum of measured gusts in m/s; absence is never zero. */
export function measuredGust(station: Pick<StationExtreme, 'id' | 'name' | 'lat' | 'lon'>, row: { wind_gust: number | null; measured_at: string } | undefined): StationExtreme {
  const v = row?.wind_gust;
  return { ...station, min: null, max: null, gust: typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v * 3.6 : null };
}