import { useEffect, useRef, useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { ChartLine, Sigma, Trophy } from 'lucide-react';
import { DashboardLayout } from '@/components/dashboard-layout';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { StationCharts, type ChartState } from '@/components/stations/station-charts';
import { StationSums, type SumMetric, type SumState, type TempStat } from '@/components/stations/station-sums';
import { StationRecords } from '@/components/stations/station-records';
import { getStationExtremes } from '@/lib/station-extremes.functions';
import { zurichDay } from '@/lib/station-extremes';
import { SERIES_METRICS, SERIES_RANGES, SUM_PERIODS, type SeriesMetric, type SeriesRange, type SumPeriod } from '@/lib/station-series';
import { APP_MANIFEST_LINK } from '@/lib/pwa-links';
import { initialSumMetric, stationFromLink, stationLinkValue } from '@/lib/station-view';
import { canonicalLink, ogUrl, logoShareMeta } from '@/lib/seo';
import { recordsNew, recordsPreview, recordsPublic } from '@/lib/station-records-release';
import { hasStoredAdminLogin } from '@/components/admin/use-admin-session';
import { useDesktopStationFit } from '@/hooks/use-desktop-station-fit';

const stationsQuery = () => queryOptions({ queryKey: ['overview-stations'], queryFn: () => getStationExtremes(), staleTime: 60_000, refetchInterval: 120_000 });

/** Auswahl lebt in der Adresse: so lässt sich eine Grafik oder Summe als Link weitergeben. */
type Search = { tab?: 'grafiken' | 'summen' | 'rekorde'; preview?: boolean; rs?: string; rc?: string; rk?: 'warm' | 'cold'; ry?: number; st?: string; m?: SeriesMetric; r?: SeriesRange; a?: string; f?: string; t?: string; sm?: SumMetric; sp?: SumPeriod; sa?: string; sf?: string; su?: string; ss?: TempStat; sv?: 'map' | 'table' };
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | undefined => list.find(item => item === v);
function parseSearch(raw: Record<string, unknown>): Search {
  const s: Search = {};
  const tab = oneOf(raw['tab'], ['grafiken', 'summen', 'rekorde'] as const); if (tab) s.tab = tab;
  if (recordsPreview(raw['preview'])) s.preview = true;
  if (typeof raw['rs'] === 'string') s.rs = raw['rs'];
  if (typeof raw['rc'] === 'string') s.rc = raw['rc'];
  const rk = oneOf(raw['rk'], ['warm', 'cold'] as const); if (rk) s.rk = rk;
  const ry = Number(raw['ry']); if (Number.isInteger(ry) && ry >= 1900 && ry <= 2200) s.ry = ry;
  if (typeof raw['st'] === 'string') s.st = raw['st'];
  const m = oneOf(raw['m'], SERIES_METRICS); if (m) s.m = m;
  const r = oneOf(raw['r'], SERIES_RANGES); if (r) s.r = r;
  const sm = oneOf(raw['sm'], ['temperature', 'rain', 'wind'] as const); if (sm) s.sm = sm;
  const sp = oneOf(raw['sp'], SUM_PERIODS); if (sp) s.sp = sp;
  const ss = oneOf(raw['ss'], ['avg', 'min', 'max'] as const); if (ss) s.ss = ss;
  const sv = oneOf(raw['sv'], ['map', 'table'] as const); if (sv) s.sv = sv;
  for (const key of ['a', 'f', 't', 'sa', 'sf', 'su'] as const) { const v = raw[key]; if (isDay(v)) s[key] = v; }
  return s;
}

export const Route = createFileRoute('/karten/stationen')({
  staticData: { sitemap: true },
  ssr: false,
  validateSearch: parseSearch,
  // Nicht warten: Kopfzeile und Bedienung stehen sofort, die Messwerte füllen nach.
  loader: ({ context }) => { void context.queryClient.prefetchQuery(stationsQuery()); },
  // Rekorde erst nach der Freigabe erwähnen.
  head: () => { const records = recordsPublic(Date.now()); return { meta: [
      ...logoShareMeta(),
    ogUrl('/karten/stationen'),
    { title: records ? 'Messwerte: Grafiken, Summen und Rekorde · Oberthurgauer Wetter' : 'Messwerte: Grafiken und Summen · Oberthurgauer Wetter' },
    { name: 'description', content: records ? 'Messverläufe, Summen, Temperatur-, Wind-, Regen- und Luftdruckrekorde sowie jährliche klimatische Kenntage der Wetterstationen im Oberthurgau.' : 'Messverläufe und Summen von Temperatur, Wind, Regen und Luftdruck der Wetterstationen im Oberthurgau.' },
    { property: 'og:title', content: 'Messwerte · Oberthurgauer Wetter' },
    { property: 'og:description', content: records ? 'Grafiken, Summen und Rekorde der regionalen Wetterstationen mit Messdatum und jährlichen Kenntagen.' : 'Grafiken und Summen der regionalen Wetterstationen.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ], links: [canonicalLink('/karten/stationen'), APP_MANIFEST_LINK] }; },
  component: StationDataPage,
});

function StationDataPage() {
  const fitRef = useRef<HTMLDivElement>(null);
  useDesktopStationFit(fitRef);
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data } = useQuery(stationsQuery());
  const stations = data ?? [];
  const today = zurichDay(Date.now());
  const readable = (values: Search): Search => {
    const next = { ...values };
    for (const key of ['st', 'rs', 'rc'] as const) {
      const value = next[key];
      if (value) next[key] = stationLinkValue(stations, value);
    }
    return next;
  };
  const set = (patch: Search) => { void navigate({ to: '.', search: prev => readable({ ...prev, ...patch }), replace: true, resetScroll: false }); };
  // Unbekannte Werte (alte Links) fallen auf die Grafiken: Suchparameter der Elternroute reichen sie ungeprüft durch.
  // Rekorde: bis zur Freigabe nur in der Redaktion oder über ?preview=1, danach eine Zeit lang als «Neu».
  const [internal, setInternal] = useState(false);
  useEffect(() => { setInternal(hasStoredAdminLogin()); }, []);
  const preview = search.preview === true;
  const records = recordsPublic(Date.now()) || internal || preview;
  const fresh = recordsNew(Date.now());
  const tab = search.tab === 'summen' || (search.tab === 'rekorde' && records) ? search.tab : 'grafiken';
  const fallback = stations.find(s => s.name === 'Amriswil') ?? stations[0];
  const charts: ChartState = { stationId: stationFromLink(stations, search.st) ?? fallback?.id ?? '', metric: search.m ?? 'temperature', range: search.r ?? 'day', anchor: search.a ?? today, from: search.f ?? today, to: search.t ?? today };
  const sums: SumState = { metric: initialSumMetric(search.sm), period: search.sp ?? 'today', anchor: search.sa ?? today, from: search.sf ?? today, to: search.su ?? today, tempStat: search.ss ?? 'avg', view: search.sv ?? 'map' };
  return <DashboardLayout title="Messwerte">
    <div ref={fitRef} data-station-product className="mx-auto max-w-6xl px-3 py-4 sm:px-8 sm:py-6">
      <Tabs value={tab} onValueChange={value => set({ tab: value === 'summen' || (value === 'rekorde' && records) ? value : 'grafiken' })}>
        <TabsList aria-label="Ansicht" className={`mb-4 grid h-12 w-full gap-1 bg-accent/10 p-1 ${records ? 'grid-cols-3' : 'grid-cols-2'}`}>
          <TabsTrigger value="grafiken" className="h-10 gap-1.5 text-sm data-[state=active]:bg-accent data-[state=active]:text-accent-foreground"><ChartLine className="size-4" />Grafiken</TabsTrigger>
          <TabsTrigger value="summen" className="h-10 gap-1.5 text-sm data-[state=active]:bg-accent data-[state=active]:text-accent-foreground"><Sigma className="size-4" />Summen</TabsTrigger>
          {records && <TabsTrigger value="rekorde" className="h-10 gap-1.5 text-sm data-[state=active]:bg-accent data-[state=active]:text-accent-foreground"><Trophy className="size-4" />Rekorde{fresh ? <span className="tile-new">Neu</span> : !recordsPublic(Date.now()) && <span className="rounded-full border border-current px-1.5 text-[10px] font-semibold opacity-80">{preview && !internal ? 'Vorschau' : 'intern'}</span>}</TabsTrigger>}
        </TabsList>
      </Tabs>
      {tab === 'rekorde' ? <StationRecords stations={stations} stationId={stationFromLink(stations, search.rs)} view={search.rk ?? 'warm'} year={search.ry} chartStationId={stationFromLink(stations, search.rc)} today={today} onView={rk => set({ rk })} onYear={ry => set({ ry })} onChartStation={rc => set({ rc })} onChange={id => { void navigate({ to: '.', search: prev => { const next = { ...prev }; if (id === 'region') delete next.rs; else next.rs = id; return readable(next); }, replace: true, resetScroll: false }); }} /> : tab === 'grafiken'
        ? <StationCharts stations={stations} state={charts} today={today} onChange={p => set({ ...(p.stationId ? { st: p.stationId } : {}), ...(p.metric ? { m: p.metric } : {}), ...(p.range ? { r: p.range } : {}), ...(p.anchor ? { a: p.anchor } : {}), ...(p.from ? { f: p.from } : {}), ...(p.to ? { t: p.to } : {}) })} />
        : <StationSums live={stations} state={sums} today={today} onChange={p => set({ ...(p.metric ? { sm: p.metric } : {}), ...(p.period ? { sp: p.period } : {}), ...(p.anchor ? { sa: p.anchor } : {}), ...(p.from ? { sf: p.from } : {}), ...(p.to ? { su: p.to } : {}), ...(p.tempStat ? { ss: p.tempStat } : {}), ...(p.view ? { sv: p.view } : {}) })} />}
    </div>
  </DashboardLayout>;
}
