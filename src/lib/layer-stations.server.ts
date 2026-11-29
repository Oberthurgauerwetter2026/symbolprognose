/** Eigene Stationen, Frost-Vorgeschichte und 5-cm-Bodentemperatur für die Niederschlagsart am Boden; jede Quelle fällt einzeln still aus. */
import type { LayerStation } from './dry-layer';
import { frostHours, parseSoil, type SoilReading } from './ground-phase';
import { HUB_KEY, HUB_URL, OWN_STATIONS } from './own-stations.server';

export interface LayerColumn { stations: LayerStation[]; soil: SoilReading | null }

/** MeteoSchweiz-Stationen, deren Stundenwerte der Weather Hub führt. */
const HUB_MCH: Record<string, string> = { '11111111-1111-4111-8111-111111111111': 'GUT', '22222222-2222-4222-8222-222222222222': 'BIZ' };
const GUETTINGEN = { lat: 47.6019, lon: 9.2789 };

async function hub<T>(path: string): Promise<T[]> {
  try {
    const response = await fetch(`${HUB_URL}/rest/v1/${path}`, { headers: { apikey: HUB_KEY, accept: 'application/json' }, signal: AbortSignal.timeout(6_000) });
    return response.ok ? await response.json() as T[] : [];
  } catch { return []; }
}

const finite = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null;

export async function loadOwnColumn(now: number): Promise<{ stations: LayerStation[]; frost: Map<string, number>; soil: SoilReading | null }> {
  const ids = [...OWN_STATIONS.map(s => s.id), ...Object.keys(HUB_MCH)].join(',');
  const since = encodeURIComponent(new Date(now - 14 * 3_600_000).toISOString());
  const [hourly, soilCsv, ...latest] = await Promise.all([
    hub<{ station_id: string; hour_start: string; temp_max: unknown }>(`readings_hourly?select=station_id,hour_start,temp_max&station_id=in.(${ids})&hour_start=gte.${since}&order=hour_start.desc&limit=300`),
    fetch('https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/gut/ogd-smn_gut_t_now.csv', { signal: AbortSignal.timeout(6_000) }).then(r => r.ok ? r.text() : '').catch(() => ''),
    ...OWN_STATIONS.map(s => hub<{ measured_at: string; temperature: unknown; humidity: unknown; rain_inc: unknown }>(`readings?select=measured_at,temperature,humidity,rain_inc&station_id=eq.${s.id}&order=measured_at.desc&limit=1`)),
  ]);
  const rows = new Map<string, { t: number; max: number }[]>();
  for (const row of hourly) {
    const max = finite(row.temp_max), t = Date.parse(row.hour_start);
    if (max === null || !Number.isFinite(t)) continue;
    rows.set(row.station_id, [...rows.get(row.station_id) ?? [], { t, max }]);
  }
  const frost = new Map<string, number>();
  for (const [id, list] of rows) {
    const hours = frostHours(list, now);
    if (hours !== null) frost.set(HUB_MCH[id] ?? id, hours);
  }
  const stations: LayerStation[] = [];
  OWN_STATIONS.forEach((def, i) => {
    const row = latest[i]?.[0], t = row ? Date.parse(row.measured_at) : NaN;
    const humidity = finite(row?.humidity), rain = finite(row?.rain_inc);
    if (!row || !Number.isFinite(t) || humidity === null || def.alt === undefined) return;
    stations.push({ id: def.id, lat: def.lat, lon: def.lon, altitude: def.alt, humidity, rain: rain !== null && rain >= 0 ? rain : null, t, temperature: finite(row.temperature), frostHours: frost.get(def.id) ?? null });
  });
  return { stations, frost, soil: parseSoil(soilCsv, GUETTINGEN) };
}
