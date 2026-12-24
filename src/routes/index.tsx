import { createFileRoute, Link, useHydrated } from '@tanstack/react-router';
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { Fragment, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { getMorphCard, setMorphCard } from '@/lib/card-morph';
import { describeHomeClick, notifyHomeShown, rememberHomeAnchor, rememberHomeTab, restoreHomePosition, takeHomeReturn, type HomeAnchor } from '@/lib/home-return';
import { BookOpen, Camera, Ellipsis, Heart, House, Images, Map as MapIcon, Mail, MessageSquareText, Newspaper, Scale, MapPin, LocateFixed, Search, Share2, Smartphone, Droplets, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { SITE_URL } from '@/lib/site-url';
import { DashboardLayout } from '@/components/dashboard-layout';
import { PartnersFooter } from '@/components/site/partners-footer';
import { AnnouncementPopup } from '@/components/site/announcement-popup';
import { ChristmasFlight } from '@/components/site/christmas-flight';
import { WebcamTile } from '@/components/webcam-tile';
import { articleCardsQuery, christmasFlightQuery, homeLayoutQuery, newsCardsQuery, partnersQuery, whiteChristmasQuery } from '@/lib/site-content.functions';
import { WhiteChristmasTile } from '@/components/site/white-christmas-tile';
import { isNewTile, normalizeLayout, tileSpan, type LayoutMode, type Tile, type TileId } from '@/lib/tile-layout';
import { useUnseenWarningCount } from '@/hooks/use-unseen-warnings';
import { HOME_TABS, HOME_TAB_NAMES, parseHomeTab, tabTiles, type HomeTab } from '@/lib/home-tabs';
import galleryPhoto from '@/assets/region-galerie-1.jpg.asset.json';
import shareLogo from '@/assets/oberthurgauer-wetter-teilen.png.asset.json';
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
import { HomeLocationSelection, previousPlaceName, readHomeLocation, resolveHomePlace, saveHomeLocation, type HomeLocation } from '@/lib/home-location';
import { PRECISE_ACCURACY_M, UNKNOWN_ACCURACY_M, accuracyHint, formatAccuracy, judgeFix, keepsPlaceName, measurePosition, type FixVerdict, type PositionFix } from '@/lib/home-position';
import { markLiveDenied, publishLiveFix } from '@/lib/live-position';
import { weatherReportQuery } from '@/lib/weather-report.functions';
import { getStationExtremes } from '@/lib/station-extremes.functions';
import { nearestLiveStation } from '@/lib/weather-overview';
import { listWarnings } from '@/lib/warnings.functions';
import { regionIdForPoint } from '@/lib/warnings-lookup';
import { pickHomeWarning } from '@/lib/home-warning';
import { getHazard, LEVELS, type HazardId, type WarnLevel } from '@/lib/warnings-config';
import { SPOTS } from '@/data/spots';
import { APP_MANIFEST_LINK } from '@/lib/pwa-links';
import { SeriesPreview } from '@/components/stations/series-preview';
import { RadarPreview, RegionPreview, SatellitePreview, StationPreview, SumsPreview, WarningPreview, WindPreview } from '@/components/tile-previews';
import { SnowPreview } from '@/components/snowcast/snow-preview';
import { canonicalLink, ogUrl } from '@/lib/seo';

const stationsQuery = () => queryOptions({ queryKey: ['overview-stations'], queryFn: () => getStationExtremes(), staleTime: 60000, refetchInterval: 120000 });
const warningsQuery = () => queryOptions({ queryKey: ['overview-warnings'], queryFn: () => listWarnings({ data: { includeTest: true } }), staleTime: 30000, refetchInterval: 60000 });

const DESKTOP_QUERY = '(min-width: 1024px)';

const TAB_ICONS: Record<HomeTab, ReactNode> = { home: <House aria-hidden />, karten: <MapIcon aria-hidden />, region: <Images aria-hidden />, mehr: <Ellipsis aria-hidden /> };

function HomeTabbarPortal({ children }: { children: ReactNode }) {
  const hydrated = useHydrated();
  // Outside main's clipping/scroll layers; retain React context and route state.
  return hydrated ? createPortal(children, document.body) : null;
}

export const Route = createFileRoute('/')({
  staticData: { sitemap: true },
  // Reiter der Handy-Startseite; Home bleibt ohne Parameter.
  validateSearch: (search: Record<string, unknown>): { reiter?: Exclude<HomeTab, 'home'> | undefined } => {
    const tab = parseHomeTab(search['reiter']);
    return tab === 'home' ? {} : { reiter: tab };
  },
  loader: async ({ context }) => {
    // Regionskarte gibt es nur auf dem Desktop: Code und Daten dort schon beim Seitenwechsel anstossen, ohne darauf zu warten.
    if (typeof window !== 'undefined' && window.matchMedia(DESKTOP_QUERY).matches) {
      preloadRegionMap();
      void context.queryClient.prefetchQuery(regionForecastQuery());
    }
    const [ticker, layout, partners, christmas] = await Promise.all([
      // Ticker reist als Loader-Daten mit, damit er schon in der ersten Auslieferung steht; ein Ausfall blockiert die Startseite nicht.
      context.queryClient.ensureQueryData(tickerQuery()).catch(() => null),
      // Veröffentlichte Kachel-Anordnung; fällt sie aus, gilt die Standardanordnung.
      context.queryClient.ensureQueryData(homeLayoutQuery()).catch(() => null),
      context.queryClient.ensureQueryData(partnersQuery()).catch(() => null),
      // Weihnachtskachel der Redaktion; fällt sie aus, fehlt nur die Kachel.
      context.queryClient.ensureQueryData(whiteChristmasQuery()).catch(() => null),
      context.queryClient.ensureQueryData(stationsQuery()),
      context.queryClient.ensureQueryData(warningsQuery()),
      context.queryClient.ensureQueryData(weatherReportQuery()),
    ]);
    return { ticker, layout, partners, christmas };
  },
  head: () => ({ meta: [
    ogUrl('/'),
    { title: 'Oberthurgauer Wetter · Dein Wetter. Ganz nah.' },
    { name: 'description', content: 'Wetter für Amriswil, Arbon, Romanshorn und den ganzen Oberthurgau: Live-Messwerte, Regenradar, Lokalprognose, Warnungen und Wetterbericht.' },
    { property: 'og:title', content: 'Oberthurgauer Wetter · Dein Wetter. Ganz nah.' },
    { property: 'og:description', content: 'Dein Wetter. Ganz nah. Lokale Messwerte, Regenradar, Warnungen und Wetterbericht für den Oberthurgau auf einen Blick.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
    { property: 'og:image', content: `${SITE_URL}${shareLogo.url}` },
    { property: 'og:image:width', content: '1200' },
    { property: 'og:image:height', content: '630' },
    { property: 'og:image:alt', content: 'Oberthurgauer Wetter – Logo mit Sonne, Wolke und Regentropfen' },
    { name: 'twitter:image', content: `${SITE_URL}${shareLogo.url}` },
    { name: 'twitter:image:alt', content: 'Oberthurgauer Wetter – Logo mit Sonne, Wolke und Regentropfen' },
  ], links: [canonicalLink('/'), APP_MANIFEST_LINK] }),
  component: WeatherOverview,
});

const LOCATION_DEBUG_KEY = 'owt-location-debug';
const LOCATION_RECHECK_MS = 2 * 60_000;
const FIX_VERDICT: Record<FixVerdict, string> = { adopt: 'übernommen', refine: 'bestätigt', ignore: 'verworfen (zu ungenau)' };

const MORE_ROWS = [
  { id: 'unterstuetzen', to: '/unterstuetzen', icon: <Heart aria-hidden />, name: 'Unterstützen', hint: 'TWINT oder Überweisung' },
  { id: 'wissenswertes', to: '/wissenswertes', icon: <BookOpen aria-hidden />, name: 'Wissenswertes', hint: 'Wetter einfach erklärt' },
  { id: 'gaestebuch', to: '/gaestebuch', icon: <MessageSquareText aria-hidden />, name: 'Gästebuch', hint: 'Grüsse und Rückmeldungen' },
  { id: 'kontakt', to: '/kontakt', icon: <Mail aria-hidden />, name: 'Kontakt', hint: 'Nachricht an die Wetterredaktion' },
  { id: null, to: '/impressum', icon: <Scale aria-hidden />, name: 'Impressum', hint: 'Angaben zum Angebot' },
] as const;

function WeatherOverview() {
  const tab: HomeTab = Route.useSearch().reiter ?? 'home';
  // Angetippter Reiter federt einmal; nur durch Antippen, nicht beim Laden der Seite.
  const [bounce, setBounce] = useState<HomeTab | null>(null);
  // Für das X der Detailseiten merken; beim Reiterwechsel oben beginnen (nicht beim ersten Aufbau: dort gilt die Rückkehrstelle).
  const shownTab = useRef(tab);
  useLayoutEffect(() => {
    rememberHomeTab(tab);
    if (shownTab.current !== tab) { shownTab.current = tab; window.scrollTo({ top: 0, behavior: 'instant' }); }
  }, [tab]);
  const { data: stations } = useSuspenseQuery(stationsQuery());
  const { data: warnings } = useSuspenseQuery(warningsQuery());
  const { data: report } = useSuspenseQuery(weatherReportQuery());
  const { data: christmasFlight } = useQuery(christmasFlightQuery());
  const [location, setLocation] = useState<HomeLocation | null>(null);
  const [previousLocation, setPreviousLocation] = useState(false);
  const locationSelection = useRef(new HomeLocationSelection());
  const [manualLocation, setManualLocation] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [homeNight, setHomeNight] = useState<number | null>(null);
  // Die Seitenfarbe liegt über dem Ortsbereich (html, Kopfzeile), darum trägt die Wurzel den Anteil.
  useLayoutEffect(() => {
    if (homeNight === null) return;
    const root = document.documentElement;
    root.style.setProperty('--home-night', `${homeNight}%`);
    return () => { root.style.removeProperty('--home-night'); };
  }, [homeNight]);
  const [sharing, setSharing] = useState(false);
  const sharePending = useRef(false);
  async function shareSite(app: boolean) {
    if (sharePending.current) return;
    sharePending.current = true;
    setSharing(true);
    const url = `${SITE_URL}/`;
    const text = app
      ? 'Oberthurgauer Wetter als App: Dein Wetter. Ganz nah.'
      : 'Dein Wetter. Ganz nah. – Aktuelles Wetter aus dem Oberthurgau.';
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: 'Oberthurgauer Wetter · Dein Wetter. Ganz nah.', text, url });
      } else {
        await navigator.clipboard.writeText(url);
        toast.success('Link kopiert');
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        toast.error('Teilen ist auf diesem Gerät momentan nicht möglich.');
      }
    } finally {
      sharePending.current = false;
      setSharing(false);
    }
  }
  const locationRequest = useRef(0);
  const stopMeasuring = useRef<(() => void) | null>(null);
  // Geltende Messung und die Stelle, an der der Ortsname bestimmt wurde (gegen Springen zwischen Nachbarorten).
  const acceptedFix = useRef<PositionFix | null>(null);
  const nameAnchor = useRef<PositionFix | null>(null);
  const nameLookup = useRef(0);
  const [locationNote, setLocationNote] = useState('');
  // Vorübergehende Prüfanzeige der Standortbestimmung: fünfmal kurz nacheinander auf den Ortsnamen tippen.
  const [locationDebug, setLocationDebug] = useState<{ fix: PositionFix; verdict: FixVerdict; provider: string } | null>(null);
  const [debugOpen, setDebugOpen] = useState(false);
  const debugTaps = useRef<number[]>([]);
  function tapPlaceName() {
    const now = Date.now();
    debugTaps.current = [...debugTaps.current.filter(t => now - t < 3000), now];
    if (debugTaps.current.length < 5) return;
    debugTaps.current = [];
    setDebugOpen(open => {
      try { window.localStorage.setItem(LOCATION_DEBUG_KEY, open ? '0' : '1'); } catch { /* Anzeige gilt dann nur bis zum Neuladen. */ }
      return !open;
    });
  }
  const [morph, setMorph] = useState<string | null>(() => getMorphCard());
  const openCard = (path: string) => { setMorphCard(path); flushSync(() => setMorph(path)); };
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const nearest = location ? nearestLiveStation(stations, location.lat, location.lon) : null;
  const station = nearest?.station;
  function cancelLocate() {
    locationRequest.current++;
    stopMeasuring.current?.();
    stopMeasuring.current = null;
  }
  function storeDevice(place: HomeLocation) {
    setLocation(place); locationSelection.current.device = place; setPreviousLocation(false);
    try { saveHomeLocation(window.localStorage, place, Date.now()); } catch { /* Storage can be unavailable. */ }
  }
  async function applyFix(fix: PositionFix, request: number) {
    const verdict = judgeFix(acceptedFix.current, fix, Date.now());
    setLocationDebug(previous => ({ fix, verdict, provider: previous?.provider ?? '–' }));
    const previous = locationSelection.current.device;
    if (verdict === 'ignore') return;
    const held = previous !== null && keepsPlaceName(nameAnchor.current, fix);
    let shown: HomeLocation;
    if (verdict === 'refine' && acceptedFix.current && previous) {
      // Gleiche Stelle, nur besser oder neu bestätigt: Koordinaten und Wetterabfragen bleiben stehen.
      acceptedFix.current = { ...acceptedFix.current, accuracy: Math.min(acceptedFix.current.accuracy, fix.accuracy), at: fix.at };
      shown = { ...previous, accuracy: acceptedFix.current.accuracy, fixedAt: fix.at };
    } else {
      acceptedFix.current = fix;
      shown = { name: held ? previous.name : previousPlaceName(previous, fix.lat, fix.lon), lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy, fixedAt: fix.at };
    }
    storeDevice(shown);
    if (held) return;
    const point = acceptedFix.current;
    const lookup = ++nameLookup.current;
    const place = await resolveHomePlace(point.lat, point.lon);
    // Nur die Abfrage zur zuletzt übernommenen Messung darf den Namen setzen – nie eine ältere oder abgebrochene.
    if (request !== locationRequest.current || lookup !== nameLookup.current || !place) return;
    nameAnchor.current = point;
    setLocationDebug(current => current && { ...current, provider: place.provider });
    storeDevice({ ...(locationSelection.current.device ?? shown), name: place.name });
  }
  function locate() {
    if (stopMeasuring.current) return;
    const request = ++locationRequest.current;
    setLocationError('');
    if (!navigator.geolocation) { setLocationError('Standort nicht verfügbar. Bitte einen Ort wählen.'); return; }
    setLocating(true);
    stopMeasuring.current = measurePosition({
      onFix: fix => { publishLiveFix(fix); if (request === locationRequest.current) void applyFix(fix, request); },
      onEnd: (best, denied) => {
        if (request !== locationRequest.current) return;
        stopMeasuring.current = null;
        if (denied) markLiveDenied();
        setLocating(false);
        setLocationNote(accuracyHint(best?.accuracy ?? null));
        if (best && best.accuracy <= PRECISE_ACCURACY_M) setPreviousLocation(false);
        if (!best) setLocationError(locationSelection.current.device ? '' : denied ? 'Standort nicht freigegeben. Bitte einen Ort suchen.' : 'Standort momentan nicht ermittelbar. Bitte einen Ort suchen.');
      },
    });
  }
  function chooseLocation(place: HomeLocation) {
    cancelLocate();
    setManualLocation(true);
    setLocation(locationSelection.current.choose(place)); setPreviousLocation(false); setLocating(false); setLocationError(''); setLocationNote(''); setSearchOpen(false);
  }
  function returnToDeviceLocation() {
    if (window.matchMedia(DESKTOP_QUERY).matches) return;
    cancelLocate();
    const previous = locationSelection.current.reset();
    setManualLocation(false);
    setLocation(previous); setPreviousLocation(previous !== null); setSearchOpen(false);
    locate();
  }
  // Preserve the SSR snapshot, then restore the last place before the first client paint.
  useLayoutEffect(() => {
    // Desktop zeigt keinen Standortblock mehr – dort keine Standortabfrage auslösen.
    if (!window.matchMedia('(min-width: 1024px)').matches) {
      try {
        const cached = readHomeLocation(window.localStorage, Date.now());
        locationSelection.current.device = cached;
        if (cached) {
          setLocation(cached); setPreviousLocation(true);
          // Der gespeicherte Name gilt nur weiter, wenn er an einer genau gemessenen Stelle bestimmt wurde.
          acceptedFix.current = { lat: cached.lat, lon: cached.lon, accuracy: cached.accuracy ?? UNKNOWN_ACCURACY_M, at: cached.fixedAt ?? 0 };
          nameAnchor.current = acceptedFix.current;
        }
        setDebugOpen(window.localStorage.getItem(LOCATION_DEBUG_KEY) === '1');
      } catch { /* GPS still works if local storage is blocked. */ }
      locate();
    }
    return () => cancelLocate();
  }, []);
  useEffect(() => {
    const resume = () => {
      if (document.visibilityState !== 'visible' || locationSelection.current.manual || window.matchMedia(DESKTOP_QUERY).matches) return;
      locate();
    };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('pageshow', resume);
    window.addEventListener('online', resume);
    // Offene Startseite: regelmässig nachmessen, damit ein Ortswechsel unterwegs ankommt.
    const again = window.setInterval(resume, LOCATION_RECHECK_MS);
    return () => {
      window.clearInterval(again);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener('online', resume);
    };
  }, []);
  // Nach dem Schliessen einer Kachel wieder an die Stelle, an der sie geöffnet wurde.
  const rootRef = useRef<HTMLDivElement>(null);
  const pendingReturn = useRef<HomeAnchor | null>(null);
  useLayoutEffect(() => {
    const target = takeHomeReturn() ?? pendingReturn.current;
    const root = rootRef.current;
    if (!target || !root) { notifyHomeShown(); return; }
    pendingReturn.current = target;
    const release = restoreHomePosition(root, target, () => { pendingReturn.current = null; });
    // Erst ohne sichtbaren Kartenplatzhalter darf der Browser die Übersicht für das Zurückschrumpfen aufnehmen:
    // die Regionskarte ist höher als ihr Platzhalter und schöbe die Kacheln sonst nach der Aufnahme weiter.
    notifyHomeShown(() => Array.from(root.querySelectorAll('[aria-busy="true"]')).some(el => el.getClientRects().length > 0));
    return release;
  }, []);
  const warningCount = warnings.warnings.length;
  // Markierung nur für Warnungen, die auf diesem Gerät noch nicht in der Warnkarte angesehen wurden.
  const warningIds = useMemo(() => warnings.warnings.map(item => item.id), [warnings.warnings]);
  const unseenCount = useUnseenWarningCount(warningIds);
  // Warnhinweis im Standortblock: Warnung am Ort zuerst, sonst die wichtigste der Region.
  const homeRegionId = useMemo(() => location ? regionIdForPoint(location.lat, location.lon) : null, [location]);
  const homeWarning = pickHomeWarning(warnings.warnings, homeRegionId);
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
  const partners = useQuery({ ...partnersQuery(), ...(loaded.partners ? { initialData: loaded.partners } : {}) });
  const christmas = useQuery({ ...whiteChristmasQuery(), ...(loaded.christmas ? { initialData: loaded.christmas } : {}) }).data;
  const ticker = useQuery({ ...tickerQuery(), ...(loaded.ticker ? { initialData: loaded.ticker } : {}) });
  // Kachelbild für News und Wissenswertes: Titelbild des neuesten bzw. ersten Beitrags; bis es da ist, das Rubrik-Symbol.
  const newsCover = useQuery(newsCardsQuery()).data?.find(card => card.cover_url)?.cover_url ?? null;
  const knowledgeCover = useQuery(articleCardsQuery()).data?.find(card => card.cover_url)?.cover_url ?? null;
  const tile = (path: string, extra = '') => `weather-product group relative${extra}${morph === path ? ' morph-card' : ''}`;
  const newBadge = <span className="tile-new">Neu</span>;
  const titleBase = (text: string, hint: string, mark?: ReactNode) => <>{mark === newBadge && <span className="tile-new absolute right-3 top-3 z-[1]">Neu</span>}<div className="p-3 sm:p-4"><h2 className="flex items-center justify-between gap-1 font-semibold"><span className="min-w-0 break-words">{text}</span>{mark !== newBadge && mark}</h2><p className="mt-1 text-xs text-muted-foreground">{hint}</p></div></>;
  const image = (preview: ReactNode) => <div className="weather-product-image">{preview}</div>;
  const cover = (src: string | null, icon: ReactNode) => image(src
    ? <img src={src} alt="" width={640} height={400} loading="lazy" decoding="async" className="absolute inset-0" />
    : <div className="grid h-full place-items-center bg-(--overview-station) text-accent [&>svg]:size-10">{icon}</div>);
  const radarTile = (extra = '', mark?: ReactNode) => <Link to="/karten/radar" viewTransition onClick={() => openCard('/karten/radar')} className={tile('/karten/radar', extra)} aria-label="Radar und Nowcast öffnen">
    {image(<RadarPreview />)}
    {titleBase('Radar', 'Messung & Nowcast', mark)}
  </Link>;
  const tickerPosts = ticker.data ? visiblePosts(ticker.data, Date.now()) : null;
  // Schlichte Kachel ohne Bild: Symbol, Name und Hinweis.
  const plainBase = (icon: ReactNode, name: string, hint: string, mark?: ReactNode) => <><div className="flex items-center justify-between p-3 pb-0 text-accent sm:p-4 sm:pb-0 [&>svg:first-child]:size-6">{icon}{mark}</div><div className="p-3 sm:p-4"><h2 className="font-semibold">{name}</h2><p className="mt-1 text-xs text-muted-foreground">{hint}</p></div></>;
  // Auch eine ältere Antwort ohne Reiter-Zuteilung wird vollständig (Standard-Reiter).
  const layout = useMemo(() => normalizeLayout(loaded.layout), [loaded.layout]);
  // Einmal beim Aufbau gelesen: die «Neu»-Frist zählt in Tagen, ein laufender Takt ist unnötig.
  const [now] = useState(() => Date.now());
  /** Eine Kachel der veröffentlichten Anordnung; Breite und Bildformat richten sich nach Gerät und gewählter Breite. */
  function renderTile({ id, width }: Tile, mode: LayoutMode): ReactNode {
    const span = tileSpan(mode, width);
    const cols = span === 4 ? ' col-span-4' : span === 2 ? ' col-span-2' : '';
    // Radar bleibt auf dem Handy in voller Breite gross; übrige breite Kacheln sind flacher.
    const shape = mode === 'mobile'
      ? (width === 'full' && id !== 'radar' ? ' [&_.weather-product-image]:aspect-[2.6]!' : '')
      : span === 1 ? ' [&_.weather-product-image]:aspect-[1.5]!' : span === 2 ? ' flex flex-col [&_.weather-product-image]:aspect-[3.08]! [&_.weather-product-image]:flex-1' : ' [&_.weather-product-image]:aspect-[4.2]!';
    const x = cols + shape;
    // «Neu» trägt eine Kachel nur bis zum Datum, das die Redaktion gesetzt hat.
    const fresh = isNewTile(layout.newUntil, id, now) ? newBadge : undefined;
    const title = (text: string, hint: string, mark: ReactNode = fresh) => titleBase(text, hint, mark);
    const plain = (icon: ReactNode, name: string, hint: string) => plainBase(icon, name, hint, fresh);
    switch (id) {
      case 'weihnachten': return christmas?.active ? <WhiteChristmasTile content={christmas} className={cols.trim()} /> : null;
      case 'radar': return radarTile(x, fresh);
      case 'wind': return <Link to="/karten/wind" viewTransition onClick={() => openCard('/karten/wind')} className={tile('/karten/wind', x)} aria-label="Windanimation öffnen">{image(<WindPreview />)}{title('Windanimation', 'Wind & Böen')}</Link>;
      case 'warnungen': return <Link to="/karten/warnungen" viewTransition onClick={() => openCard('/karten/warnungen')} className={tile('/karten/warnungen', x)}>{image(<WarningPreview warnings={warnings.warnings} />)}{title('Warnungen', warnings.warning ? 'Momentan nicht verfügbar' : warningCount ? `${warningCount} aktive Meldungen` : 'Keine aktiven Warnungen', unseenCount > 0 ? <span className="tile-count" role="status" aria-label={unseenCount === 1 ? '1 neue Warnung' : `${unseenCount} neue Warnungen`}>{unseenCount > 9 ? '9+' : unseenCount}</span> : fresh)}</Link>;
      case 'messwerte': return <Link to="/karten/messwerte" viewTransition onClick={() => openCard('/karten/messwerte')} className={tile('/karten/messwerte', x)} aria-label="Live-Messwerte öffnen">{image(<StationPreview stations={stations} />)}{title('Live-Messwerte', 'Temperatur · Regen · Wind')}</Link>;
      case 'stationen': return <Link to="/karten/stationen" viewTransition onClick={() => openCard('/karten/stationen')} className={tile('/karten/stationen', x)} aria-label="Messwerte öffnen: Grafiken und Summen">{image(<SeriesPreview stations={stations} />)}{title('Messwerte', 'Grafiken & Summen der Stationen')}</Link>;
      case 'satellit': return <Link to="/karten/satellit" viewTransition onClick={() => openCard('/karten/satellit')} className={tile('/karten/satellit', x)}>{image(<SatellitePreview />)}{title('Satellit', 'Wolken über der Schweiz')}</Link>;
      // Eingebettete Vorschau nur auf dem Desktop: auf dem Handy wäre sie zu schwer.
      case 'summen': return <Link to="/karten/niederschlag" viewTransition onClick={() => openCard('/karten/niederschlag')} className={tile('/karten/niederschlag', x)}>{image(<SumsPreview />)}{title('Niederschlagssummen', 'Summen: gefallen und erwartet')}</Link>;
      case 'snowcast': return <Link to="/schneefallgrenze" viewTransition onClick={() => openCard('/schneefallgrenze')} className={tile('/schneefallgrenze', x)}>{image(<SnowPreview />)}{title('Schneefallgrenze', 'Schneefallgrenze im Schnitt')}</Link>;
      case 'region': return <Link to="/karten/region" viewTransition onClick={() => openCard('/karten/region')} className={tile('/karten/region', x)}>{image(<RegionPreview />)}{title('Regionsprognose', 'Symbolkarte der Region')}</Link>;
      // Kachel als Fläche mit darübergelegtem Link: so bleibt «Foto / Video einsenden» ein eigener Link ohne verschachteltes <a>.
      case 'ticker': return <div className={tile('/ticker', ` ticker-tile relative flex flex-col${cols}`)}>
        <Link to="/ticker" viewTransition onClick={() => openCard('/ticker')} className="absolute inset-0 z-[1]" aria-label="Wetter-Ticker öffnen" />
        <div className="flex-1 bg-(--overview-station) p-4">{tickerPosts ? <TickerTilePreview posts={tickerPosts} /> : <p className="text-sm text-muted-foreground">Der Ticker ist momentan nicht erreichbar.</p>}</div>
        {title('Wetter-Ticker', tickerPosts?.length ? 'Neueste Meldungen' : 'Kurzmeldungen aus der Region')}
      </div>;
      case 'bericht': return <div className={`relative min-w-0 [&>a]:h-full${cols}`}>{fresh && <span className="tile-new absolute right-3 top-3 z-[1]">Neu</span>}<WeatherReportTile {...report} morph={morph === '/wetterbericht'} onOpen={() => openCard('/wetterbericht')} /></div>;
      case 'webcams': return <WebcamTile className={tile('/webcams', x)} onOpen={() => openCard('/webcams')} renderTitle={hint => title('Webcams', hint)} />;
      case 'galerie': return <Link to="/galerie" viewTransition onClick={() => openCard('/galerie')} className={tile('/galerie', x)}>{image(<img src={galleryPhoto.url} alt="Quallenwolken über unserer Region" width={640} height={440} loading="lazy" decoding="async" className="absolute inset-0" />)}{title('Galerie', 'Wetter in Bildern')}</Link>;
      case 'wissenswertes': return <Link to="/wissenswertes" viewTransition onClick={() => openCard('/wissenswertes')} className={tile('/wissenswertes', x)}>{cover(knowledgeCover, <BookOpen aria-hidden />)}{title('Wissenswertes', 'Wetter einfach erklärt')}</Link>;
      case 'unterstuetzen': return <Link to="/unterstuetzen" viewTransition onClick={() => openCard('/unterstuetzen')} className={tile('/unterstuetzen', cols)}>{plain(<Heart />, 'Unterstützen', 'TWINT oder Überweisung')}</Link>;
      case 'foto': return <Link to="/foto-einsenden" className={tile('/foto-einsenden', cols)}>{plain(<Camera />, 'Foto / Video einsenden', 'Dein Wetterbild für den Ticker')}</Link>;
      case 'news': return <Link to="/news" viewTransition onClick={() => openCard('/news')} className={tile('/news', x)}>{cover(newsCover, <Newspaper aria-hidden />)}{title('News', 'Neues von Oberthurgauer Wetter')}</Link>;
      case 'gaestebuch': return <Link to="/gaestebuch" viewTransition onClick={() => openCard('/gaestebuch')} className={tile('/gaestebuch', cols)}>{plain(<MessageSquareText />, 'Gästebuch', 'Grüsse und Rückmeldungen')}</Link>;
      case 'kontakt': return <Link to="/kontakt" viewTransition onClick={() => openCard('/kontakt')} className={tile('/kontakt', cols)}>{plain(<Mail />, 'Kontakt', 'Nachricht an die Wetterredaktion')}</Link>;
    }
  }
  // «Mehr» zeigt seine Rubriken als Zeilen; dorthin zugeteilte Kacheln ohne Zeile stehen als Kacheln darüber.
  const moreRows = MORE_ROWS.filter(row => row.id === null || layout.tabs.mehr.includes(row.id));
  const rowIds = new Set<TileId | null>(MORE_ROWS.map(row => row.id));
  const mobileTiles = tabTiles(layout.mobile, tab, layout.tabs, layout.tabWidths).filter(item => tab !== 'mehr' || !rowIds.has(item.id));
  const grid = (mode: LayoutMode) => (mode === 'mobile' ? mobileTiles : layout.desktop).filter(item => item.visible).map(item => <Fragment key={item.id}>{renderTile(item, mode)}</Fragment>);
  return <DashboardLayout title="Oberthurgauer Wetter" subtitle="Dein Wetter. Ganz nah." onRefresh={returnToDeviceLocation} headerAction={<>{tab === 'home' && <Button size="icon" variant="ghost" className="size-11 lg:hidden [&_svg]:size-7" title="Weiteren Ort suchen" aria-label="Weiteren Ort suchen" aria-expanded={searchOpen} onClick={() => setSearchOpen(open => !open)}><Search /></Button>}{homeWarning && <Link to="/karten/warnungen" viewTransition onClick={() => openCard('/karten/warnungen')} title="Aktive Warnung – Warnkarte öffnen" aria-label={`${homeWarningText} – Warnkarte öffnen`} className="hidden h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold shadow-md ring-2 ring-white/70 lg:inline-flex" style={{ backgroundColor: LEVELS[3].color, color: LEVELS[3].textOnColor }}><TriangleAlert className="size-5 shrink-0" aria-hidden />Aktuelle Warnungen</Link>}</>}>
    <div ref={rootRef} onClickCapture={event => rememberHomeAnchor(describeHomeClick(event.currentTarget, event.target))} className="mx-auto max-w-6xl px-4 pb-28 pt-5 sm:px-8 sm:pt-8 lg:max-w-7xl lg:pb-8">
     <div className="lg:grid lg:grid-cols-[minmax(0,1.75fr)_minmax(320px,1fr)] lg:items-stretch lg:gap-6">
      <div className="min-w-0 lg:flex lg:flex-col lg:pb-6">
      {tab !== 'home' && <h1 className="pb-4 font-display text-2xl font-semibold lg:hidden">{HOME_TAB_NAMES[tab]}</h1>}
      <section aria-label="Wetter an deinem Ort" className={`pb-6 sm:pb-8 lg:hidden${tab === 'home' ? '' : ' hidden'}`}>
        {christmasFlight && <div className="christmas-flight-mobile relative"><ChristmasFlight settings={christmasFlight} /></div>}
        <div data-home-sky={homeNight === null ? undefined : homeNight} className="home-current-surface grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2"><MapPin className="size-4 shrink-0" /><h1 onClick={tapPlaceName} className="min-w-0 break-words font-display text-2xl font-semibold sm:text-4xl">{location?.name ?? (locating ? 'Standort wird ermittelt …' : 'Ort wählen')}</h1>{homeWarning && <Link to="/karten/warnungen" viewTransition onClick={() => openCard('/karten/warnungen')} title="Aktive Warnung – Warnkarte öffnen" aria-label={`${homeWarningText} – Warnkarte öffnen`} className="ml-1 grid size-9 shrink-0 place-items-center rounded-full shadow-md ring-2 ring-white/70" style={{ backgroundColor: LEVELS[3].color, color: LEVELS[3].textOnColor }}><TriangleAlert className="size-5" aria-hidden /></Link>}</div>
            {previousLocation && <p role="status" className="mt-1 text-xs text-muted-foreground">Letzter Standort{locating ? ' · wird überprüft …' : ''}</p>}
            {manualLocation && <Button size="icon" variant="ghost" className="mt-1 size-11" onClick={returnToDeviceLocation} title="Zu meinem Standort" aria-label="Zu meinem Standort"><LocateFixed className="size-5" /></Button>}
            <div className="mt-1 flex items-baseline"><span className="font-display text-4xl font-semibold tabular-nums">{station?.current != null ? `${station.current.toFixed(1)}°` : '—'}</span>{station?.rain != null && <span className="ml-3 flex items-center gap-1 text-sm font-medium tabular-nums" title="Niederschlag heute"><Droplets className="size-4 shrink-0" aria-hidden />{station.rain.toFixed(1)} mm heute</span>}</div>
            <p className="mt-2 text-xs text-muted-foreground">{station && nearest ? `Messstation ${station.name} · ${nearest.distance.toFixed(1)} km entfernt` : 'Momentan keine aktuelle Messung verfügbar.'}</p>
            {locationError && <p role="status" className="mt-2 text-xs text-destructive">{locationError}</p>}
            {!locationError && !manualLocation && locationNote && <p role="status" className="mt-2 text-xs text-muted-foreground">{locationNote}</p>}
            {debugOpen && <dl data-testid="location-debug" className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-[11px] leading-4 text-muted-foreground tabular-nums">
              <dt>GPS</dt><dd>{locationDebug ? `${locationDebug.fix.lat.toFixed(5)}, ${locationDebug.fix.lon.toFixed(5)}` : 'noch keine Messung'}</dd>
              <dt>Genauigkeit</dt><dd>{locationDebug ? `${formatAccuracy(locationDebug.fix.accuracy)} · ${FIX_VERDICT[locationDebug.verdict]}` : '–'}</dd>
              <dt>Zeit</dt><dd>{locationDebug ? new Date(locationDebug.fix.at).toLocaleTimeString('de-CH') : '–'}</dd>
              <dt>Angezeigt</dt><dd>{location ? `${location.lat.toFixed(5)}, ${location.lon.toFixed(5)}${manualLocation ? ' (gesucht)' : ''}` : '–'}</dd>
              <dt>Namensquelle</dt><dd>{locationDebug?.provider ?? '–'}</dd>
              <dt>Ort</dt><dd>{location?.name ?? '–'}</dd>
              <dt>Station</dt><dd>{station && nearest ? `${station.name} (${nearest.distance.toFixed(1)} km)` : '–'}</dd>
            </dl>}
          </div>
          <OverviewWeatherSymbol location={location} onNightShareChange={setHomeNight} />
        </div>
        {searchOpen && <div className="weather-surface relative z-30 mt-3 rounded-md bg-card p-3"><LocationSearch preventMobileZoom onSelect={place => chooseLocation({ name: place.name, lat: place.latitude, lon: place.longitude })} /><div className="mt-3 flex flex-wrap gap-1.5">{SPOTS.map(spot => <Button key={spot.id} size="sm" variant="outline" className="h-7 rounded-full border-border bg-card px-2.5 text-xs text-foreground" onClick={() => chooseLocation({ name: spot.name, lat: spot.lat, lon: spot.lon })}>{spot.name}</Button>)}</div></div>}
        <OverviewHourlyForecast location={location} onOpen={() => openCard('/karten/lokal')} morph={morph === '/karten/lokal'} />
      </section>

      <section aria-label="Symbolprognose der Region" className="weather-surface weather-map-open relative hidden flex-1 lg:block">
        {desktop ? <Suspense fallback={<MapSkeleton regionHeight />}><LazyRegionMap search filmstrip showWarnBanner={false} /></Suspense> : <MapSkeleton regionHeight />}
        {christmasFlight && <div className="christmas-flight-map"><ChristmasFlight settings={christmasFlight} /></div>}
      </section>
      </div>
      <aside aria-label="Aktuell" className="hidden min-w-0 flex-col gap-4 pb-6 lg:flex">
        {radarTile(' flex flex-1 flex-col [&_.weather-product-image]:aspect-auto! [&_.weather-product-image]:min-h-44 [&_.weather-product-image]:flex-1')}
        <WeatherReportTile {...report} morph={morph === '/wetterbericht'} onOpen={() => openCard('/wetterbericht')} />
      </aside>
     </div>

      {(tab !== 'mehr' || mobileTiles.length > 0) && <section aria-label="Wetterprodukte" className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:hidden">{grid('mobile')}</section>}
      {tab === 'mehr' && <nav aria-label="Mehr" className="weather-dark mb-6 divide-y divide-border overflow-hidden rounded-lg border border-border bg-card lg:hidden">
          <Button variant="ghost" disabled={sharing} onClick={() => void shareSite(false)} className="h-auto min-h-14 w-full justify-start gap-3 rounded-none px-4 py-3 text-left text-base font-semibold [&>svg]:size-5 [&>svg]:text-accent"><Share2 aria-hidden /><span className="min-w-0 whitespace-normal">Webseite teilen</span></Button>
          <Button variant="ghost" disabled={sharing} onClick={() => void shareSite(true)} className="h-auto min-h-14 w-full justify-start gap-3 rounded-none px-4 py-3 text-left text-base font-semibold [&>svg]:size-5 [&>svg]:text-accent"><Smartphone aria-hidden /><span className="min-w-0 whitespace-normal">App weiterempfehlen</span></Button>
          {moreRows.map(row => <Link key={row.to} to={row.to} viewTransition onClick={() => openCard(row.to)} className="flex min-h-14 items-center gap-3 px-4 py-3 [&>svg]:size-5 [&>svg]:shrink-0 [&>svg]:text-accent">{row.icon}<span className="min-w-0"><span className="block font-semibold">{row.name}</span><span className="block text-xs text-muted-foreground">{row.hint}</span></span></Link>)}
        </nav>}
      <section aria-label="Weitere Wetterprodukte" className="hidden pb-6 lg:block"><h2 className="mb-4 text-lg font-semibold">Weitere Wetterprodukte</h2><div className="grid grid-cols-4 gap-4">{grid('desktop')}</div></section>
      {/* Handy: Fusszeile nur im Reiter «Mehr», Stationspartner dort und auf Wunsch der Redaktion auch auf Home; Desktop: Rubriken stehen in der Kopfzeile, die Fusszeile trägt nur noch Partner und Quellen. */}
      {tab === 'home' && layout.partnersOnHome && <div className="lg:hidden"><PartnersFooter content={partners.data} /></div>}
      <div className={tab === 'mehr' ? '' : 'hidden lg:block'}>
        <PartnersFooter content={partners.data} />
        <footer className="border-t border-border pt-5 text-xs text-muted-foreground"><span>Oberthurgauer Wetter · Messwerte: eigene Stationen, MeteoSchweiz · Karten: swisstopo</span></footer>
      </div>
    </div>
    {/* Der Link selbst hielte Home in jedem Reiter für aktiv (leere Suche passt immer): explicitUndefined schaltet das ab, aria-current kommt vom Reiter. */}
    <HomeTabbarPortal><nav aria-label="Hauptbereiche" className="home-tabbar">
      {HOME_TABS.map(item => <Link key={item} to="/" search={{ reiter: item === 'home' ? undefined : item }} replace activeOptions={{ exact: true, includeSearch: true, explicitUndefined: true }} aria-current={item === tab ? 'page' : undefined} data-bounce={bounce === item ? '' : undefined} onClick={() => setBounce(item)} onAnimationEnd={() => setBounce(null)}><span className="home-tab-icon">{TAB_ICONS[item]}{item === 'karten' && unseenCount > 0 && <span className="home-tab-dot" role="status" aria-label={unseenCount === 1 ? '1 neue Warnung' : `${unseenCount} neue Warnungen`} />}</span><span>{HOME_TAB_NAMES[item]}</span></Link>)}
    </nav></HomeTabbarPortal>
    <AnnouncementPopup />
  </DashboardLayout>;
}
