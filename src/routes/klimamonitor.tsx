import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { PublicWeatherLayout } from '@/components/public-weather-layout';
import { ClimateMonitor } from '@/components/climate/climate-monitor';
import { ClimateHead, ClimateOverview } from '@/components/climate/climate-overview';
import { ClimateYearsComparison } from '@/components/climate/climate-years';
import { climateQuery, climateRegionQuery, climateYearsQuery } from '@/lib/climate-monitor.functions';
import { chronicleAnnualView, regionalClimateYear, regionalClimateYears, selectChronicleMonth } from '@/lib/climate-chronicle';
import { regionSummary } from '@/lib/climate-region';
import { CLIMATE_MONITOR_RELEASE, recordsPreview, recordsPublic } from '@/lib/station-records-release';
import { hasStoredAdminLogin } from '@/components/admin/use-admin-session';
import { canonicalLink, ogUrl } from '@/lib/seo';

/** Station, Jahr, Monat und aufgeklappte Zusatzgrafiken leben in der Adresse; `preview=1` öffnet die Seite vor der Freigabe. */
type Search = { st?: string; y?: number; m?: number | 'jahr'; v?: 'station'; preview?: boolean };
function parseSearch(raw: Record<string, unknown>): Search {
  const s: Search = {};
  if (typeof raw['st'] === 'string' && /^[0-9a-f-]{36}$/.test(raw['st'])) s.st = raw['st'];
  const y = Number(raw['y']); if (Number.isInteger(y) && y >= 1900 && y <= 2200) s.y = regionalClimateYear(y);
  if (raw['m'] === 'jahr') s.m = 'jahr';
  else { const m = Number(raw['m']); if (Number.isInteger(m) && m >= 0 && m <= 11) s.m = m; }
  if (raw['v'] === 'station') s.v = 'station';
  if (recordsPreview(raw['preview'])) s.preview = true;
  return s;
}

