/** Current lying snow, never accumulated snowfall. Open-Meteo ICON-D2 uses metres. */
import { DEM_FINE, type DemGrid } from './snow-downscale';
export type SnowDepthField = { values: number[]; gridLat: number[]; gridLon: number[]; at: string; elevations?: (number | null)[] };
type HourlyDepth = { elevation?: number; hourly_units?: { snow_depth?: string }; hourly?: { time?: string[]; snow_depth?: (number | null)[] } };
export const SNOW_DEPTH_MAX_AGE = 2 * 3_600_000;

/** Same full terrain extent as fallen/forecast sums; native-model sampling, fine terrain output. */
export function snowDepthAxes() {
  const axis = (min: number, max: number, step: number) => Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => Number((min + i * step).toFixed(3)));
  return { gridLat: axis(DEM_FINE.minLat, DEM_FINE.maxLat, .1), gridLon: axis(DEM_FINE.minLon, DEM_FINE.maxLon, .15) };
}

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
  return { gridLat, gridLon, at, values: depths.map(p => p?.at === at ? p.cm : -1), elevations: points.map(p => Number.isFinite(p.elevation) ? p.elevation! : null) };
}

/** Terrain-aware interpolation of lying snow, bounded by the local model values.
 * No lapse-rate growth or present snow-line cutoff: old snow has its own history.
 * Heights select the most representative neighbouring model cell, not new snow. */
export function refineSnowDepth(field: SnowDepthField, dem: Int16Array, grid: DemGrid = DEM_FINE): SnowDepthField {
  if (dem.length !== grid.w * grid.h) throw new Error('Schneehöhen-Geländeraster unvollständig.');
  const { gridLat: ys, gridLon: xs, elevations } = field;
  if (ys.length < 2 || xs.length < 2 || !elevations || elevations.length !== field.values.length) throw new Error('Modellhöhen nicht verfügbar.');
  const axis = (a: number[]) => Array.from({ length: Math.round((a[a.length - 1]! - a[0]!) / grid.step) + 1 }, (_, i) => Math.round((a[0]! + i * grid.step) * 1000) / 1000);
  const gridLat = axis(ys), gridLon = axis(xs);
  const values = new Array<number>(gridLat.length * gridLon.length).fill(-1);
  for (const [i, la] of gridLat.entries()) {
    const fy = (la - ys[0]!) / (ys[ys.length - 1]! - ys[0]!) * (ys.length - 1);
    const y = Math.min(ys.length - 2, Math.max(0, Math.floor(fy))), ty = fy - y;
    const row = Math.round((grid.maxLat - la) / (grid.maxLat - grid.minLat) * (grid.h - 1));
    for (const [j, lo] of gridLon.entries()) {
      const col = Math.round((lo - grid.minLon) / (grid.maxLon - grid.minLon) * (grid.w - 1));
      if (row < 0 || row >= grid.h || col < 0 || col >= grid.w) continue;
      const z = dem[row * grid.w + col];
      if (z == null || z < -500) continue;
      const fx = (lo - xs[0]!) / (xs[xs.length - 1]! - xs[0]!) * (xs.length - 1);
      const x = Math.min(xs.length - 2, Math.max(0, Math.floor(fx))), tx = fx - x;
      const indices = [y * xs.length + x, y * xs.length + x + 1, (y + 1) * xs.length + x, (y + 1) * xs.length + x + 1];
      const spatial = [(1 - tx) * (1 - ty), tx * (1 - ty), (1 - tx) * ty, tx * ty];
      // Missing corners remain missing, just like the forecast surface.
      if (indices.some(k => !(field.values[k]! >= 0) || elevations[k] == null || !Number.isFinite(elevations[k]))) continue;
      const distances = indices.map(k => Math.pow((z - elevations[k]!) / 200, 2) / 2);
      const nearest = Math.min(...distances.filter((_, n) => spatial[n]! > 0));
      let sum = 0, weight = 0;
      indices.forEach((k, n) => {
        const w = spatial[n]! * Math.exp(-(distances[n]! - nearest));
        sum += w * field.values[k]!; weight += w;
      });
      if (weight > 0) values[i * gridLon.length + j] = Math.round(sum / weight * 10) / 10;
    }
  }
  return { gridLat, gridLon, values, at: field.at };
}

export async function loadCurrentSnowDepth(): Promise<SnowDepthField> {
  const { gridLat, gridLon } = snowDepthAxes();
  const lat: number[] = [], lon: number[] = [];
  for (const y of gridLat) for (const x of gridLon) { lat.push(y); lon.push(x); }
  const [batches, dem] = await Promise.all([
    (async () => {
      const batches: HourlyDepth[][] = [];
      let next = 0;
      await Promise.all(Array.from({ length: 3 }, async () => {
        while (next < Math.ceil(lat.length / 96)) {
          const i = next++;
          const ys = lat.slice(i * 96, (i + 1) * 96), xs = lon.slice(i * 96, (i + 1) * 96);
          const params = new URLSearchParams({ latitude: ys.join(','), longitude: xs.join(','), elevation: ys.map(() => 'nan').join(','), hourly: 'snow_depth', models: 'icon_d2', forecast_days: '1', past_days: '1', timezone: 'GMT' });
          const response = await fetch(`https://api.open-meteo.com/v1/dwd-icon?${params}`, { signal: AbortSignal.timeout(20_000) });
          if (!response.ok) throw new Error('Schneehöhen derzeit nicht verfügbar.');
          batches[i] = await response.json() as HourlyDepth[];
        }
      }));
      return batches;
    })(),
    fetch('/terrain-elev-840x400.bin').then(async terrain => {
      if (!terrain.ok) throw new Error('Schneehöhen-Gelände derzeit nicht verfügbar.');
      return new Int16Array(await terrain.arrayBuffer());
    }),
  ]);
  return refineSnowDepth(decodeDepthField(batches.flat(), gridLat, gridLon, Date.now()), dem);
}