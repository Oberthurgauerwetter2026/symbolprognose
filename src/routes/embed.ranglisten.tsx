import { createFileRoute } from '@tanstack/react-router';
import { StationRankings } from '@/components/stations/station-rankings';
import { CurrentStationMap } from '@/components/stations/current-station-map';
import { RANK_PERIODS, type RankPeriod } from '@/lib/station-ranking';
import { zurichDay } from '@/lib/station-extremes';

/** Ranglisten samt aktueller Stationskarte zum Einbetten in die eigene Wetter-Arbeitsfläche: nirgends verlinkt, ohne Anmeldung, weil ein fremdes Fenster die Redaktionsanmeldung nicht kennt. */
export const Route = createFileRoute('/embed/ranglisten')({
  staticData: { sitemap: false },
  ssr: false,
  validateSearch: (raw: Record<string, unknown>): { rp?: RankPeriod } => {
    const rp = RANK_PERIODS.find(item => item === raw['rp']);
    return rp ? { rp } : {};
  },
  head: () => ({ meta: [
    { title: 'Ranglisten der Stationen · Oberthurgauer Wetter' },
    { name: 'description', content: 'Aktuelle Messwerte und Ranglisten der Wetterstationen im Oberthurgau für heute, gestern und den laufenden Monat.' },
    { property: 'og:title', content: 'Ranglisten der Stationen · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Aktuelle Messwerte und Ranglisten der Wetterstationen im Oberthurgau.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
    { name: 'robots', content: 'noindex, nofollow' },
  ] }),
  component: EmbedRankingsPage,
});

function EmbedRankingsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return <main className="min-h-svh bg-background p-3 text-foreground sm:p-4">
    <h1 className="sr-only">Ranglisten der Stationen</h1>
    <CurrentStationMap />
    <StationRankings period={search.rp ?? 'today'} today={zurichDay(Date.now())} onChange={rp => { void navigate({ to: '.', search: { rp }, replace: true, resetScroll: false }); }} />
  </main>;
}
