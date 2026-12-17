import { SERIES_STATIONS } from './station-series.server';
import { climateReport, stationNorm, type ClimateDay, type ClimateNorm, type ClimateReport, type TempNorm } from './climate-monitor';
import { regionBalance, stationBalance, stationMonthBalance, type RegionBalance, type StationBalance } from './climate-region';
import { zurichDay } from './station-extremes';
import normData from '@/data/climate-norm-guettingen.json';

export interface ClimateData { failed: boolean; station: { id: string; name: string } | null; stations: { id: string; name: string }[]; years: number[]; report: ClimateReport | null; norm: { station: string; source: string; from: number; to: number; /** Temperatur mit der standortbezogenen Rasternorm verglichen. */ localTemp: boolean; /** Niederschlag mit der standortbezogenen Rasternorm verglichen. */ localRain: boolean } | null }
const NORM: ClimateNorm = normData;
const DEFAULT_STATION = 'Amriswil';

export interface ClimateRegionMonth {
  month: number; finished: boolean; through: string | null;
  stations: StationBalance[]; missing: { id: string; name: string; lat: number; lon: number }[]; region: RegionBalance;
}
export interface ClimateRegionData { failed: boolean; year: number | null; years: number[]; running: boolean; through: string | null; stations: StationBalance[]; /** Stationen ohne jeden Messwert im gewählten Jahr. */ missing: { id: string; name: string; lat: number; lon: number }[]; region: RegionBalance | null; /** Alle zwölf Monate aus derselben Messabfrage; die Kartenwahl benötigt keinen erneuten Datenlauf. */ months: ClimateRegionMonth[]; norm: ClimateData['norm'] }
type Admin = (typeof import('@/integrations/supabase/client.server'))['supabaseAdmin'];
const normInfo = (localTemp = false, localRain = false) => ({ station: NORM.station, source: NORM.source, from: NORM.from, to: NORM.to, localTemp, localRain });
/** Standortbezogene Temperatur- und Niederschlagsnormen (MeteoSchweiz-Raster) je Station; fehlt ein Wert, bleibt die Grösse ohne Einordnung. */
async function tempNorms(sb: Admin, ids: string[]): Promise<Map<string, TempNorm>> {
  const { data, error } = await sb.from('station_temperature_norms').select('station_id,months,year,rain_months').in('station_id', ids);
  if (error) throw new Error(error.message);
  return new Map((data ?? []).map(r => [r.station_id, { months: r.months, year: r.year, rainMonths: r.rain_months }]));
}
/** Letzter abgeschlossener Zürcher Kalendertag; der laufende Tag bleibt draussen. */
const lastCompleteDay = () => zurichDay(Date.parse(`${zurichDay(Date.now())}T12:00:00Z`) - 86_400_000);
const yearSpan = (year: number, lastDay: string) => ({ from: `${year}-01-01`, to: `${year}-12-31` < lastDay ? `${year}-12-31` : lastDay });

/** Tageswerte einer Station; korrigierte Tagessummen der Redaktion ersetzen die Messung, ohne Messzeile zählt die Korrektur als reiner Regentag. */
async function stationDays(sb: Admin, id: string, from: string, to: string): Promise<ClimateDay[]> {
  const [daily, manual] = await Promise.all([
    sb.from('readings_daily').select('day,temp_avg,temp_min,temp_max,temp_min_at,temp_max_at,wind_max_gust,wind_max_gust_at,rain_sum').eq('station_id', id).gte('day', from).lte('day', to).order('day').limit(400),
    sb.from('rain_daily_overrides').select('day,rain_sum').eq('station_id', id).gte('day', from).lte('day', to).order('day').limit(400),
  ]);
  if (daily.error) throw new Error(daily.error.message);
  if (manual.error) throw new Error(manual.error.message);
  const fixes = new Map((manual.data ?? []).map(o => [String(o.day).slice(0, 10), o.rain_sum]));
  const rows: ClimateDay[] = (daily.data ?? []).map(r => {
    const day = String(r.day).slice(0, 10), fixed = fixes.get(day);
    fixes.delete(day);
    return { day, tavg: r.temp_avg, tmin: r.temp_min, tmax: r.temp_max, rain: fixed ?? r.rain_sum, gust: r.wind_max_gust === null ? null : r.wind_max_gust * 3.6, tminAt: r.temp_min_at, tmaxAt: r.temp_max_at, gustAt: r.wind_max_gust_at };
  });
  for (const [day, rain] of fixes) rows.push({ day, tavg: null, tmin: null, tmax: null, rain, gust: null, tminAt: null, tmaxAt: null, gustAt: null });
  return rows;
}

