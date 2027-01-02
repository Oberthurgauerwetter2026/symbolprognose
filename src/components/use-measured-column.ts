import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { getLayerStations } from '@/lib/current-conditions.functions';
import { parseModelLayers, type ModelLayer } from '@/lib/dry-layer';
import { modelColumnTimeline, type TimedColumn } from '@/lib/hourly-phase';

/** Modellfeuchte und -temperatur der Höhenschichten samt Ortshöhe, im Browser geholt: geteilte Server-Adressen drosselt Open-Meteo. */
async function loadModelColumn(location: { lat: number; lon: number }, signal: AbortSignal): Promise<{ layers: ModelLayer[] | null; timeline: TimedColumn[]; elevation: number | null } | null> {
  try {
    const levels = [925, 850].flatMap(p => [`relative_humidity_${p}hPa`, `geopotential_height_${p}hPa`, `temperature_${p}hPa`]).join(',');
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${location.lat.toFixed(2)}&longitude=${location.lon.toFixed(2)}&forecast_hours=9&past_hours=1&models=icon_d2&timeformat=unixtime&hourly=${levels}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(6_000)]) });
    if (!response.ok) return null;
    const doc: unknown = await response.json();
    const elevation = (doc as { elevation?: unknown } | null)?.elevation;
    return { layers: parseModelLayers(doc, Date.now()), timeline: modelColumnTimeline(doc), elevation: typeof elevation === 'number' && Number.isFinite(elevation) ? elevation : null };
  } catch { return null; }
}

/** Gemessene Luftsäule (Stationen aller Höhen, Modell nur für Lücken); Radar-Ausblick und Stundenvorschau teilen dieselben Abfragen. */
export function useMeasuredColumn(location: { lat: number; lon: number } | null, enabled: boolean) {
  const getStations = useServerFn(getLayerStations);
  const stations = useQuery({ queryKey: ['overview-layer-stations'], queryFn: () => getStations(), enabled, staleTime: 5 * 60_000, refetchInterval: 5 * 60_000 });
  const model = useQuery({
    queryKey: ['overview-model-column', location?.lat.toFixed(2), location?.lon.toFixed(2)],
    queryFn: ({ signal }) => location ? loadModelColumn(location, signal) : null,
    enabled: enabled && location !== null, staleTime: 30 * 60_000, refetchInterval: 30 * 60_000, retry: false,
  });
  return { stations, model };
}
