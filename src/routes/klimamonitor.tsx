import { useEffect, useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, MapPin } from 'lucide-react';
import { PublicWeatherLayout } from '@/components/public-weather-layout';
import { ClimateMonitor } from '@/components/climate/climate-monitor';
import { ClimateHead, ClimateOverview } from '@/components/climate/climate-overview';
import { climateQuery, climateRegionQuery } from '@/lib/climate-monitor.functions';
import { selectChronicleMonth } from '@/lib/climate-chronicle';
import { CLIMATE_MONITOR_RELEASE, recordsPreview, recordsPublic } from '@/lib/station-records-release';
import { hasStoredAdminLogin } from '@/components/admin/use-admin-session';
import { canonicalLink, ogUrl } from '@/lib/seo';

/** Station, Jahr, Monat und aufgeklappte Details leben in der Adresse; `preview=1` öffnet die Seite vor der Freigabe. */
type Search = { st?: string; y?: number; m?: number | 'jahr'; v?: 'station'; preview?: boolean };
function parseSearch(raw: Record<string, unknown>): Search {
  const s: Search = {};
  if (typeof raw['st'] === 'string' && /^[0-9a-f-]{36}$/.test(raw['st'])) s.st = raw['st'];
  const y = Number(raw['y']); if (Number.isInteger(y) && y >= 1900 && y <= 2200) s.y = y;
  if (raw['m'] === 'jahr') s.m = 'jahr';
  else { const m = Number(raw['m']); if (Number.isInteger(m) && m >= 1 && m <= 12) s.m = m; }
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
    { name: 'description', content: 'Monatskarten und Jahresbilanz für Temperatur und Niederschlag im Oberthurgau, mit standortbezogenen langjährigen Schnitten und aufklappbaren Stationsdetails.' },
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
  const year = region.data?.year ?? null;
  const month = region.data ? selectChronicleMonth(region.data.running, region.data.months, search.m) : null;
  const detailsOpen = search.v === 'station';
  // Der aufgeklappte Bericht öffnet nie leer: ohne gewählte Station zeigt er die erste der Region.
  const st = search.st ?? (detailsOpen ? region.data?.stations[0]?.id : undefined);
  const query = useQuery({ ...climateQuery(st, year ?? undefined), enabled: open && detailsOpen && st !== undefined && year !== null, placeholderData: prev => prev });
  const show = (patch: { st?: string; y?: number; m?: number | 'jahr' | null; details?: boolean }) => {
    void navigate({ to: '.', replace: true, resetScroll: false, search: prev => {
      const next: Search = { ...prev };
      if (patch.y !== undefined) { next.y = patch.y; delete next.m; }
      if (patch.m !== undefined) { if (patch.m === null) delete next.m; else next.m = patch.m; }
      if (patch.st !== undefined) next.st = patch.st;
      if (patch.details !== undefined) { if (patch.details) next.v = 'station'; else delete next.v; }
      return next;
    } });
  };
  const detail = (id?: string) => {
    show({ ...(id ? { st: id } : {}), details: true });
    document.getElementById('klima-details')?.scrollIntoView({ block: 'start' });
  };
  return <PublicWeatherLayout title="Klimamonitor">
    <div id="klima-kopf" className="mx-auto max-w-6xl scroll-mt-4 px-3 py-4 sm:px-8 sm:py-6">
      {open
        ? <>
            <ClimateHead years={region.data?.years ?? []} year={year} onYear={y => show({ y })} />
            <ClimateOverview data={region.data} month={month} pending={region.isPending} failed={region.isError || region.data?.failed === true} selected={search.st}
              onMonth={m => show({ m })} onYear={() => show({ m: 'jahr' })} onStation={detail} onRetry={() => { void region.refetch(); }} />

            <section id="klima-details" aria-label="Stationen im Detail" className="mt-6 scroll-mt-4 border-t border-white/15 pt-3">
              <button type="button" aria-expanded={detailsOpen} aria-controls="klima-stationendetails" onClick={() => detailsOpen ? show({ details: false }) : detail()}
                className="flex w-full items-center gap-3 rounded-lg bg-card px-4 py-3 text-left shadow-md outline-hidden hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-white/70">
                <MapPin className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 grow"><span className="block text-sm font-semibold">Stationen im Detail</span><span className="mt-0.5 block text-xs text-muted-foreground">Kenntage, Extreme und Grafiken einer Station aufklappen</span></span>
                <ChevronDown className={`size-5 shrink-0 text-muted-foreground transition-transform ${detailsOpen ? 'rotate-180' : ''}`} aria-hidden />
              </button>
              {detailsOpen && <div id="klima-stationendetails" className="mt-3">
                <ClimateMonitor data={query.data} stations={region.data?.stations ?? []} stationId={st} pending={query.isPending} failed={query.isError || query.data?.failed === true}
                  onStation={id => show({ st: id, details: true })} onRetry={() => { void query.refetch(); }} />
              </div>}
            </section>
          </>
        : internal === false && <p role="status" className="py-16 text-center text-sm text-muted-foreground">Der Klimamonitor ist noch in Arbeit und wird bald freigeschaltet.</p>}
    </div>
  </PublicWeatherLayout>;
}
