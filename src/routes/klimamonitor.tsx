import { useEffect, useRef, useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { PublicWeatherLayout } from '@/components/public-weather-layout';
import { ClimateMonitor } from '@/components/climate/climate-monitor';
import { ClimateOverview } from '@/components/climate/climate-overview';
import { climateQuery, climateRegionQuery } from '@/lib/climate-monitor.functions';
import { CLIMATE_MONITOR_RELEASE, recordsPreview, recordsPublic } from '@/lib/station-records-release';
import { hasStoredAdminLogin } from '@/components/admin/use-admin-session';
import { canonicalLink, ogUrl } from '@/lib/seo';

/** Station und Jahr leben in der Adresse; `preview=1` öffnet die Seite vor der Freigabe ohne Redaktionslogin. */
type Search = { st?: string; y?: number; preview?: boolean };
function parseSearch(raw: Record<string, unknown>): Search {
  const s: Search = {};
  if (typeof raw['st'] === 'string' && /^[0-9a-f-]{36}$/.test(raw['st'])) s.st = raw['st'];
  const y = Number(raw['y']); if (Number.isInteger(y) && y >= 1900 && y <= 2200) s.y = y;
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
    { title: 'Klimamonitor: Das Wetterjahr auf einen Blick · Oberthurgauer Wetter' },
    { name: 'description', content: 'Jahresmitteltemperatur, Sommer-, Hitze-, Frost- und Eistage, Niederschlag, Wind und die Extreme des Jahres im ganzen Oberthurgau und an jeder einzelnen Wetterstation.' },
    { property: 'og:title', content: 'Klimamonitor · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Das Wetterjahr im Oberthurgau auf einen Blick: Temperatur, Kenntage, Niederschlag, Wind und Extreme.' },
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
  // Das Jahr gehört zur Regionsübersicht; die gewählte Station folgt ihm und lädt erst nach einer Auswahl.
  const region = useQuery({ ...climateRegionQuery(search.y), enabled: open, placeholderData: prev => prev });
  const year = region.data?.year ?? null;
  const query = useQuery({ ...climateQuery(search.st, year ?? undefined), enabled: open && search.st !== undefined && year !== null, placeholderData: prev => prev });
  const set = (patch: Search) => { void navigate({ to: '.', search: prev => ({ ...prev, ...patch }), replace: true, resetScroll: false }); };
  const toStation = () => document.getElementById('klima-station')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  // Erst zur Station rollen, wenn ihr Bericht steht: vorher ist die Seite zu kurz, um sie an den oberen Rand zu holen.
  const wanted = useRef(false), shown = query.data?.station?.id === search.st && !query.isFetching;
  useEffect(() => { if (wanted.current && shown) { wanted.current = false; toStation(); } }, [shown, search.st]);
  const pick = (st: string) => { if (st === search.st && shown) { toStation(); return; } wanted.current = true; set({ st }); };
  return <PublicWeatherLayout title="Klimamonitor">
    <div className="mx-auto max-w-6xl px-3 py-4 sm:px-8 sm:py-6">
      {open
        ? <>
            <ClimateOverview data={region.data} pending={region.isPending} failed={region.isError || region.data?.failed === true} selected={search.st} onStation={pick} onYear={y => set({ y })} onRetry={() => { void region.refetch(); }} />
            <ClimateMonitor data={query.data} stations={region.data?.stations ?? []} stationId={search.st} year={year} pending={query.isPending} failed={query.isError || query.data?.failed === true}
              onStation={st => set({ st })} onRetry={() => { void query.refetch(); }} />
          </>
        : internal === false && <p role="status" className="py-16 text-center text-sm text-muted-foreground">Der Klimamonitor ist noch in Arbeit und wird bald freigeschaltet.</p>}
    </div>
  </PublicWeatherLayout>;
}
