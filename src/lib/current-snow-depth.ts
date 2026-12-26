/** Current lying snow, never accumulated snowfall. Open-Meteo ICON-D2 uses metres. */
export type SnowDepthField = { values: number[]; gridLat: number[]; gridLon: number[]; at: string };
type HourlyDepth = { hourly_units?: { snow_depth?: string }; hourly?: { time?: string[]; snow_depth?: (number | null)[] } };
export const SNOW_DEPTH_MAX_AGE = 2 * 3_600_000;

export function depthAtNow(point: HourlyDepth, now: number): { cm: number; at: string } | null {
  if (point.hourly_units?.snow_depth !== 'm') return null;
  let result: { cm: number; at: string } | null = null;
  let latest = -Infinity;
  for (const [i, time] of (point.hourly?.time ?? []).entries()) {
    const ms = Date.parse(`${time}Z`);
    const value = point.hourly?.snow_depth?.[i];
    if (ms > now || now - ms > SNOW_DEPTH_MAX_AGE || ms <= latest || value == null || !Number.isFinite(value) || value < 0) continue;
    latest = ms;
    result = { cm: value * 100, at: new Date(ms).toISOString() };
  }
  return result;
}

export function decodeDepthField(points: HourlyDepth[], gridLat: number[], gridLon: number[], now: number): SnowDepthField {
  if (points.length !== gridLat.length * gridLon.length) throw new Error('Schneehöhenraster unvollständig.');
  const depths = points.map(p => depthAtNow(p, now));
  const at = depths.find(p => p !== null)?.at;
  if (!at) throw new Error('Aktuelle Schneehöhen nicht verfügbar.');
  // Every cell has the same valid hour; missing cells are never interpreted as snow-free.
  return { gridLat, gridLon, at, values: depths.map(p => p?.at === at ? p.cm : -1) };
}

export async function loadCurrentSnowDepth(): Promise<SnowDepthField> {
  const gridLat = Array.from({ length: 9 }, (_, i) => Number((47.15 + i * .1).toFixed(3)));
  const gridLon = Array.from({ length: 14 }, (_, i) => Number((8.25 + i * .15).toFixed(3)));
  const lat: number[] = [], lon: number[] = [];
  for (const y of gridLat) for (const x of gridLon) { lat.push(y); lon.push(x); }
  const params = new URLSearchParams({ latitude: lat.join(','), longitude: lon.join(','), hourly: 'snow_depth', models: 'icon_d2', forecast_days: '1', past_days: '1', timezone: 'GMT' });
  const response = await fetch(`https://api.open-meteo.com/v1/dwd-icon?${params}`, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error('Schneehöhen derzeit nicht verfügbar.');
  const points = await response.json() as HourlyDepth[];
  return decodeDepthField(points, gridLat, gridLon, Date.now());
}