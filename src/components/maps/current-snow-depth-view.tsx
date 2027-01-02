import { Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import { loadCurrentSnowDepth } from '@/lib/current-snow-depth';
import { pastPrecipQuery } from '@/lib/map-queries';
import { LazyPrecipAccumMap } from './lazy-maps';

export function CurrentSnowDepthView({ clean, compactInfo }: { clean: boolean; compactInfo: boolean }) {
  const { data, isLoading, error } = useQuery({ queryKey: ['current-snow-depth-d2', 3], queryFn: loadCurrentSnowDepth, staleTime: 30 * 60_000, refetchInterval: 30 * 60_000, retry: false });
  const { data: sums } = useQuery(pastPrecipQuery());
  if (isLoading) return <div role="status" className="h-[420px] rounded-lg bg-muted animate-pulse">Schneehöhen werden geladen …</div>;
  if (error || !data || Date.now() - Date.parse(data.at) > 2 * 3_600_000) return <p role="status" className="py-6 text-sm text-muted-foreground">Aktuelle Schneehöhen derzeit nicht verfügbar. Bitte später erneut versuchen.</p>;
  const stations = (sums?.stations ?? []).flatMap(s => s.currentSnowDepth == null ? [] : [{ id: s.id, name: s.name, lat: s.lat, lon: s.lon, value: s.currentSnowDepth, measuredAt: s.currentSnowDepthAt }]);
  const stand = new Date(data.at).toLocaleString('de-CH', { timeZone: 'Europe/Zurich', dateStyle: 'short', timeStyle: 'short' });
  return <><p className="text-xs text-muted-foreground">Aktuelle Schneehöhe · ICON-D2 auf feinem Gelände · Stand {stand}</p><Suspense fallback={<div className="h-[420px] rounded-lg bg-muted animate-pulse" />}>
    <LazyPrecipAccumMap values={data.values} gridLat={data.gridLat} gridLon={data.gridLon} mode="depth" hours={0} stations={stations} clean={clean} compactInfo={compactInfo} sourceLabel="Gesamte liegende Schneedecke · Fläche: Modell, Stationen: Messung" updatedLabel={stand} dataLabel="DWD ICON-D2 via Open-Meteo (Fläche), MeteoSchweiz (Stationsmessungen)" />
  </Suspense></>;
}