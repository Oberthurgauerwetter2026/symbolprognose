import { Thermometer, Droplets } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { WindsockIcon } from '@/components/warnings/hazard-icons';
import { SourceFooter } from '@/components/source-footer';
import { getStationExtremes } from '@/lib/station-extremes.functions';
import { formatMeasuredTime, latestMeasuredAt, rankExtremes, type ExtremeStat } from '@/lib/station-extremes';

const ExtremesMap = lazy(() => import('@/components/maps/extremes-map').then(m => ({ default: m.ExtremesMap })));

/** Aktuelle Messwerte der Stationen auf der Oberthurgauer Karte (Temperatur, Niederschlag, Wind); steht über den Ranglisten. */
export function CurrentStationMap() {
  const [stat, setStat] = useState<ExtremeStat>('current');
  const { data, isPending, isError } = useQuery({ queryKey: ['overview-stations'], queryFn: () => getStationExtremes(), staleTime: 60_000, refetchInterval: 120_000 });
  const stations = rankExtremes(data ?? [], stat);
  const measuredAt = latestMeasuredAt(data ?? []);
  return <section aria-label="Aktuelle Messwerte im Oberthurgau" className="mb-6">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold">Aktuelle Messwerte</h2>
      {measuredAt && <p className="text-xs text-muted-foreground">Messung {formatMeasuredTime(measuredAt)} Uhr</p>}
    </div>
    <Tabs value={stat} onValueChange={value => { if (value === 'current' || value === 'rainRate' || value === 'wind') setStat(value); }}>
      <TabsList aria-label="Aktuelle Messgrösse" className="mb-3 grid h-12 w-full grid-cols-3">
        <TabsTrigger value="current" className="gap-1 px-1 text-xs sm:text-sm"><Thermometer className="size-4" />Temperatur</TabsTrigger>
        <TabsTrigger value="rainRate" className="gap-1 px-1 text-xs sm:text-sm"><Droplets className="size-4" />Niederschlag</TabsTrigger>
        <TabsTrigger value="wind" className="gap-1 px-1 text-xs sm:text-sm"><WindsockIcon className="size-4" />Wind</TabsTrigger>
      </TabsList>
    </Tabs>
    <div data-desktop-map className="weather-light app-map-tint relative h-[min(55svh,520px)] min-h-80 overflow-hidden rounded-md border border-border bg-muted">
      <Suspense fallback={<div role="status" className="grid h-full place-items-center text-sm text-muted-foreground">Karte wird geladen …</div>}>
        <ExtremesMap stations={stations} stat={stat} generousPadding regionStyle />
      </Suspense>
      {!stations.length && <p role="status" className="absolute inset-x-3 top-3 z-[500] rounded-md bg-card/95 p-3 text-center text-sm">{isPending ? 'Messwerte werden geladen …' : isError ? 'Messwerte momentan nicht erreichbar.' : 'Momentan keine Messwerte verfügbar.'}</p>}
    </div>
    <SourceFooter data="eigene Stationen, MeteoSchweiz" map className="mt-2" />
  </section>;
}
