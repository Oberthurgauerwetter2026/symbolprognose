import { createFileRoute, Link } from '@tanstack/react-router';
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { getMorphCard, setMorphCard } from '@/lib/card-morph';
import { describeHomeClick, rememberHomeAnchor, restoreHomePosition, takeHomeReturn, type HomeAnchor } from '@/lib/home-return';
import { ArrowUpRight, MapPin, Search, Droplets, Snowflake, TriangleAlert } from 'lucide-react';
import { DashboardLayout } from '@/components/dashboard-layout';
import { RegionExtras, ExtrasFooter } from '@/components/region-extras';
import { Button } from '@/components/ui/button';
import { WeatherReportTile } from '@/components/weather-report-view';
import { OverviewWeatherSymbol } from '@/components/overview-weather-symbol';
import { OverviewHourlyForecast } from '@/components/overview-hourly-forecast';
import { LocationSearch } from '@/components/location-search';
import { TickerTilePreview } from '@/components/ticker/ticker-view';
import { LazyRegionMap, preloadRegionMap } from '@/components/maps/lazy-maps';
import { MapSkeleton } from '@/components/maps/map-skeleton';
import { useIsDesktop } from '@/hooks/use-desktop';
import { regionForecastQuery } from '@/lib/map-queries';
import { tickerQuery } from '@/lib/ticker-query';
import { visiblePosts } from '@/lib/ticker';
import { HOME_POSITION_OPTIONS, previousPlaceName, readHomeLocation, resolveHomePlaceName, saveHomeLocation, type HomeLocation } from '@/lib/home-location';
import { weatherReportQuery } from '@/lib/weather-report.functions';
import { getStationExtremes } from '@/lib/station-extremes.functions';
import { nearestLiveStation } from '@/lib/weather-overview';
import { listWarnings } from '@/lib/warnings.functions';
import { regionIdForPoint } from '@/lib/warnings-lookup';
import { pickHomeWarning } from '@/lib/home-warning';
import { getHazard, LEVELS, type HazardId, type WarnLevel } from '@/lib/warnings-config';
import { SPOTS } from '@/data/spots';
import { APP_MANIFEST_LINK } from '@/lib/pwa-links';
import { LivePreview } from '@/components/live-preview';
import { SeriesPreview } from '@/components/stations/series-preview';
import { RadarPreview, SatellitePreview, StationPreview, WarningPreview, WindPreview } from '@/components/tile-previews';

const stationsQuery = () => queryOptions({ queryKey: ['overview-stations'], queryFn: () => getStationExtremes(), staleTime: 60000, refetchInterval: 120000 });
const warningsQuery = () => queryOptions({ queryKey: ['overview-warnings'], queryFn: () => listWarnings({ data: { includeTest: true } }), staleTime: 30000, refetchInterval: 60000 });

const DESKTOP_QUERY = '(min-width: 1024px)';

