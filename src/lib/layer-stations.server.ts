/** Eigene Stationen, Frost-Vorgeschichte und 5-cm-Bodentemperatur für die Niederschlagsart am Boden; jede Quelle fällt einzeln still aus. */
import type { LayerStation } from './dry-layer';
import { frostHours, parseSoil, type SoilReading } from './ground-phase';
import { OWN_STATIONS } from './own-stations.server';

export interface LayerColumn { stations: LayerStation[]; soil: SoilReading | null }

/** MeteoSchweiz-Stationen, deren Stundenwerte die eigene Datenbank führt. */
const DB_MCH: Record<string, string> = { '11111111-1111-4111-8111-111111111111': 'GUT', '22222222-2222-4222-8222-222222222222': 'BIZ' };
const GUETTINGEN = { lat: 47.6019, lon: 9.2789 };

const finite = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null;

export async function loadOwnColumn(now: number): Promise<{ stations: LayerStation[]; frost: Map<string, number>; soil: SoilReading | null }> {
  const ids = [...OWN_STATIONS.map(s => s.id), ...Object.keys(DB_MCH)];
  const { supabaseAdmin: sb } = await import('@/integrations/supabase/client.server');
  // Jede Quelle fällt einzeln still aus; ohne Antwort bleibt die bisherige Aussage bestehen.
  const [hourlyRes, soilCsv, latestRes] = await Promise.all([
    sb.from('readings_hourly').select('station_id,hour_start,temp_max').in('station_id', ids).gte('hour_start', new Date(now - 14 * 3_600_000).toISOString()).order('hour_start', { ascending: false }).limit(300),
    fetch('https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/gut/ogd-smn_gut_t_now.csv', { signal: AbortSignal.timeout(6_000) }).then(r => r.ok ? r.text() : '').catch(() => ''),
    sb.from('readings').select('station_id,measured_at,temperature,humidity,rain_inc').in('station_id', OWN_STATIONS.map(s => s.id)).gte('measured_at', new Date(now - 3 * 3_600_000).toISOString()).order('measured_at', { ascending: false }).limit(300),
  ]);
  if (hourlyRes.error) console.warn('[layer-stations] Stundenwerte:', hourlyRes.error.message);
  if (latestRes.error) console.warn('[layer-stations] Messwerte:', latestRes.error.message);
  const hourly = hourlyRes.data ?? [];
  // Absteigend sortiert: die erste Zeile je Station ist ihre jüngste.
  const latest = new Map<string, NonNullable<typeof latestRes.data>[number]>();
  for (const row of latestRes.data ?? []) if (!latest.has(row.station_id)) latest.set(row.station_id, row);
  const rows = new Map<string, { t: number; max: number }[]>();
  for (const row of hourly) {
    const max = finite(row.temp_max), t = Date.parse(row.hour_start);
    if (max === null || !Number.isFinite(t)) continue;
    rows.set(row.station_id, [...rows.get(row.station_id) ?? [], { t, max }]);
  }
  const frost = new Map<string, number>();
  for (const [id, list] of rows) {
    const hours = frostHours(list, now);
    if (hours !== null) frost.set(DB_MCH[id] ?? id, hours);
  }
  const stations: LayerStation[] = [];
  OWN_STATIONS.forEach((def) => {
    const row = latest.get(def.id), t = row ? Date.parse(row.measured_at) : NaN;
    const humidity = finite(row?.humidity), rain = finite(row?.rain_inc);
    if (!row || !Number.isFinite(t) || humidity === null || def.alt === undefined) return;
    // Schwacher Regen kippt die Wippe nicht in jedem Zehn-Minuten-Wert: Summe der letzten halben Stunde.
    const recent = (latestRes.data ?? []).filter(r => r.station_id === def.id && t - Date.parse(r.measured_at) < 30 * 60_000).map(r => finite(r.rain_inc)).filter((v): v is number => v !== null && v >= 0);
    stations.push({ id: def.id, lat: def.lat, lon: def.lon, altitude: def.alt, humidity, rain: rain !== null && rain >= 0 ? rain : null, rain30: recent.length ? recent.reduce((a, b) => a + b, 0) : null, t, temperature: finite(row.temperature), frostHours: frost.get(def.id) ?? null });
  });
  return { stations, frost, soil: parseSoil(soilCsv, GUETTINGEN) };
}
