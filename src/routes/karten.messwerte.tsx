import { createFileRoute } from '@tanstack/react-router';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { Thermometer, Droplets } from 'lucide-react';
import { WindsockIcon } from '@/components/warnings/hazard-icons';
import { DashboardLayout } from '@/components/dashboard-layout';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { SourceFooter } from '@/components/source-footer';
import { getStationExtremes } from '@/lib/station-extremes.functions';
import { formatMeasuredTime, latestMeasuredAt, rankExtremes, STATION_STAT_LABELS, type ExtremeStat } from '@/lib/station-extremes';
import { APP_MANIFEST_LINK } from '@/lib/pwa-links';
import { canonicalLink, ogUrl, logoShareMeta } from '@/lib/seo';

const ExtremesMap = lazy(() => import('@/components/maps/extremes-map').then(m => ({ default: m.ExtremesMap })));
const readingsQuery = () => queryOptions({ queryKey: ['overview-stations'], queryFn: () => getStationExtremes(), staleTime: 60_000, refetchInterval: 120_000 });

const LINK_STATS = ['current', 'min', 'max', 'rainRate', 'rain', 'wind', 'gust'] as const satisfies readonly ExtremeStat[];

export const Route = createFileRoute('/karten/messwerte')({
  staticData: { sitemap: true },
  ssr: false,
  // Ticker-Links öffnen die Karte direkt in der gemeldeten Ansicht.
  validateSearch: (raw: Record<string, unknown>): { stat?: ExtremeStat } => {
    const stat = LINK_STATS.find(item => item === raw['stat']);
    return stat ? { stat } : {};
  },
  // Nicht warten: Kopfzeile und Bedienung stehen sofort, die Messwerte füllen die Karte nach.
  loader: ({ context }) => { void context.queryClient.prefetchQuery(readingsQuery()); },
  head: () => ({ meta: [
      ...logoShareMeta(),
    ogUrl('/karten/messwerte'),
    { title: 'Live-Messwerte: Temperatur, Regen und Wind · Oberthurgauer Wetter' },
    { name: 'description', content: 'Aktuelle Temperaturen, aktueller Niederschlag und Tagessummen sowie Wind mit Richtung und Böenspitzen der Wetterstationen im Oberthurgau.' },
    { property: 'og:title', content: 'Live-Messwerte · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Temperatur, Niederschlag und Wind der regionalen Wetterstationen auf einer Karte.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ], links: [canonicalLink('/karten/messwerte'), APP_MANIFEST_LINK] }),
  component: StationReadingsPage,
});

function StationReadingsPage() {
  const { data, isPending } = useQuery(readingsQuery());
  const stations = data ?? [];
  const linked = Route.useSearch().stat;
  const linkedWind = linked === 'wind' || linked === 'gust';
  const linkedRain = linked === 'rain' || linked === 'rainRate';
  const [metric, setMetric] = useState(linkedWind ? 'wind' : linkedRain ? 'rain' : 'temperature');
  const [temperatureStat, setTemperatureStat] = useState<ExtremeStat>(linked && !linkedWind && !linkedRain ? linked : 'current');
  const [windStat, setWindStat] = useState<ExtremeStat>(linkedWind ? linked : 'wind');
  const [rainStat, setRainStat] = useState<ExtremeStat>(linkedRain ? linked : 'rainRate');
  const stat = metric === 'wind' ? windStat : metric === 'rain' ? rainStat : temperatureStat;
  const choice = metric === 'wind'
    ? { label: 'Windanzeige', value: windStat, set: setWindStat, options: [{ stat: 'wind', label: 'Aktuell' }, { stat: 'gust', label: 'Böenspitzen' }] as const }
    : metric === 'rain'
      ? { label: 'Niederschlagszeitraum', value: rainStat, set: setRainStat, options: [{ stat: 'rainRate', label: 'Aktuell' }, { stat: 'rain', label: 'Tagessumme' }] as const }
      : { label: 'Temperaturzeitraum', value: temperatureStat, set: setTemperatureStat, options: [{ stat: 'current', label: 'Jetzt' }, { stat: 'min', label: 'Minimum' }, { stat: 'max', label: 'Maximum' }] as const };
  const ranked = rankExtremes(stations, stat);
  const measuredAt = latestMeasuredAt(stations);
  return <DashboardLayout title="Live-Messwerte">
    <section aria-label="Messwertekarte" className="mx-auto max-w-6xl px-3 py-4 sm:px-8 sm:py-6">
      <Tabs value={metric} onValueChange={setMetric}>
        <TabsList aria-label="Messgrösse" className="grid h-12 w-full grid-cols-3 gap-1 bg-accent/10 p-1">
          <TabsTrigger value="temperature" className="h-10 gap-1.5 px-1 text-xs data-[state=active]:bg-accent data-[state=active]:text-accent-foreground sm:text-sm"><Thermometer className="size-4" />Temperatur</TabsTrigger>
          <TabsTrigger value="rain" className="h-10 gap-1.5 px-1 text-xs data-[state=active]:bg-accent data-[state=active]:text-accent-foreground sm:text-sm"><Droplets className="size-4" />Niederschlag</TabsTrigger>
          <TabsTrigger value="wind" className="h-10 gap-1.5 px-1 text-xs data-[state=active]:bg-accent data-[state=active]:text-accent-foreground sm:text-sm"><WindsockIcon className="size-4" aria-hidden />Wind</TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-2 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{STATION_STAT_LABELS[stat]}</h2>
          {measuredAt && <p data-testid="measured-time" className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-emerald-400" />Online · Messung {formatMeasuredTime(measuredAt)} Uhr
          </p>}
        </div>
        <div role="group" aria-label={choice.label} className="flex gap-1">
          {choice.options.map(option => <Button key={option.stat} size="sm" variant="ghost" aria-pressed={choice.value === option.stat} onClick={() => choice.set(option.stat)} className={choice.value === option.stat ? 'bg-accent/10 text-accent' : 'text-muted-foreground'}>{option.label}</Button>)}
        </div>
      </div>
      <div data-desktop-map className="relative h-[min(65svh,640px)] min-h-80 overflow-hidden rounded-md border border-border bg-muted">
        <Suspense fallback={<div role="status" className="grid h-full place-items-center text-sm text-muted-foreground">Karte wird geladen …</div>}><ExtremesMap stations={ranked} stat={stat} generousPadding regionStyle /></Suspense>
        {!ranked.length && <p role="status" className="absolute inset-x-3 top-3 z-[500] rounded-md bg-card/95 p-3 text-center text-sm">{isPending ? 'Messwerte werden geladen …' : 'Momentan keine Messwerte verfügbar.'}</p>}
      </div>
      <SourceFooter data="eigene Stationen, MeteoSchweiz" map className="mt-2" />
    </section>
  </DashboardLayout>;
}