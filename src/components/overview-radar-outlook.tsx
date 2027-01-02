import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useEffect, useState } from 'react';
import { getPointRadarFrames } from '@/lib/point-nowcast.functions';
import { useMeasuredColumn } from '@/components/use-measured-column';
import { groundPhase } from '@/lib/ground-phase';
import { dryLayerBelow, firstWetRate, rainUnconfirmed, rateFromRgb } from '@/lib/dry-layer';
import { pointOutlook, pointOutlookLabel, pointPhase, radarDryRadiusKm, regionalDryOutlook, showHomeRadarOutlook, type PointRadarData, type PointSample } from '@/lib/point-nowcast';
import { sampleRadarFrames } from '@/lib/point-sampling';

async function samplePoint(data: PointRadarData, location: { lat: number; lon: number }, signal: AbortSignal, publish: (samples: PointSample[]) => void): Promise<{ samples: PointSample[]; dryRadiusKm: number | null }> {
  const b = data.bbox;
  if (location.lat < b.minLat || location.lat > b.maxLat || location.lon < b.minLon || location.lon > b.maxLon) return { samples: [], dryRadiusKm: null };
  const blobs = new Map<string, Promise<Blob>>();
  const getBlob = async (url: string): Promise<Blob> => {
    let blob = blobs.get(url);
    if (!blob) {
      blob = fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(6_000)]) }).then(response => {
        if (!response.ok) throw new Error('Bild fehlt');
        return response.blob();
      });
      blobs.set(url, blob);
    }
    return blob;
  };
  const pixels = new Map<string, Promise<Uint8ClampedArray | null>>();
  const decodePixel = async (url: string, bounds: PointRadarData['bbox']): Promise<Uint8ClampedArray | null> => {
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
  const readPixel = (url: string, bounds: PointRadarData['bbox']) => {
    const key = `${url}:${bounds.minLat}:${bounds.maxLat}:${bounds.minLon}:${bounds.maxLon}`;
    let pixel = pixels.get(key);
    if (!pixel) { pixel = decodePixel(url, bounds); pixels.set(key, pixel); }
    return pixel;
  };
  const frames = data.frames.filter(frame => frame.t >= Date.now() - 5 * 60_000).sort((a, b) => a.t - b.t);
  const samples = await sampleRadarFrames(frames, async frame => {
      const pixel = await readPixel(frame.url, frame.bbox ?? b);
      const alpha = pixel?.[3] ?? null;
      const phaseAlpha = frame.shifted && alpha !== null && alpha > 0 && data.phaseUrl ? (await readPixel(data.phaseUrl, b))?.[3] ?? null : alpha;
      const rate = pixel && alpha !== null && alpha > 0 ? rateFromRgb(pixel[0] ?? 0, pixel[1] ?? 0, pixel[2] ?? 0) : null;
      return { t: frame.t, phase: phaseAlpha === null ? null : pointPhase(phaseAlpha), ...(rate !== null ? { rate } : {}) };
  }, publish, signal);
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

/** Punktgenauer Radar-Ausblick; gleiche Abfragen für Symbol und Ausblickzeile, darum nur einmal geladen. */
export function usePointRadarOutlook(location: { lat: number; lon: number } | null) {
  const client = useQueryClient();
  const getFrames = useServerFn(getPointRadarFrames);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const manifest = useQuery({ queryKey: ['overview-radar-manifest'], queryFn: () => getFrames(), enabled: location !== null, staleTime: 60_000, refetchInterval: 60_000 });
  const progressKey = ['overview-radar-progress', location?.lat, location?.lon, manifest.data];
  const progress = useQuery<{ samples: PointSample[]; dryRadiusKm: number | null } | null>({ queryKey: progressKey, queryFn: () => null, enabled: false });
  const points = useQuery({
    queryKey: ['overview-radar-point', location?.lat, location?.lon, manifest.data],
    queryFn: async ({ signal }) => {
      if (!location || !manifest.data) return { samples: [], dryRadiusKm: null };
      return samplePoint(manifest.data, location, signal, samples => client.setQueryData(progressKey, { samples, dryRadiusKm: null }));
    },
    enabled: location !== null && manifest.data != null,
    staleTime: 60_000,
  });
  const sampled = points.data ?? progress.data;
  const measured = manifest.data && sampled ? pointOutlook(sampled.samples, manifest.data.sourceT, now) ?? regionalDryOutlook(sampled.dryRadiusKm, manifest.data.sourceT, now, manifest.data.steeringKmh) : null;
  // Nur bei Niederschlag am Ort: Was kommt am Boden an (Temperatursäule, Frost), und erreicht er ihn überhaupt (trockene Luft)?
  const wet = location !== null && measured !== null && measured.phase !== 'dry';
  // Start the shared ground check alongside the radar, not after the last PNG.
  const { stations, model } = useMeasuredColumn(location, location !== null);
  const rate = sampled ? firstWetRate(sampled.samples, now) : null;
  const checking = wet && (stations.isPending || model.isPending);
  const column = { now, stations: stations.data?.stations ?? [], model: model.data?.layers ?? null };
  const ground = wet && !checking && location !== null && measured !== null ? groundPhase({ ...column, phase: measured.phase, lat: location.lat, lon: location.lon, soil: stations.data?.soil ?? null }) : null;
  const outlook = measured && ground ? { ...measured, phase: ground.phase } : measured;
  // Schwacher Radarregen jetzt am Ort, den kein Regenmesser in der Nähe bestätigt: kein Regensymbol und keine Ausblickzeile.
  const unconfirmed = ground !== null && location !== null && measured !== null && (measured.minutes === 0 || measured.trend !== undefined) && rainUnconfirmed({ ...column, phase: ground.phase, rate, lat: location.lat, lon: location.lon });
  const aloft = unconfirmed || (ground !== null && location !== null && dryLayerBelow({ ...column, phase: ground.phase, rate, lat: location.lat, lon: location.lon }));
  return { samples: sampled?.samples ?? null, sourceT: manifest.data?.sourceT ?? null, outlook, loading: manifest.isFetching || points.isFetching, settling: (manifest.isPending || (!sampled && points.isFetching)) || checking, now, aloft, unconfirmed, checking, drizzle: rate !== null && rate <= 0.1, ice: ground?.ice === true && !aloft };
}

export function OverviewRadarOutlook({ location }: { location: { lat: number; lon: number } | null }) {
  const { outlook, loading, aloft, unconfirmed, checking, drizzle, ice } = usePointRadarOutlook(location);
  if (!showHomeRadarOutlook(outlook) || unconfirmed) return null;
  return <p role="status" className="mt-1 text-center text-xs font-medium leading-snug" title={aloft ? 'Radar misst Niederschlag in der Höhe · darunter liegt trockene Luft, er erreicht den Boden nur vielleicht' : 'Radar-Nowcast · ungefähre Ankunft, keine Garantie für neu entstehende Schauer · Niederschlagsart aus den Temperaturen der Stationen bis 1500 m'}>{outlook && !checking ? pointOutlookLabel(outlook, { aloft, drizzle, ice }) : loading || checking ? 'Radar-Ausblick lädt …' : pointOutlookLabel(null)}</p>;
}
