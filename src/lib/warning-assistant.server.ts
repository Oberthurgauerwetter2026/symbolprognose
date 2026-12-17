import { SERIES_STATIONS } from './station-series.server';
import type { AssistReading } from './warning-assistant';
export async function readWarningContext() {
  const { supabaseAdmin: sb } = await import('@/integrations/supabase/client.server');
  const { readFogObservations } = await import('./webcam-fog.server');
  const now = Date.now(), readings: AssistReading[] = [], errors: string[] = [];
  const places = SERIES_STATIONS.map(({ id, name, lat, lon }) => ({ id, name, lat, lon }));
  const { loadOwnColumn } = await import('./layer-stations.server');
  const soil = (await loadOwnColumn(now).catch(() => null))?.soil ?? null;
  const fog = await readFogObservations().catch(() => { errors.push('Webcam-Abgleich nicht verfügbar'); return []; });
  try {
    // Fixed 24 h / nine-station bound, unique ordering, paginate through every reading.
    for (let offset = 0; offset < 4000; offset += 500) {
      const { data, error } = await sb.from('readings').select('station_id,measured_at,temperature,humidity,rain_inc,wind_gust')
        .in('station_id', places.map(p => p.id)).gte('measured_at', new Date(now - 24 * 3600_000).toISOString()).lte('measured_at', new Date(now).toISOString())
        .order('measured_at').order('station_id').range(offset, offset + 499);
      if (error) throw error;
      for (const r of data ?? []) readings.push({ stationId: r.station_id, time: Date.parse(r.measured_at), temperature: r.temperature, humidity: r.humidity, rain: r.rain_inc, gust: r.wind_gust === null ? null : r.wind_gust * 3.6 });
      if ((data ?? []).length < 500) break;
      if (offset === 3500) errors.push('Messhistorie unvollständig');
    }
  } catch { readings.length = 0; errors.push('Messabgleich nicht verfügbar'); }
  const fresh = new Set(readings.filter(r => now - r.time <= 45 * 60_000 && r.temperature !== null).map(r => r.stationId));
  if (fresh.size < places.length) errors.push(`Aktuelle Temperatur: ${fresh.size}/${places.length} Stationen`);
  if (!fog.some(f => now - Date.parse(f.image_time ?? '') <= 20 * 60_000 && now - Date.parse(f.checked_at) <= 20 * 60_000)) errors.push('Keine aktuellen Webcam-Befunde');
  return { places, readings, fog, soil, errors, checkedAt: now };
}
