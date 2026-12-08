import { SERIES_STATIONS } from './station-series.server';
import { recordSummary, type RecordDay, type RecordsData } from './station-records';
import { zurichDay } from './station-extremes';

/** Narrow public result from the private sensor archive; no station secrets or raw rows leave here. */
export async function loadRecords(stationId?: string): Promise<RecordsData & { failed: boolean }> {
  const empty = { records: {}, years: [], from: null, to: null, failed: true };
  const ids = SERIES_STATIONS.filter(s => !stationId || s.id === stationId).map(s => s.id);
  if (!ids.length) return empty;
  try {
    const { supabaseAdmin: sb } = await import('@/integrations/supabase/client.server');
    const today = zurichDay(Date.now());
    const histories = await Promise.all(ids.map(async id => {
      const rows: RecordDay[] = [];
      for (let page = 0; page < 100; page++) {
        const { data, error } = await sb.from('readings_daily').select('station_id,day,temp_min,temp_max,temp_min_at,temp_max_at,wind_max_gust,wind_max_gust_at,rain_sum').eq('station_id', id).lt('day', today).order('day').range(page * 1000, page * 1000 + 999);
        if (error) throw new Error(error.message);
        rows.push(...(data ?? []));
        if ((data ?? []).length < 1000) return rows;
      }
      throw new Error('History exceeds safe page limit');
    }));
    const { data: overrides, error } = await sb.from('rain_daily_overrides').select('station_id,day,rain_sum').in('station_id', ids).lt('day', today).order('station_id').order('day').limit(1000);
    if (error) throw new Error(error.message);
    if ((overrides ?? []).length === 1000) throw new Error('Override page limit');
    const result = recordSummary(histories.flat(), overrides ?? []);
    await Promise.all((['pressureMin', 'pressureMax'] as const).map(async metric => {
      const candidates = await Promise.all(ids.map(async id => {
        const { data, error: pressureError } = await sb.from('readings').select('station_id,measured_at,pressure').eq('station_id', id).not('pressure', 'is', null).order('pressure', { ascending: metric === 'pressureMin' }).order('measured_at', { ascending: metric === 'pressureMin' }).limit(1);
        if (pressureError) throw new Error(pressureError.message);
        return data?.[0];
      }));
      for (const row of candidates) {
        if (!row || typeof row.pressure !== 'number') continue;
        const prev = result.records[metric];
        if (!prev || (metric === 'pressureMin' ? row.pressure < prev.value : row.pressure > prev.value)) result.records[metric] = { value: row.pressure, stationId: row.station_id, at: row.measured_at };
      }
    }));
    return { ...result, failed: false };
  } catch (error) {
    console.warn('[station-records]', error instanceof Error ? error.message : error);
    return empty;
  }
}
