/** Pure record and calendar-day statistics; never combine station temperatures. */
export type RecordMetric = 'max' | 'min' | 'gust' | 'rain' | 'pressureMin' | 'pressureMax';
export interface RecordValue { value: number; stationId: string; at: string }
export interface RecordDay { station_id: string; day: string; temp_min: number | null; temp_max: number | null; wind_max_gust: number | null; rain_sum: number | null; temp_min_at?: string | null; temp_max_at?: string | null; wind_max_gust_at?: string | null }
export interface ClimateYear { stationId: string; year: number; days: number; summer: number; hot: number; frost: number; ice: number; tropical: number }
export interface RecordsData { records: Partial<Record<RecordMetric, RecordValue>>; years: ClimateYear[]; from: string | null; to: string | null }
export function recordSummary(rows: RecordDay[], overrides: { station_id: string; day: string; rain_sum: number }[]): RecordsData {
  const records: RecordsData['records'] = {}, years = new Map<string, ClimateYear>();
  let from: string | null = null, to: string | null = null;
  const put = (metric: RecordMetric, value: number | null, stationId: string, at: string) => {
    if (value === null || !Number.isFinite(value) || ((metric === 'rain' || metric === 'gust') && value < 0)) return;
    const prev = records[metric], lower = metric === 'min' || metric === 'pressureMin';
    if (!prev || (lower ? value < prev.value : value > prev.value) || (value === prev.value && at < prev.at)) records[metric] = { value, stationId, at };
  };
  const fixes = new Map(overrides.map(o => [`${o.station_id}/${o.day}`, o.rain_sum]));
  for (const r of rows) {
    if (from === null || r.day < from) from = r.day;
    if (to === null || r.day > to) to = r.day;
    put('max', r.temp_max, r.station_id, r.temp_max_at ?? r.day);
    put('min', r.temp_min, r.station_id, r.temp_min_at ?? r.day);
    put('gust', r.wind_max_gust === null ? null : r.wind_max_gust * 3.6, r.station_id, r.wind_max_gust_at ?? r.day);
    put('rain', fixes.get(`${r.station_id}/${r.day}`) ?? r.rain_sum, r.station_id, r.day);
    const year = Number(r.day.slice(0, 4)), key = `${r.station_id}/${year}`;
    const y = years.get(key) ?? { stationId: r.station_id, year, days: 0, summer: 0, hot: 0, frost: 0, ice: 0, tropical: 0 };
    if (r.temp_min !== null && r.temp_max !== null && Number.isFinite(r.temp_min) && Number.isFinite(r.temp_max)) {
      y.days++; if (r.temp_max >= 25) y.summer++; if (r.temp_max >= 30) y.hot++; if (r.temp_min < 0) y.frost++; if (r.temp_max < 0) y.ice++; if (r.temp_min >= 20) y.tropical++;
    }
    years.set(key, y);
  }
  for (const o of overrides) put('rain', o.rain_sum, o.station_id, o.day);
  return { records, years: [...years.values()].sort((a, b) => b.year - a.year || a.stationId.localeCompare(b.stationId)), from, to };
}