/** Jahresbilanz einer Station. Das Jahr folgt der Regionsübersicht: ohne Werte bleibt die Bilanz leer statt auf ein anderes Jahr zu springen. */
export async function loadClimate(stationId: string | undefined, year: number | undefined): Promise<ClimateData> {
  const station = SERIES_STATIONS.find(s => s.id === stationId) ?? SERIES_STATIONS.find(s => s.name === DEFAULT_STATION) ?? SERIES_STATIONS[0];
  const norm = normInfo();
  const stations = SERIES_STATIONS.map(s => ({ id: s.id, name: s.name }));
  const empty: ClimateData = { failed: true, stations, station: station ? { id: station.id, name: station.name } : null, years: [], report: null, norm };
  if (!station) return empty;
  try {
    const { supabaseAdmin: sb } = await import('@/integrations/supabase/client.server');
    const lastDay = lastCompleteDay();
    const first = await sb.from('readings_daily').select('day').eq('station_id', station.id).order('day').limit(1);
    if (first.error) throw new Error(first.error.message);
    const firstYear = Number(String(first.data?.[0]?.day ?? '').slice(0, 4)), lastYear = Number(lastDay.slice(0, 4));
    const years = Number.isFinite(firstYear) && firstYear >= 1900 ? Array.from({ length: lastYear - firstYear + 1 }, (_, i) => firstYear + i) : [];
    const picked = year !== undefined && year >= 1900 && year <= lastYear ? year : lastYear;
    const { from, to } = yearSpan(picked, lastDay);
    const [rows, temps] = await Promise.all([stationDays(sb, station.id, from, to), tempNorms(sb, [station.id])]);
    const own = temps.get(station.id) ?? null;
    return { failed: false, stations, station: { id: station.id, name: station.name }, years, report: climateReport(rows, picked, lastDay, stationNorm(NORM, own)), norm: normInfo(own !== null, (own?.rainMonths ?? null) !== null) };
  } catch (error) {
    console.warn('[climate-monitor]', error instanceof Error ? error.message : error);
    return empty;
  }
}

/** Regionsübersicht eines Jahres: jede Station einzeln bilanziert, die Region als mittlere Station; Tageswerte werden nie gemischt. */
export async function loadClimateRegion(year: number | undefined): Promise<ClimateRegionData> {
  const norm = normInfo();
  const empty: ClimateRegionData = { failed: true, year: null, years: [], running: false, through: null, stations: [], missing: [], region: null, months: [], norm };
  try {
    const { supabaseAdmin: sb } = await import('@/integrations/supabase/client.server');
    const lastDay = lastCompleteDay(), lastYear = Number(lastDay.slice(0, 4));
    const first = await sb.from('readings_daily').select('day').in('station_id', SERIES_STATIONS.map(s => s.id)).order('day').limit(1);
    if (first.error) throw new Error(first.error.message);
    const firstYear = Number(String(first.data?.[0]?.day ?? '').slice(0, 4));
    if (!Number.isFinite(firstYear) || firstYear < 1900) return { ...empty, failed: false };
    const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => firstYear + i);
    const picked = year !== undefined && years.includes(year) ? year : lastYear;
    const { from, to } = yearSpan(picked, lastDay);
    const temps = await tempNorms(sb, SERIES_STATIONS.map(s => s.id));
    const reports = await Promise.all(SERIES_STATIONS.map(async s => ({ s, r: climateReport(await stationDays(sb, s.id, from, to), picked, lastDay, stationNorm(NORM, temps.get(s.id) ?? null)) })));
    const withData = reports.filter(x => x.r.tempDays > 0 || x.r.rainDays > 0);
    const stations = withData.map(x => stationBalance(x.s, x.r));
    const missing = reports.filter(x => !withData.includes(x)).map(x => ({ id: x.s.id, name: x.s.name, lat: x.s.lat, lon: x.s.lon }));
    const through = withData.reduce<string | null>((max, x) => x.r.through && (!max || x.r.through > max) ? x.r.through : max, null);
    const months = Array.from({ length: 12 }, (_, month) => {
      const balances = reports.map(x => ({ s: x.s, b: stationMonthBalance(x.s, x.r, month, lastDay), m: x.r.months.find(v => v.month === month) }));
      const present = balances.filter(x => x.b.meanTemp !== null || x.b.rainSum !== null);
      const end = new Date(Date.UTC(picked, month + 1, 0)).toISOString().slice(0, 10);
      return {
        month, finished: end <= lastDay,
        through: present.reduce<string | null>((max, x) => x.m?.through && (!max || x.m.through > max) ? x.m.through : max, null),
        stations: present.map(x => x.b),
        missing: balances.filter(x => !present.includes(x)).map(x => ({ id: x.s.id, name: x.s.name, lat: x.s.lat, lon: x.s.lon })),
        region: regionBalance(present.map(x => x.b)),
      };
    });
    return { failed: false, year: picked, years, running: reports[0]?.r.running ?? false, through, stations, missing, region: regionBalance(stations), months, norm: normInfo(temps.size > 0, [...temps.values()].some(t => (t.rainMonths ?? null) !== null)) };
  } catch (error) {
    console.warn('[climate-region]', error instanceof Error ? error.message : error);
    return empty;
  }
}
