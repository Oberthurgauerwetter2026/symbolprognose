import { useMeasuredColumn } from '@/components/use-measured-column';
import { hourColumn } from '@/lib/hourly-phase';
import { measuredHours, needsMeasuredHours } from '@/lib/measured-hourly';
import type { ForecastResponse } from '@/lib/weather';

/** Shared by the home preview and app detail; embeds explicitly disable measurement queries. */
export function useMeasuredHourly(data: ForecastResponse | undefined, location: { lat: number; lon: number } | null, now: Date, enabled = true) {
  const wintry = enabled && needsMeasuredHours(data, now);
  const { stations, model } = useMeasuredColumn(location, wintry);
  const timeline = model.data?.timeline ?? [];
  const start = Math.floor(now.getTime() / 3_600_000) * 3_600_000;
  const layers = timeline.find(entry => entry.t === start)?.layers ?? null;
  const column = wintry && location && stations.data && !model.isPending
    ? hourColumn({ ...location, now: now.getTime(), stations: stations.data.stations, model: layers, elevation: model.data?.elevation ?? null })
    : null;
  return measuredHours(data, now, column, timeline);
}