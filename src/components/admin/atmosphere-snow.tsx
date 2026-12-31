import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { SnowProfile, type Cursor, type ProfileLayers } from '@/components/snowcast/snow-profile';
import type { LatLon } from '@/lib/snowcast';
import { airSamples } from '@/lib/atmosphere-section';
import { PRESET_ROUTES, analyseColumn, columnStepKm, haversineKm, sampleStops } from '@/lib/snowcast';
import { SECTION_CACHE, TERRAIN_CACHE, cachedLoad, deviceStore } from '@/lib/snowcast-cache';
import { loadSection, loadTerrain, type SectionData } from '@/lib/snowcast-data';
import type { AirModel } from '@/lib/atmosphere';
import { applyObserved } from '@/lib/snowcast-observed';
import { getLayerStations } from '@/lib/current-conditions.functions';
import { autoTop, blendHour, forecastFromNow, hourPreview, sectionTimeAt } from '@/lib/snowcast-view';

const LAYERS: ProfileLayers = { temp: true, iso: true, wind: true, precip: true, freezing: true, band: true, inv: true, cool: true };

/** The public snow-line section (expert view) at the analysis' shared time; same data, cache and measured correction as /schneefallgrenze. */
export function SnowSection({ time, now, choose, model, points: supplied, data, terrain: suppliedTerrain }: { time: number; now: number; points?: LatLon[]; data?: SectionData; terrain?: {km:number;z:number}[]; /** Show the route choice (opened tile). */ choose: boolean; model: AirModel }) {
  const [routeId, setRouteId] = useState(PRESET_ROUTES[0]!.id), [cursor, setCursor] = useState<Cursor | null>(null);
  const points = supplied ?? (PRESET_ROUTES.find(r => r.id === routeId) ?? PRESET_ROUTES[0]!).points;
  const samples = useMemo(() => supplied ? airSamples(points) : sampleStops(points, columnStepKm(points)), [points, supplied]);
  const marks = useMemo(() => { let acc = 0; return points.map((p, i) => { if (i) acc += haversineKm(points[i - 1]!, p); return { km: acc, name: p.name ?? `P${i + 1}`, via: p.via === true }; }).filter(m => !m.via).map(({ km, name }) => ({ km, name })); }, [points]);
  const key = samples.map(s => `${s.lat.toFixed(3)},${s.lon.toFixed(3)}`).join(';');
  // D2 shares key and cache with the public page; other models are stored apart.
  const modelKey = model === 'icon_d2' ? key : `${model}|${key}`;
  const q = useQuery({ queryKey: ['snowcast', modelKey], queryFn: () => cachedLoad(deviceStore(), SECTION_CACHE, modelKey, () => loadSection(samples, model)), enabled: !supplied, staleTime: 15 * 60000, placeholderData: keepPreviousData, retry: false });
  const terrain = useQuery({ queryKey: ['snowcast-terrain', key], queryFn: () => cachedLoad(deviceStore(), TERRAIN_CACHE, key, () => loadTerrain(points)), enabled: !supplied, staleTime: Infinity, retry: 1 });
  const loadStations = useServerFn(getLayerStations);
  const stations = useQuery({ queryKey: ['overview-layer-stations'], queryFn: () => loadStations(), staleTime: 5 * 60000, refetchInterval: 5 * 60000, retry: 1 });
  const hours = useMemo(() => forecastFromNow(applyObserved(data?.hours ?? q.data?.hours ?? [], stations.data?.stations ?? [], now).hours, now), [data, q.data, stations.data, now]);
  const top = useMemo(() => {
    const ground = Math.max(0, ...(hours[0]?.columns.map(c => c.ground) ?? []), ...((suppliedTerrain ?? terrain.data)?.map(p => p.z) ?? []));
    const snowMax = hours.reduce<number | null>((m, h) => { const v = hourPreview(h, h.columns.map(c => analyseColumn(c.levels, c.ground))).snowMax; return v != null && (m == null || v > m) ? v : m; }, null);
    return autoTop(ground, snowMax);
  }, [hours, terrain.data, suppliedTerrain]);
  // Position of the shared time between two section hours; outside the section's range nothing is shown.
  const hour = useMemo(() => {
    const times = hours.map((_, i) => sectionTimeAt(hours, i) ?? NaN), last = times.length - 1;
    if (last < 0 || time < times[0]! - 30 * 60000 || time > times[last]! + 30 * 60000) return null;
    const i = Math.max(0, Math.min(last, times.reduce((at, t, k) => t <= time ? k : at, 0))), a = hours[i]!, b = hours[i + 1], ta = times[i]!, tb = times[i + 1];
    const f = b && tb !== undefined && tb > ta ? Math.max(0, Math.min(1, (time - ta) / (tb - ta))) : 0;
    return { ...blendHour(a, b ?? a, f), time: new Date(Math.max(ta, Math.min(time, tb ?? ta))).toISOString() };
  }, [hours, time]);
  const same = hour?.columns.length === samples.length;
  return <div data-testid="air-snow" className="snowcast flex h-full flex-col gap-1">
    {choose ? <select aria-label="Strecke" className="h-8 w-full max-w-xs shrink-0 rounded-md border border-input bg-background px-2 text-sm text-foreground" value={routeId} onChange={e => setRouteId(e.target.value)}>{PRESET_ROUTES.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}</select> : null}
    <div className={`sc-stage relative min-h-0 flex-1 overflow-hidden rounded-md ${q.isPlaceholderData ? 'opacity-40' : ''}`}>
      {hour ? <SnowProfile hour={hour} marks={same ? marks : []} terrain={same ? suppliedTerrain ?? terrain.data ?? null : null} layers={LAYERS} cursor={cursor} onCursor={setCursor} top={top} fill analysis />
        : <p role={q.isError ? 'alert' : 'status'} className="grid h-full place-items-center p-3 text-center text-sm text-muted-foreground">{q.isError ? 'Schneefallgrenze nicht verfügbar. Bitte später erneut versuchen.' : q.isPending ? 'Schneefallgrenze wird geladen …' : 'Für diesen Zeitpunkt liegt kein Schnitt vor.'}</p>}
    </div>
  </div>;
}
