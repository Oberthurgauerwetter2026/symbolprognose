/** Verläufe und Periodensummen der regionalen Stationen aus der eigenen, geprüften Messdatenbank. */
import { OWN_STATIONS } from "./own-stations.server";
import { EXTREME_REFERENCE_STATIONS, zurichDay } from "./station-extremes";
import { clampSumRange, resolveWindow, seriesPoint, summarise, type DailySumRow, type RainOverride, type SeriesPoint, type SeriesRange, type SeriesWindow, type StationSum, type SumStationDef } from "./station-series";

const PAGE = 1000;
export const SERIES_STATIONS: SumStationDef[] = [
  ...OWN_STATIONS.map((s) => ({ id: s.id, name: s.name, lat: s.lat, lon: s.lon, source: "own" as const })),
  ...EXTREME_REFERENCE_STATIONS.map((s) => ({ ...s, source: "meteoswiss" as const })),
];

const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin;
type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
/** Die Datenbank liefert höchstens 1000 Zeilen pro Abruf; darum seitenweise mit fester Sortierung. */
async function readPages<T>(page: (from: number, to: number) => Page<T>, maxPages: number): Promise<T[]> {
  const all: T[] = [];
  for (let at = 0; at < maxPages; at++) {
    const { data, error } = await page(at * PAGE, at * PAGE + PAGE - 1);
    if (error) throw new Error(error.message);
    all.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  return all;
}

/** Manuelle Tagessummen: übernommene aus dem Weather Hub und eigene der Redaktion, je Station und Tag genau eine. */
async function overridesFor(ids: string[], from: string, to: string): Promise<RainOverride[]> {
  const sb = await admin();
  return readPages<RainOverride>((a, b) => sb.from("rain_daily_overrides").select("station_id,day,rain_sum").in("station_id", ids).gte("day", from).lte("day", to).order("station_id").order("day").range(a, b), 12);
}

export interface SeriesResult { stationId: string; window: SeriesWindow; points: SeriesPoint[]; failed: boolean }
export async function loadSeries(input: { stationId: string; range: SeriesRange; anchor?: string | undefined; from?: string | undefined; to?: string | undefined }): Promise<SeriesResult> {
  const window = resolveWindow(input.range, zurichDay(Date.now()), input.anchor, input.from, input.to);
  const empty = { stationId: input.stationId, window, points: [] as SeriesPoint[] };
  if (!SERIES_STATIONS.some((s) => s.id === input.stationId)) return { ...empty, failed: true };
  const id = input.stationId, from = new Date(window.from).toISOString(), to = new Date(window.to).toISOString();
  try {
    const sb = await admin();
    let rows: Record<string, unknown>[];
    if (window.resolution === "raw") rows = await readPages((a, b) => sb.from("readings").select("measured_at,temperature,dew_point,humidity,pressure,rain_inc,wind_speed,wind_gust,wind_dir").eq("station_id", id).gte("measured_at", from).lt("measured_at", to).order("measured_at").range(a, b), 4);
    else if (window.resolution === "hourly") rows = await readPages((a, b) => sb.from("readings_hourly").select("hour_start,temp_avg,temp_min,temp_max,dew_point_avg,humidity_avg,pressure_avg,wind_avg,wind_max_gust,wind_dir_avg,rain_sum").eq("station_id", id).gte("hour_start", from).lt("hour_start", to).order("hour_start").range(a, b), 3);
    else {
      const [daily, manual] = await Promise.all([
        readPages<Record<string, unknown>>((a, b) => sb.from("readings_daily").select("day,temp_avg,temp_min,temp_max,dew_point_avg,humidity_avg,pressure_avg,wind_avg,wind_max_gust,wind_dir_avg,rain_sum").eq("station_id", id).gte("day", window.fromDay).lte("day", window.toDay).order("day").range(a, b), 3),
        overridesFor([id], window.fromDay, window.toDay),
      ]);
      const fixed = new Map(manual.map((o) => [String(o.day).slice(0, 10), o.rain_sum]));
      rows = daily.map((row) => { const day = String(row["day"]).slice(0, 10); return fixed.has(day) ? { ...row, rain_sum: fixed.get(day) } : row; });
    }
    return { ...empty, points: rows.flatMap((row) => seriesPoint(window.resolution, row) ?? []), failed: false };
  } catch (error) {
    console.warn("[station-series]", error instanceof Error ? error.message : error);
    return { ...empty, failed: true };
  }
}

export interface SumsResult { from: string; to: string; stations: StationSum[]; failed: boolean }
export async function loadSums(input: { from: string; to: string }): Promise<SumsResult> {
  const { from, to } = clampSumRange(input.from, input.to);
  const ids = SERIES_STATIONS.map((s) => s.id);
  try {
    const sb = await admin();
    const [rows, manual] = await Promise.all([
      readPages<DailySumRow>((a, b) => sb.from("readings_daily").select("station_id,day,rain_sum,temp_avg,temp_min,temp_max,wind_max_gust").in("station_id", ids).gte("day", from).lte("day", to).order("station_id").order("day").range(a, b), 12),
      overridesFor(ids, from, to),
    ]);
    return { from, to, stations: summarise(SERIES_STATIONS, rows, manual), failed: false };
  } catch (error) {
    console.warn("[station-sums]", error instanceof Error ? error.message : error);
    return { from, to, stations: [], failed: true };
  }
}
