import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useEffect, useState } from 'react';
import { getPointRadarFrames } from '@/lib/point-nowcast.functions';
import { getLayerStations } from '@/lib/current-conditions.functions';
import { groundPhase } from '@/lib/ground-phase';
import { dryLayerBelow, firstWetRate, parseModelLayers, rateFromRgb, type ModelLayer } from '@/lib/dry-layer';
import { pointOutlook, pointOutlookLabel, pointPhase, radarDryRadiusKm, regionalDryOutlook, type PointRadarData, type PointSample } from '@/lib/point-nowcast';

async function samplePoint(data: PointRadarData, location: { lat: number; lon: number }, signal: AbortSignal): Promise<{ samples: PointSample[]; dryRadiusKm: number | null }> {
  const b = data.bbox;
  if (location.lat < b.minLat || location.lat > b.maxLat || location.lon < b.minLon || location.lon > b.maxLon) return { samples: [], dryRadiusKm: null };
  const samples: PointSample[] = [];
  const blobs = new Map<string, Blob>();
  const getBlob = async (url: string): Promise<Blob> => {
    let blob = blobs.get(url);
    if (!blob) {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error('Bild fehlt');
      blob = await response.blob();
      blobs.set(url, blob);
    }
    return blob;
  };
  const readPixel = async (url: string, bounds: PointRadarData['bbox']): Promise<Uint8ClampedArray | null> => {
    if (location.lat < bounds.minLat || location.lat > bounds.maxLat || location.lon < bounds.minLon || location.lon > bounds.maxLon) return null;
    const bitmap = await createImageBitmap(await getBlob(url));
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Bild nicht lesbar');
      const x = Math.min(bitmap.width - 1, Math.floor((location.lon - bounds.minLon) / (bounds.maxLon - bounds.minLon) * bitmap.width));
      const y = Math.min(bitmap.height - 1, Math.floor((bounds.maxLat - location.lat) / (bounds.maxLat - bounds.minLat) * bitmap.height));
      context.drawImage(bitmap, x, y, 1, 1, 0, 0, 1, 1);
      return context.getImageData(0, 0, 1, 1).data;
    } finally { bitmap.close(); }
  };
  // Sequential decoding bounds mobile memory; bitmaps are released immediately.
  for (const frame of data.frames) {
    if (signal.aborted) throw new Error('Abgebrochen');
    if (frame.t < Date.now() - 5 * 60_000) continue;
    try {
      const pixel = await readPixel(frame.url, frame.bbox ?? b);
      const alpha = pixel?.[3] ?? null;
      const phaseAlpha = frame.shifted && alpha !== null && alpha > 0 && data.phaseUrl ? (await readPixel(data.phaseUrl, b))?.[3] ?? null : alpha;
      const rate = pixel && alpha !== null && alpha > 0 ? rateFromRgb(pixel[0] ?? 0, pixel[1] ?? 0, pixel[2] ?? 0) : null;
      samples.push({ t: frame.t, phase: phaseAlpha === null ? null : pointPhase(phaseAlpha), ...(rate !== null ? { rate } : {}) });
    } catch {
      if (signal.aborted) throw new Error('Abgebrochen');
      samples.push({ t: frame.t, phase: null });
    }
  }
  let dryRadiusKm: number | null = null;
  if (data.measurementUrl) {
    try {
      const bitmap = await createImageBitmap(await getBlob(data.measurementUrl));
      try {
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('Bild nicht lesbar');
        context.drawImage(bitmap, 0, 0);
        dryRadiusKm = radarDryRadiusKm(context.getImageData(0, 0, bitmap.width, bitmap.height).data, bitmap.width, bitmap.height, b, location);
      } finally { bitmap.close(); }
    } catch {
      if (signal.aborted) throw new Error('Abgebrochen');
    }
  }
  return { samples, dryRadiusKm };
}

