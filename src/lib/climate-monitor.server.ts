import { SERIES_STATIONS } from './station-series.server';
import { climateReport, type ClimateDay, type ClimateNorm, type ClimateReport } from './climate-monitor';
import { zurichDay } from './station-extremes';
import normData from '@/data/climate-norm-guettingen.json';

export interface ClimateData { failed: boolean; station: { id: string; name: string } | null; stations: { id: string; name: string }[]; years: number[]; report: ClimateReport | null; norm: { station: string; source: string; from: number; to: number } | null }
const NORM: ClimateNorm = normData;
const DEFAULT_STATION = 'Amriswil';

/** Jahresbilanz einer Station aus den abgeschlossenen Zürcher Kalendertagen; der laufende Tag bleibt draussen. */
export async function loadClimate(stationId: string | undefined, year: number | undefined): Promise<ClimateData> {
  const station = SERIES_STATIONS.find(s => s.id === stationId) ?? SERIES_STATIONS.find(s => s.name === DEFAULT_STATION) ?? SERIES_STATIONS[0];
  const norm = { station: NORM.station, source: NORM.source, from: NORM.from, to: NORM.to };
  const stations = SERIES_STATIONS.map(s => ({ id: s.id, name: s.name }));
  const empty: ClimateData = { failed: true, stations, station: station ? { id: station.id, name: station.name } : null, years: [], report: null, norm };
  if (!station) return empty;
  try {
    const { supabaseAdmin: sb } = await import('@/integrations/supabase/client.server');
    const today = zurichDay(Date.now());
    const lastDay = zurichDay(Date.parse(`${today}T12:00:00Z`) - 86_400_000);
    const first = await sb.from('readings_daily').select('day').eq('station_id', station.id).order('day').limit(1);
    if (first.error) throw new Error(first.error.message);
    const firstYear = Number(String(first.data?.[0]?.day ?? '').slice(0, 4)), lastYear = Number(lastDay.slice(0, 4));
    if (!Number.isFinite(firstYear) || firstYear < 1900) return { ...empty, failed: false };
    const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => firstYear + i);
    const picked = year !== undefined && years.includes(year) ? year : lastYear;
    const from = `${picked}-01-01`, to = `${picked}-12-31` < lastDay ? `${picked}-12-31` : lastDay;
    const [daily, manual] = await Promise.all([
      sb.from('readings_daily').select('day,temp_avg,temp_min,temp_max,temp_min_at,temp_max_at,wind_max_gust,wind_max_gust_at,rain_sum').eq('station_id', station.id).gte('day', from).lte('day', to).order('day').limit(400),
      sb.from('rain_daily_overrides').select('day,rain_sum').eq('station_id', station.id).gte('day', from).lte('day', to).order('day').limit(400),
    ]);
    if (daily.error) throw new Error(daily.error.message);
    if (manual.error) throw new Error(manual.error.message);
    // Korrigierte Tagessummen der Redaktion ersetzen die Messung; ohne Messzeile zählt die Korrektur als reiner Regentag.
    const fixes = new Map((manual.data ?? []).map(o => [String(o.day).slice(0, 10), o.rain_sum]));
    const rows: ClimateDay[] = (daily.data ?? []).map(r => {
      const day = String(r.day).slice(0, 10), fixed = fixes.get(day);
      fixes.delete(day);
      return { day, tavg: r.temp_avg, tmin: r.temp_min, tmax: r.temp_max, rain: fixed ?? r.rain_sum, gust: r.wind_max_gust === null ? null : r.wind_max_gust * 3.6, tminAt: r.temp_min_at, tmaxAt: r.temp_max_at, gustAt: r.wind_max_gust_at };
    });
    for (const [day, rain] of fixes) rows.push({ day, tavg: null, tmin: null, tmax: null, rain, gust: null, tminAt: null, tmaxAt: null, gustAt: null });
    return { failed: false, stations, station: { id: station.id, name: station.name }, years, report: climateReport(rows, picked, lastDay, NORM), norm };
  } catch (error) {
    console.warn('[climate-monitor]', error instanceof Error ? error.message : error);
    return empty;
  }
}
