import { createFileRoute, Link } from '@tanstack/react-router';
import { X } from 'lucide-react';
import { useAdminSession } from '@/components/admin/use-admin-session';
import { useAdminTheme } from '@/components/admin/use-admin-theme';
import { AdminThemeToggle } from '@/components/admin/theme-toggle';
import { Button } from '@/components/ui/button';
import { StationRankings } from '@/components/stations/station-rankings';
import { CurrentStationMap } from '@/components/stations/current-station-map';
import { RANK_PERIODS, type RankPeriod } from '@/lib/station-ranking';
import { zurichDay } from '@/lib/station-extremes';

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