/** Modellfeuchte und -temperatur der Höhenschichten, im Browser geholt: geteilte Server-Adressen drosselt Open-Meteo. */
async function loadModelLayers(location: { lat: number; lon: number }, signal: AbortSignal): Promise<ModelLayer[] | null> {
  try {
    const levels = [925, 850].flatMap(p => [`relative_humidity_${p}hPa`, `geopotential_height_${p}hPa`, `temperature_${p}hPa`]).join(',');
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${location.lat.toFixed(2)}&longitude=${location.lon.toFixed(2)}&forecast_hours=2&past_hours=1&models=icon_d2&timeformat=unixtime&hourly=${levels}`, { signal });
    return response.ok ? parseModelLayers(await response.json(), Date.now()) : null;
  } catch { return null; }
}

/** Punktgenauer Radar-Ausblick; gleiche Abfragen für Symbol und Ausblickzeile, darum nur einmal geladen. */
export function usePointRadarOutlook(location: { lat: number; lon: number } | null) {
  const getFrames = useServerFn(getPointRadarFrames);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const manifest = useQuery({ queryKey: ['overview-radar-manifest'], queryFn: () => getFrames(), enabled: location !== null, staleTime: 60_000, refetchInterval: 60_000 });
  const points = useQuery({
    queryKey: ['overview-radar-point', location?.lat, location?.lon, manifest.data],
    queryFn: async ({ signal }) => {
      if (!location || !manifest.data) return { samples: [], dryRadiusKm: null };
      return samplePoint(manifest.data, location, signal);
    },
    enabled: location !== null && manifest.data != null,
    staleTime: 60_000,
  });
  const measured = manifest.data && points.data ? pointOutlook(points.data.samples, manifest.data.sourceT, now) ?? regionalDryOutlook(points.data.dryRadiusKm, manifest.data.sourceT, now) : null;
  // Nur bei Niederschlag am Ort: Was kommt am Boden an (Temperatursäule, Frost), und erreicht er ihn überhaupt (trockene Luft)?
  const wet = location !== null && measured !== null && measured.phase !== 'dry';
  const getStations = useServerFn(getLayerStations);
  const stations = useQuery({ queryKey: ['overview-layer-stations'], queryFn: () => getStations(), enabled: wet, staleTime: 5 * 60_000, refetchInterval: 5 * 60_000 });
  const model = useQuery({
    queryKey: ['overview-model-layers', location?.lat.toFixed(2), location?.lon.toFixed(2)],
    queryFn: ({ signal }) => location ? loadModelLayers(location, signal) : null,
    enabled: wet, staleTime: 30 * 60_000, retry: false,
  });
  const rate = points.data ? firstWetRate(points.data.samples, now) : null;
  const checking = wet && (stations.isPending || model.isPending);
  const column = { now, stations: stations.data?.stations ?? [], model: model.data ?? null };
  const ground = wet && !checking && location !== null && measured !== null ? groundPhase({ ...column, phase: measured.phase, lat: location.lat, lon: location.lon, soil: stations.data?.soil ?? null }) : null;
  const outlook = measured && ground ? { ...measured, phase: ground.phase } : measured;
  const aloft = ground !== null && location !== null && dryLayerBelow({ ...column, phase: ground.phase, rate, lat: location.lat, lon: location.lon });
  return { outlook, loading: manifest.isFetching || points.isFetching, settling: manifest.isFetching || points.isFetching || checking || (wet && (stations.isFetching || model.isFetching)), now, aloft, checking, drizzle: rate !== null && rate <= 0.1, ice: ground?.ice === true && !aloft };
}

export function OverviewRadarOutlook({ location }: { location: { lat: number; lon: number } | null }) {
  const { outlook, loading, aloft, checking, drizzle, ice } = usePointRadarOutlook(location);
  return <p role="status" className="mt-1 text-center text-xs font-medium leading-snug" title={aloft ? 'Radar misst Niederschlag in der Höhe · darunter liegt trockene Luft, er erreicht den Boden nur vielleicht' : 'Radar-Nowcast · ungefähre Ankunft, keine Garantie für neu entstehende Schauer · Niederschlagsart aus den Temperaturen der Stationen bis 1500 m'}>{outlook && !checking ? pointOutlookLabel(outlook, { aloft, drizzle, ice }) : loading || checking ? 'Radar-Ausblick lädt …' : pointOutlookLabel(null)}</p>;
}
