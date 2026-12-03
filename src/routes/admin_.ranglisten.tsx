import { createFileRoute, Link } from '@tanstack/react-router';
import { X, Thermometer, Droplets } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { WindsockIcon } from '@/components/warnings/hazard-icons';
import { SourceFooter } from '@/components/source-footer';
import { getStationExtremes } from '@/lib/station-extremes.functions';
import { useAdminSession } from '@/components/admin/use-admin-session';
import { useAdminTheme } from '@/components/admin/use-admin-theme';
import { AdminThemeToggle } from '@/components/admin/theme-toggle';
import { Button } from '@/components/ui/button';
import { StationRankings } from '@/components/stations/station-rankings';
import { RANK_PERIODS, type RankPeriod } from '@/lib/station-ranking';
import { zurichDay, formatMeasuredTime, latestMeasuredAt, rankExtremes, type ExtremeStat } from '@/lib/station-extremes';

const ExtremesMap = lazy(() => import('@/components/maps/extremes-map').then(m => ({ default: m.ExtremesMap })));

function CurrentStationMap() {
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
    <div className="weather-light app-map-tint relative h-[min(55svh,520px)] min-h-80 overflow-hidden rounded-md border border-border bg-muted">
      <Suspense fallback={<div role="status" className="grid h-full place-items-center text-sm text-muted-foreground">Karte wird geladen …</div>}>
        <ExtremesMap stations={stations} stat={stat} generousPadding regionStyle />
      </Suspense>
      {!stations.length && <p role="status" className="absolute inset-x-3 top-3 z-[500] rounded-md bg-card/95 p-3 text-center text-sm">{isPending ? 'Messwerte werden geladen …' : isError ? 'Messwerte momentan nicht erreichbar.' : 'Momentan keine Messwerte verfügbar.'}</p>}
    </div>
    <SourceFooter data="eigene Stationen, MeteoSchweiz" map className="mt-2" />
  </section>;
}

/** Ranglisten der Stationen: nur für die Redaktion, auf der Webseite nirgends verlinkt. */
export const Route = createFileRoute('/admin_/ranglisten')({
  staticData: { sitemap: false },
  ssr: false,
  validateSearch: (raw: Record<string, unknown>): { rp?: RankPeriod } => {
    const rp = RANK_PERIODS.find(item => item === raw['rp']);
    return rp ? { rp } : {};
  },
  head: () => ({ meta: [
    { title: 'Ranglisten der Stationen · Oberthurgauer Wetter' },
    { name: 'description', content: 'Interne Ranglisten der Wetterstationen für heute, gestern und den laufenden Monat.' },
    { property: 'og:title', content: 'Ranglisten der Stationen · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Interne Ranglisten der Wetterstationen.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
    { name: 'robots', content: 'noindex, nofollow' },
  ] }),
  component: RankingsPage,
});

function RankingsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { password, checking } = useAdminSession();
  const adminTheme = useAdminTheme();
  return <main className="min-h-svh bg-background text-foreground">
    <header className="border-b border-border bg-card px-4 py-4 sm:px-8">
      <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
        <div className="min-w-0"><p className="text-xs font-semibold text-accent">Oberthurgauer Wetter · Redaktion</p><h1 className="mt-1 truncate text-2xl font-semibold">Ranglisten der Stationen</h1></div>
        <div className="flex shrink-0 items-center gap-2">
          <AdminThemeToggle theme={adminTheme.theme} toggle={adminTheme.toggle} />
          <Button asChild variant="ghost" size="icon" title="Zurück zur Redaktion" aria-label="Zurück zur Redaktion"><Link to="/admin" search={{ tab: 'werkzeuge' }}><X /></Link></Button>
        </div>
      </div>
    </header>
    <div className="mx-auto max-w-6xl px-3 py-4 sm:px-8 sm:py-6">
      {password
        ? <><CurrentStationMap /><StationRankings period={search.rp ?? 'today'} today={zurichDay(Date.now())} onChange={rp => { void navigate({ to: '.', search: { rp }, replace: true, resetScroll: false }); }} /></>
        : checking ? <p role="status" className="text-sm text-muted-foreground">Anmeldung wird geprüft …</p>
        : <div className="space-y-3"><p className="text-sm text-muted-foreground">Die Ranglisten sind nur für die Redaktion sichtbar.</p><Button asChild variant="outline"><Link to="/admin" search={{ tab: 'werkzeuge' }}>Zur Anmeldung</Link></Button></div>}
    </div>
  </main>;
}