export const Route = createFileRoute('/')({
  loader: async ({ context }) => {
    // Regionskarte gibt es nur auf dem Desktop: Code und Daten dort schon beim Seitenwechsel anstossen, ohne darauf zu warten.
    if (typeof window !== 'undefined' && window.matchMedia(DESKTOP_QUERY).matches) {
      preloadRegionMap();
      void context.queryClient.prefetchQuery(regionForecastQuery());
    }
    const [ticker] = await Promise.all([
      // Ticker reist als Loader-Daten mit, damit er schon in der ersten Auslieferung steht; ein Ausfall blockiert die Startseite nicht.
      context.queryClient.fetchQuery(tickerQuery()).catch(() => null),
      context.queryClient.ensureQueryData(stationsQuery()),
      context.queryClient.ensureQueryData(warningsQuery()),
      context.queryClient.ensureQueryData(weatherReportQuery()),
    ]);
    return { ticker };
  },
  head: () => ({ meta: [
    { title: 'Oberthurgauer Wetter · Dein Wetter. Ganz nah.' },
    { name: 'description', content: 'Aktuelle Temperaturen in deiner Nähe, Radar, Wind, Warnungen und der aktuelle Wetterbericht für den Oberthurgau.' },
    { property: 'og:title', content: 'Oberthurgauer Wetter · Dein Wetter. Ganz nah.' },
    { property: 'og:description', content: 'Lokale Messwerte, Wetterwarnungen, Animationen und Wetterbericht auf einen Blick.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ], links: [APP_MANIFEST_LINK] }),
  component: WeatherOverview,
});

function WeatherOverview() {
  const { data: stations } = useSuspenseQuery(stationsQuery());
  const { data: warnings } = useSuspenseQuery(warningsQuery());
  const { data: report } = useSuspenseQuery(weatherReportQuery());
  const [location, setLocation] = useState<HomeLocation | null>(null);
  const [previousLocation, setPreviousLocation] = useState(false);
  const cachedLocation = useRef<HomeLocation | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const locationRequest = useRef(0);
  const [morph, setMorph] = useState<string | null>(() => getMorphCard());
  const openCard = (path: string) => { setMorphCard(path); flushSync(() => setMorph(path)); };
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const nearest = location ? nearestLiveStation(stations, location.lat, location.lon) : null;
  const station = nearest?.station;
  function locate() {
    const request = ++locationRequest.current;
    setLocationError('');
    if (!navigator.geolocation) { setLocationError('Standort nicht verfügbar. Bitte einen Ort wählen.'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(async p => {
      if (request !== locationRequest.current) return;
      const next = { name: previousPlaceName(cachedLocation.current, p.coords.latitude, p.coords.longitude), lat: p.coords.latitude, lon: p.coords.longitude };
      setLocation(next); setPreviousLocation(false); setLocating(false);
      try { saveHomeLocation(window.localStorage, next, Date.now()); } catch { /* Storage can be unavailable. */ }
      const name = await resolveHomePlaceName(next.lat, next.lon);
      if (request !== locationRequest.current || !name) return;
      const resolved = { ...next, name };
      setLocation(resolved); cachedLocation.current = resolved;
      try { saveHomeLocation(window.localStorage, resolved, Date.now()); } catch { /* Storage can be unavailable. */ }
    }, error => {
      if (request !== locationRequest.current) return;
      setLocating(false);
      setLocationError(error.code === 1 ? 'Standort nicht freigegeben. Bitte einen Ort suchen.' : 'Standort momentan nicht ermittelbar. Bitte einen Ort suchen.');
    }, HOME_POSITION_OPTIONS);
  }
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has('embed')) { window.location.replace(`/embed/lokal${window.location.search}`); return; }
    // Desktop zeigt keinen Standortblock mehr – dort keine Standortabfrage auslösen.
    if (!window.matchMedia('(min-width: 1024px)').matches) {
      try {
        const cached = readHomeLocation(window.localStorage, Date.now());
        cachedLocation.current = cached;
        if (cached) { setLocation(cached); setPreviousLocation(true); }
      } catch { /* GPS still works if local storage is blocked. */ }
      locate();
    }
    return () => { locationRequest.current++; };
  }, []);
  // Nach dem Schliessen einer Kachel wieder an die Stelle, an der sie geöffnet wurde.
  const rootRef = useRef<HTMLDivElement>(null);
  const pendingReturn = useRef<HomeAnchor | null>(null);
  useLayoutEffect(() => {
    const target = takeHomeReturn() ?? pendingReturn.current;
    const root = rootRef.current;
    if (!target || !root) return;
    pendingReturn.current = target;
    return restoreHomePosition(root, target, () => { pendingReturn.current = null; });
  }, []);
  const warningCount = warnings.warnings.length;
  // Warnhinweis im Standortblock: Warnung am Ort zuerst, sonst die wichtigste der Region.
  const homeWarning = pickHomeWarning(warnings.warnings, location ? regionIdForPoint(location.lat, location.lon) : null);
  const homeWarningLevel = homeWarning ? LEVELS[Math.max(1, Math.min(3, Math.round(homeWarning.warning.level))) as WarnLevel] : null;
  const homeWarningText = homeWarning && homeWarningLevel ? `${homeWarning.warning.advisory ? `Vorinformation ${getHazard(homeWarning.warning.hazard as HazardId).label}` : getHazard(homeWarning.warning.hazard as HazardId).title} · ${homeWarningLevel.short}${homeWarning.local ? '' : ' · in der Region'}` : '';
  const desktop = useIsDesktop();
  // Eine einzige browserseitige Breitenprüfung reicht: keine zusätzliche Hydrations- oder Übergangssperre für die Karte.
  const queryClient = useQueryClient();
  // Erste Auslieferung kommt vom Server: Kartencode und Regionsdaten gleich nach dem Start anstossen, nicht erst mit der Karte.
  useEffect(() => {
    if (!desktop) return;
    preloadRegionMap();
    void queryClient.prefetchQuery(regionForecastQuery());
  }, [desktop, queryClient]);
  const loaded = Route.useLoaderData();
  const ticker = useQuery({ ...tickerQuery(), ...(loaded.ticker ? { initialData: loaded.ticker } : {}) });
  const tile = (path: string, extra = '') => `weather-product group${extra}${morph === path ? ' morph-card' : ''}`;
  const title = (text: string, hint: string) => <div className="p-3 sm:p-4"><h2 className="flex items-center justify-between gap-1 font-semibold">{text}<ArrowUpRight className="size-4 shrink-0 text-accent" /></h2><p className="mt-1 text-xs text-muted-foreground">{hint}</p></div>;
  const image = (preview: ReactNode) => <div className="weather-product-image">{preview}</div>;
  const iconPreview = (icon: ReactNode) => <div className="grid aspect-[1.45] place-items-center bg-(--overview-station) text-accent [&_svg]:size-10">{icon}</div>;
  const radarTile = (extra = '') => <Link to="/karten/radar" viewTransition onClick={() => openCard('/karten/radar')} className={tile('/karten/radar', extra)} aria-label="Radar und Nowcast öffnen">
    {image(<RadarPreview />)}
    {title('Radar', 'Messung & Nowcast')}
  </Link>;
  const windTile = <Link to="/karten/wind" viewTransition onClick={() => openCard('/karten/wind')} className={tile('/karten/wind')} aria-label="Windanimation öffnen">
    {image(<WindPreview />)}
    {title('Windanimation', 'Wind & Böen')}
  </Link>;
  const warnTile = <Link to="/karten/warnungen" viewTransition onClick={() => openCard('/karten/warnungen')} className={tile('/karten/warnungen')}>
    {image(<WarningPreview warnings={warnings.warnings} />)}
    {title('Warnungen', warnings.warning ? 'Momentan nicht verfügbar' : warningCount ? `${warningCount} aktive Meldungen` : 'Keine aktiven Warnungen')}
  </Link>;
  const stationTile = <Link to="/karten/messwerte" viewTransition onClick={() => openCard('/karten/messwerte')} className={tile('/karten/messwerte')} aria-label="Live-Messwerte öffnen">
    {image(<StationPreview stations={stations} />)}
    {title('Live-Messwerte', 'Temperatur · Wind · Regen')}
  </Link>;
  // Breite Kachel: die Kurve füllt die Zeilenhöhe, statt ein festes Seitenverhältnis zu erzwingen.
  const seriesTile = (extra = '') => <Link to="/karten/stationen" viewTransition onClick={() => openCard('/karten/stationen')} className={tile('/karten/stationen', ` wide-tile flex flex-col [&_.weather-product-image]:flex-1${extra}`)} aria-label="Messwerte öffnen: Grafiken und Summen">
    {image(<SeriesPreview stations={stations} />)}
    {title('Messwerte', 'Grafiken & Summen der Stationen')}
  </Link>;
  const satTile = <Link to="/karten/satellit" viewTransition onClick={() => openCard('/karten/satellit')} className={tile('/karten/satellit')}>{image(<SatellitePreview />)}{title('Satellit', 'Wolken über der Schweiz')}</Link>;
  const tickerPosts = ticker.data ? visiblePosts(ticker.data, Date.now()) : null;
  // Kachel als Fläche mit darübergelegtem Link: so bleibt «Foto / Video einsenden» ein eigener Link ohne verschachteltes <a>.
  const tickerTile = (extra = '') => <div className={tile('/ticker', ` ticker-tile relative flex flex-col${extra}`)}>
    <Link to="/ticker" viewTransition onClick={() => openCard('/ticker')} className="absolute inset-0 z-[1]" aria-label="Wetter-Ticker öffnen" />
    <div className="flex-1 bg-(--overview-station) p-4">{tickerPosts ? <TickerTilePreview posts={tickerPosts} /> : <p className="text-sm text-muted-foreground">Der Ticker ist momentan nicht erreichbar.</p>}</div>
    {title('Wetter-Ticker', tickerPosts?.length ? 'Neueste Meldungen' : 'Kurzmeldungen aus der Region')}
  </div>;
  return <DashboardLayout title="Oberthurgauer Wetter" subtitle="Dein Wetter. Ganz nah." headerAction={<><Button size="icon" variant="ghost" className="size-11 lg:hidden [&_svg]:size-7" title="Weiteren Ort suchen" aria-label="Weiteren Ort suchen" aria-expanded={searchOpen} onClick={() => setSearchOpen(open => !open)}><Search /></Button>{homeWarning && <Link to="/karten/warnungen" viewTransition onClick={() => openCard('/karten/warnungen')} title="Aktive Warnung – Warnkarte öffnen" aria-label={`${homeWarningText} – Warnkarte öffnen`} className="hidden h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold shadow-md ring-2 ring-white/70 lg:inline-flex" style={{ backgroundColor: LEVELS[3].color, color: LEVELS[3].textOnColor }}><TriangleAlert className="size-5 shrink-0" aria-hidden />Aktuelle Warnungen</Link>}</>}>
    <div ref={rootRef} onClickCapture={event => rememberHomeAnchor(describeHomeClick(event.currentTarget, event.target))} className="mx-auto max-w-6xl px-4 pb-8 pt-5 sm:px-8 sm:pt-8 lg:max-w-7xl">
     <div className="lg:grid lg:grid-cols-[minmax(0,1.75fr)_minmax(320px,1fr)] lg:items-stretch lg:gap-6">
      <div className="min-w-0 lg:flex lg:flex-col lg:pb-6">
      <section aria-label="Wetter an deinem Ort" className="pb-6 sm:pb-8 lg:hidden">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2"><MapPin className="size-4 shrink-0" /><h1 className="min-w-0 break-words font-display text-2xl font-semibold sm:text-4xl">{location?.name ?? (locating ? 'Standort wird ermittelt …' : 'Ort wählen')}</h1>{homeWarning && <Link to="/karten/warnungen" viewTransition onClick={() => openCard('/karten/warnungen')} title="Aktive Warnung – Warnkarte öffnen" aria-label={`${homeWarningText} – Warnkarte öffnen`} className="ml-1 grid size-9 shrink-0 place-items-center rounded-full shadow-md ring-2 ring-white/70" style={{ backgroundColor: LEVELS[3].color, color: LEVELS[3].textOnColor }}><TriangleAlert className="size-5" aria-hidden /></Link>}</div>
            {previousLocation && <p role="status" className="mt-1 text-xs text-muted-foreground">Letzter Standort{locating ? ' · wird überprüft …' : ''}</p>}
            <div className="mt-1 flex items-baseline"><span className="font-display text-4xl font-semibold tabular-nums">{station?.current != null ? `${station.current.toFixed(1)}°` : '—'}</span>{station?.rain != null && <span className="ml-3 flex items-center gap-1 text-sm font-medium tabular-nums" title="Niederschlag heute"><Droplets className="size-4 shrink-0" aria-hidden />{station.rain.toFixed(1)} mm heute</span>}</div>
            <p className="mt-2 text-xs text-muted-foreground">{station && nearest ? `Messstation ${station.name} · ${nearest.distance.toFixed(1)} km entfernt` : 'Momentan keine aktuelle Messung verfügbar.'}</p>
            {locationError && <p role="status" className="mt-2 text-xs text-destructive">{locationError}</p>}
          </div>
          <OverviewWeatherSymbol location={location} />
        </div>
        {searchOpen && <div className="weather-surface relative z-30 mt-3 rounded-md bg-card p-3"><LocationSearch onSelect={place => { locationRequest.current++; setLocation({ name: place.name, lat: place.latitude, lon: place.longitude }); setPreviousLocation(false); setLocating(false); setLocationError(''); setSearchOpen(false); }} /><div className="mt-3 flex flex-wrap gap-1">{SPOTS.map(spot => <Button key={spot.id} size="sm" variant="ghost" onClick={() => { locationRequest.current++; setLocation({ name: spot.name, lat: spot.lat, lon: spot.lon }); setPreviousLocation(false); setLocating(false); setLocationError(''); setSearchOpen(false); }}>{spot.name}</Button>)}</div></div>}
        <OverviewHourlyForecast location={location} onOpen={() => openCard('/karten/lokal')} morph={morph === '/karten/lokal'} />
      </section>

      <section aria-label="Symbolprognose der Region" className="weather-surface weather-map-open hidden flex-1 lg:block">
        {desktop ? <Suspense fallback={<MapSkeleton regionHeight />}><LazyRegionMap search filmstrip showWarnBanner={false} /></Suspense> : <MapSkeleton regionHeight />}
      </section>
      </div>
      <aside aria-label="Aktuell" className="hidden min-w-0 flex-col gap-4 pb-6 lg:flex">
        {radarTile(' flex flex-1 flex-col [&_.weather-product-image]:aspect-auto! [&_.weather-product-image]:min-h-44 [&_.weather-product-image]:flex-1')}
        <WeatherReportTile {...report} morph={morph === '/wetterbericht'} onOpen={() => openCard('/wetterbericht')} />
      </aside>
     </div>

      <section aria-label="Wetterprodukte" className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:hidden">
        {radarTile(' col-span-2')}{windTile}{warnTile}{stationTile}{satTile}{seriesTile(' col-span-2 [&_.weather-product-image]:aspect-[2.6]!')}{tickerTile(' col-span-2')}
      </section>
      <div className="lg:hidden"><WeatherReportTile {...report} morph={morph === '/wetterbericht'} onOpen={() => openCard('/wetterbericht')} /></div>

      <section aria-label="Weitere Wetterprodukte" className="hidden pb-6 lg:block"><h2 className="mb-4 text-lg font-semibold">Weitere Wetterprodukte</h2><div className="grid grid-cols-4 gap-4 [&>a:not(.wide-tile)>div:first-child]:aspect-[1.5]!">
        {stationTile}{windTile}{warnTile}
        {satTile}
        <Link to="/karten/niederschlag" viewTransition onClick={() => openCard('/karten/niederschlag')} className={tile('/karten/niederschlag')}>{image(desktop && <LivePreview src="/embed/niederschlag?clean=1" title="Niederschlagssummen" />)}{title('Regen & Schnee', 'Summen: gefallen und erwartet')}</Link>
        <Link to="/vertikalschnitt" viewTransition onClick={() => openCard('/vertikalschnitt')} className={tile('/vertikalschnitt')}>{iconPreview(<Snowflake />)}{title('SnowCast', 'Schneefallgrenze im Schnitt')}</Link>
        {seriesTile(' col-span-2 [&_.weather-product-image]:aspect-auto! [&_.weather-product-image]:min-h-32')}
        {tickerTile(' col-span-4')}
      </div></section>
      <section className="py-6 lg:hidden"><h2 className="mb-4 text-lg font-semibold">Mehr Wetter</h2><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Button asChild variant="outline" className="weather-dark h-14 justify-between px-3"><Link to="/karten/niederschlag"><span className="flex items-center gap-2"><Droplets />Regen & Schnee</span><ArrowUpRight /></Link></Button>
        <Button asChild variant="outline" className="weather-dark h-14 justify-between px-3"><Link to="/karten/region"><span className="flex items-center gap-2"><MapPin />Regionsprognose</span><ArrowUpRight /></Link></Button>
        <Button asChild variant="outline" className="weather-dark col-span-2 h-14 justify-between px-3 sm:col-span-1"><Link to="/vertikalschnitt"><span className="flex items-center gap-2"><Snowflake />SnowCast</span><ArrowUpRight /></Link></Button>
      </div></section>
      <RegionExtras onOpen={openCard} morph={morph} />
      <footer className="border-t border-border pt-5 text-xs text-muted-foreground"><ExtrasFooter /><span>Oberthurgauer Wetter · Messwerte: eigene Stationen, MeteoSchweiz · Karten: swisstopo</span></footer>
    </div>
  </DashboardLayout>;
}