export const Route = createFileRoute('/klimamonitor')({
  // Vor der Freigabe weder in der Sitemap noch im Suchindex.
  staticData: { sitemap: false },
  ssr: false,
  validateSearch: parseSearch,
  head: () => { const open = recordsPublic(Date.now(), CLIMATE_MONITOR_RELEASE); return { meta: [
    ogUrl('/klimamonitor'),
    { title: 'Klimamonitor: Monate und Jahr im Vergleich · Oberthurgauer Wetter' },
    { name: 'description', content: 'Monatskarten und Jahresbilanz für Temperatur und Niederschlag im Oberthurgau, mit standortbezogenen langjährigen Schnitten und aufklappbaren Stationsgrafiken.' },
    { property: 'og:title', content: 'Klimamonitor · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Die Monatschronik des Oberthurgaus: Temperatur und Niederschlag im Vergleich mit dem langjährigen Schnitt, dazu die Jahresbilanz.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
    ...(open ? [] : [{ name: 'robots', content: 'noindex' }]),
  ], links: [canonicalLink('/klimamonitor')] }; },
  component: ClimatePage,
});

function ClimatePage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [internal, setInternal] = useState<boolean | null>(null);
  useEffect(() => { setInternal(hasStoredAdminLogin()); }, []);
  const open = recordsPublic(Date.now(), CLIMATE_MONITOR_RELEASE) || search.preview === true || internal === true;
  // Eine Jahresabfrage liefert zugleich alle Monatskarten; die Monatswahl benötigt keinen neuen Datenlauf.
  const region = useQuery({ ...climateRegionQuery(search.y), enabled: open, placeholderData: prev => prev });
  const yearsComparison = useQuery({ ...climateYearsQuery(), enabled: open });
  const year = region.data?.year ?? null;
  const month = region.data ? selectChronicleMonth(region.data.running, region.data.months, search.m) : null;
  const annual = region.data ? chronicleAnnualView(region.data.running, region.data.months, search.m) : search.m === 'jahr';
  const detailsOpen = search.v === 'station';
  const [chartsOpen, setChartsOpen] = useState(false);
  // Die regionale Jahresbilanz bleibt sichtbar; Stationsdetails laden erst beim Aufklappen.
  const st = search.st ?? region.data?.stations[0]?.id;
  const query = useQuery({ ...climateQuery(st, year ?? undefined), enabled: open && detailsOpen && st !== undefined && year !== null, placeholderData: prev => prev });
  const show = (patch: { st?: string; y?: number; m?: number | null; details?: boolean }) => {
    void navigate({ to: '.', replace: true, resetScroll: false, search: prev => {
      const next: Search = { ...prev };
      if (patch.y !== undefined) { next.y = regionalClimateYear(patch.y); delete next.m; }
      if (patch.m !== undefined) { if (patch.m === null) next.m = 'jahr'; else next.m = patch.m; }
      if (patch.st !== undefined) next.st = patch.st;
      if (patch.details !== undefined) { if (patch.details) next.v = 'station'; else delete next.v; }
      return next;
    } });
  };
  const detail = (id?: string) => {
    show({ ...(id ? { st: id } : {}), details: true });
    document.getElementById('klima-stationsdetails')?.scrollIntoView({ block: 'start' });
  };
  const annualSummary = region.data?.region && year !== null ? regionSummary(region.data.region, year, region.data.running) : null;
  return <PublicWeatherLayout title="Klimamonitor">
    <div id="klima-kopf" className="mx-auto max-w-6xl scroll-mt-4 px-3 py-4 sm:px-8 sm:py-6">
      {open
        ? <>
            <ClimateHead years={regionalClimateYears(region.data?.years ?? [])} year={year} onYear={y => show({ y })} />
            <ClimateOverview data={region.data} month={month} annual={annual} pending={region.isPending} failed={region.isError || region.data?.failed === true} selected={st}
              onMonth={m => show({ m })} onStation={detail} onRetry={() => { void region.refetch(); }} />
            <ClimateYearsComparison data={yearsComparison.data} pending={yearsComparison.isPending} selectedYear={year} onYear={y => show({ y })} />

            <section id="klima-jahresbilanz" aria-label="Jahresbilanz" className="mt-8 scroll-mt-4 border-t border-white/35 pt-6">
              <div className="rounded-lg border-l-4 border-white/50 bg-card px-4 py-5 shadow-md sm:px-6 sm:py-6">
                <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">Jahresbilanz{year !== null ? ` ${year}` : ''}</h2>
                {region.data && <p className="mt-1 text-xs text-muted-foreground sm:text-sm">{region.data.running ? `Zwischenstand${region.data.through ? ` bis ${region.data.through.split('-').reverse().join('.')}` : ''}` : 'Abgeschlossene Jahresbilanz'}</p>}
                {annualSummary && <div className="mt-4 border-t border-white/15 pt-4" data-testid="climate-summary">
                  <p className="text-xl font-semibold leading-snug text-card-foreground sm:text-2xl">{annualSummary}</p>
                </div>}
              </div>
            </section>

            <section id="klima-stationsdetails" className="mt-4 scroll-mt-4">
              <button type="button" aria-expanded={detailsOpen} aria-controls="klima-stationsbericht" onClick={() => show({ details: !detailsOpen })} className="flex w-full items-center justify-between gap-3 rounded-lg bg-card px-4 py-3 text-left font-semibold shadow-md focus-visible:ring-2 focus-visible:ring-ring">
                <span>Stationen im Detail</span><ChevronDown className={`size-5 shrink-0 text-muted-foreground transition-transform ${detailsOpen ? 'rotate-180' : ''}`} aria-hidden />
              </button>
              {detailsOpen && <div id="klima-stationsbericht" className="mt-3"><ClimateMonitor data={query.data} stations={region.data?.stations ?? []} stationId={st} pending={query.isPending} failed={query.isError || query.data?.failed === true}
                onStation={id => show({ st: id })} onRetry={() => { void query.refetch(); }} chartsOpen={chartsOpen} onToggleCharts={() => setChartsOpen(prev => !prev)} /></div>}
            </section>
          </>
        : internal === false && <p role="status" className="py-16 text-center text-sm text-muted-foreground">Der Klimamonitor ist noch in Arbeit und wird bald freigeschaltet.</p>}
    </div>
  </PublicWeatherLayout>;
}
