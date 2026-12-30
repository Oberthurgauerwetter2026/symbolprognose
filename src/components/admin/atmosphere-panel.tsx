import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Crosshair, List, Maximize2, Minimize2, Pause, Play, RefreshCw, SkipBack, SkipForward } from 'lucide-react';
import { AIR_MODELS, AIR_PLACES, type AirModel, airTempRgb, thetaRgb, FLOW_SPEED_STOPS, flowSpeedRgb, HUMIDITY_STOPS, SPEED_STOPS, airArrowStep, airObservations, compass, dewpoint, airFromNow, humidityRgb, okta, speedRgb, thetaE, zeroHeights, type AirHour } from '@/lib/atmosphere';
import { airCacheKey, cachedAtmosphere } from '@/lib/atmosphere-cache';
import { cachedLoad, deviceStore, TERRAIN_CACHE } from '@/lib/snowcast-cache';
import { useQueryClient } from '@tanstack/react-query';
import { airProfile, bulkShear, heightAtPressure, helicity, liftParcel, mixedParcel, precipitableWater, stormMotion, surfaceParcel } from '@/lib/convection';
import { getLayerStations, getSunStations } from '@/lib/current-conditions.functions';
import { Button } from '@/components/ui/button';
import { FilmstripTimeline } from '@/components/maps/filmstrip-timeline';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { airTime, ChartPlain, DECKS, HODOGRAPH_BANDS, Hodograph, LevelTable, SkewT, Sounding, TimeHeight } from './atmosphere-charts';
import { WindLevels } from './wind-levels';
import { LOW_TOP, LowSection } from './atmosphere-low';
import { SnowSection } from './atmosphere-snow';
import { AIR_ROUTES, airSamples, FULL_WINDOW, routeMarks, sectionAt, sectionSnow, type RouteWindow } from '@/lib/atmosphere-section';
import { loadTerrain } from '@/lib/snowcast-data';
import { AirZoom, SpatialSection } from './atmosphere-section';
import { probeLevel } from '@/lib/atmosphere-probe';
import { AirProbe, type AirProbePoint } from './atmosphere-probe';
import { fogSummary, lowFogLayers, lowInversions } from '@/lib/atmosphere-contours';
import { atmosphereDays } from './atmosphere-days';

type Fact = [string, string];
export type TileId = 'column' | 'wind' | 'moist' | 'temp' | 'low' | 'skewt' | 'snow' | 'hodo' | 'theta';
const text = (n: number | null | undefined, unit: string, digits = 1) => n == null ? '–' : `${n.toFixed(digits)} ${unit}`;
const short = (n: number | null | undefined, digits = 0) => n == null ? '–' : n.toFixed(digits);
function Facts({ items }: { items: Fact[] }) {
  return <dl className="space-y-1.5">{items.map(([title, value]) => <div key={title} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-border/50 pb-1.5"><dt className="min-w-0 text-muted-foreground">{title}</dt><dd className="max-w-[11rem] whitespace-normal text-right font-semibold">{value}</dd></div>)}</dl>;
}
function Scale({ label, stops, tone, unit }: { label: string; stops: number[]; tone: (v: number) => number[]; unit: string }) {
  return <div aria-label={label} className="flex flex-wrap gap-x-2 gap-y-1 text-xs">{stops.map(v => <span key={v} className="inline-flex items-center gap-1"><span className="inline-block h-3 w-4 rounded-sm" style={{ background: `rgb(${tone(v).join(',')})` }} />{v} {unit}</span>)}</div>;
}

const PILL = 'h-8 shrink-0 whitespace-nowrap rounded-sm px-3 text-sm font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring';
const pill = (active: boolean) => cn(PILL, active ? 'bg-accent text-accent-foreground shadow-sm' : 'text-foreground hover:bg-accent/15');
/** Button row in the look of the weather pages' selection bars; scrolls sideways on narrow screens instead of wrapping. */
function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string; title?: string }[]; onChange: (value: T) => void }) {
  return <div role="group" aria-label={label} className="flex min-w-0 max-w-full gap-1 overflow-x-auto rounded-md bg-accent/10 p-1">
    {options.map(o => <button key={o.value} type="button" aria-pressed={o.value === value} {...(o.title ? { title: o.title } : {})} onClick={() => onChange(o.value)} className={pill(o.value === value)}>{o.label}</button>)}
  </div>;
}
const VIEWS = [{ value: 'route', label: 'Strecke', title: 'Strecke · ein Zeitpunkt' }, { value: 'time', label: 'Zeitverlauf', title: 'Zeit · ein Ort' }] as const;
const MODEL_CHOICES = (Object.keys(AIR_MODELS) as AirModel[]).map(id => ({ value: id, label: `${AIR_MODELS[id].label} · ${AIR_MODELS[id].range}` }));
const PACES = [{ value: 900, label: 'langsam' }, { value: 500, label: 'normal' }, { value: 220, label: 'schnell' }] as const;
const ROUTE_CHOICES = AIR_ROUTES.map(r => ({ value: r.id, label: r.label.split(':')[0]!.trim(), title: r.label }));
const PLACE_CHOICES = AIR_PLACES.map(p => ({ value: p.id as string, label: p.name as string }));

type KeyKind = 'line' | 'dash' | 'dot' | 'area';
/** One legend entry: what a line, dashed line, dot or area in the chart stands for. */
function Keys({ items }: { items: [KeyKind, string, string][] }) {
  return <ul className="grid gap-1">{items.map(([kind, tone, label]) => <li key={label} className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-2">
    {kind === 'dot' ? <span className="mx-auto size-2 rounded-full" style={{ background: tone }} /> : kind === 'area' ? <span className="h-3 rounded-xs" style={{ background: tone, opacity: 0.55 }} /> : <span className="block border-t-2" style={{ borderColor: tone, borderTopStyle: kind === 'dash' ? 'dashed' : 'solid' }} />}
    <span>{label}</span>
  </li>)}</ul>;
}
const BARBS = 'Fiedern in Knoten: kurz 5 · lang 10 · Fahne 50';

/** Everything derived from one model hour; nothing here is measured. */
function analyse(hour: AirHour) {
  const profile = airProfile(hour), storm = stormMotion(profile);
  const level = (p: number | null | undefined) => { if (p == null) return '–'; const z = heightAtPressure(profile, p); return `${Math.round(p)} hPa${z === null ? '' : ` · ${Math.round(z / 10) * 10} m`}`; };
  const strongest = hour.levels.reduce<AirHour['levels'][number] | null>((best, l) => l.ws !== null && (best === null || l.ws > best.ws!) ? l : best, null);
  return { profile, storm, level, strongest, surfaceParcel: liftParcel(profile, surfaceParcel(profile)), mixed: liftParcel(profile, mixedParcel(profile)), water: precipitableWater(profile), shear1: bulkShear(profile, 1000), shear6: bulkShear(profile, 6000), srh1: helicity(profile, 1000, storm), srh3: helicity(profile, 3000, storm) };
}

/** One product of the overview: chart only when small, chart with zoom plus key figures when opened. */
function Tile({ id, title, note, span, open, onToggle, alt, side, legend, children }: { id: TileId; title: string; note?: string; span: string; open: boolean; onToggle: () => void; alt?: { label: string; on: boolean; toggle: () => void }; side: ReactNode; legend: ReactNode; children: ReactNode }) {
  const [key, setKey] = useState(false);
  return <section data-testid={`air-tile-${id}`} data-open={open ? '' : undefined} className={`flex min-h-0 min-w-0 flex-col rounded-lg border border-border bg-card ${open ? 'lg:col-span-3 lg:row-span-full' : span}`}>
    <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 pl-3 pr-1 pt-1">
      <h2 className="truncate text-sm font-semibold">{title}{note ? <span className="ml-2 text-xs font-normal text-muted-foreground">{note}</span> : null}</h2>
      <div className="flex shrink-0 items-center gap-1">
        {open && alt ? <Button size="sm" variant="outline" className="h-7" aria-pressed={alt.on} onClick={alt.toggle}>{alt.label}</Button> : null}
        <Button size="icon" variant={key ? 'secondary' : 'ghost'} className="size-7" aria-label={`${title}: Legende`} aria-pressed={key} onClick={() => setKey(v => !v)}><List className="size-4" /></Button>
        <Button size="icon" variant="ghost" className="size-7" aria-label={open ? `${title} verkleinern` : `${title} vergrössern`} onClick={onToggle}>{open ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}</Button>
      </div>
    </header>
    <div className={`relative min-h-0 flex-1 p-2 lg:p-0 ${open ? 'max-lg:flex-none' : 'max-lg:aspect-[8/5] max-lg:flex-none'}`}>
      <div data-testid="air-chart-box" className={`[container-type:size] ${open ? 'max-lg:aspect-[4/5] lg:absolute lg:inset-y-2 lg:left-2 lg:right-[19rem]' : 'absolute inset-2'}`}><ChartPlain.Provider value={!open}>{children}</ChartPlain.Provider></div>
      {key ? <div data-testid={`air-legend-${id}`} className="z-10 mt-2 max-h-[85%] space-y-2 overflow-y-auto rounded-md border border-border bg-card/95 p-2 text-xs shadow-lg lg:absolute lg:bottom-2 lg:left-2 lg:mt-0 lg:w-max lg:max-w-[min(20rem,90%)]">{legend}</div> : null}
      {open ? <aside className="mt-3 space-y-3 text-sm lg:absolute lg:inset-y-2 lg:right-2 lg:mt-0 lg:w-[17.5rem] lg:overflow-y-auto">{side}</aside> : null}
    </div>
  </section>;
}

/** `start` opens one product enlarged from the beginning (embed view); it can still be closed back to the overview. */
export default function AtmospherePanel({ start }: { start?: TileId }) {
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const [place, setPlace] = useState<string>('guettingen'), [index, setIndex] = useState(0), [now, setNow] = useState(() => Date.now()), [open, setOpen] = useState<TileId | null>(start ?? null), [alt, setAlt] = useState(false), [playing, setPlaying] = useState(false), [pace, setPace] = useState(500);
  const [probeEnabled, setProbeEnabled] = useState(false), [probePoint, setProbePoint] = useState<AirProbePoint | null>(null);
  const [view, setView] = useState<'route' | 'time'>('route'), [routeId, setRouteId] = useState('schweiz'), [routeWin, setRouteWin] = useState<RouteWindow>(FULL_WINDOW);
  const [model, setModel] = useState<AirModel>('icon_d2');
  const run = AIR_MODELS[model];
  const route = AIR_ROUTES.find(r => r.id === routeId) ?? AIR_ROUTES[0]!;
  const samples = useMemo(() => airSamples(route.points), [route]);
  const marks = useMemo(() => routeMarks(route.points), [route]);
  const section = useQuery({ queryKey: ['admin', 'air-section', model, routeId], queryFn: () => cachedAtmosphere(deviceStore(), samples, false, model), enabled: view === 'route', staleTime: 45 * 60000, retry: false });
  const terrain = useQuery({ queryKey: ['admin', 'air-terrain', routeId], queryFn: () => cachedLoad(deviceStore(), TERRAIN_CACHE, airCacheKey(route.points), () => loadTerrain(route.points)), enabled: view === 'route', staleTime: Infinity, retry: false });
  const selected = AIR_PLACES.find(p => p.id === place) ?? AIR_PLACES[0];
  const q = useQuery({ queryKey: ['admin', 'atmosphere', model, place], queryFn: async () => (await cachedAtmosphere(deviceStore(), [selected], false, model))[0]!, enabled: view !== 'route', staleTime: 45 * 60000, retry: false });
  const nearest = samples.reduce((best, p, i) => Math.hypot(p.lat-selected.lat, (p.lon-selected.lon)*Math.cos(selected.lat*Math.PI/180)) < Math.hypot(samples[best]!.lat-selected.lat, (samples[best]!.lon-selected.lon)*Math.cos(selected.lat*Math.PI/180)) ? i : best, 0);
  const active = view === 'route' ? section : q;
  const profile = view === 'route' ? section.data?.[nearest] : q.data;
  const [refreshError, setRefreshError] = useState<string | null>(null), [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true); setRefreshError(null); void measurements.refetch();
    try {
      const data = await cachedAtmosphere(deviceStore(), view === 'route' ? samples : [selected], true, model);
      if (view === 'route') queryClient.setQueryData(['admin', 'air-section', model, routeId], data);
      else queryClient.setQueryData(['admin', 'atmosphere', model, place], data[0]!);
    } catch (err) { setRefreshError(err instanceof Error ? err.message : 'Höhendaten momentan nicht verfügbar.'); }
    finally { setRefreshing(false); }
  };
  useEffect(() => { const update = () => setNow(Date.now()); const id = setInterval(update, 60000); document.addEventListener('visibilitychange', update); return () => { clearInterval(id); document.removeEventListener('visibilitychange', update); }; }, []);
  useEffect(() => { if (!open) return; const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [open]);
  const measurements = useQuery({ queryKey: ['admin', 'atmosphere-observations'], queryFn: async () => { const [column, names] = await Promise.all([getLayerStations(), getSunStations()]); return { stations: column.stations, names }; }, staleTime: 5 * 60000, refetchInterval: 5 * 60000, retry: false });
  const observed = airObservations(measurements.data?.stations ?? [], selected, now);
  const hours = useMemo(() => airFromNow(profile?.hours ?? [], now, run.horizon), [profile, now, run.horizon]), at = Math.min(index, hours.length - 1), picked = hours[at];
  const columns = useMemo(() => sectionAt(section.data ?? [], picked?.time ?? now), [section.data, picked?.time, now]);
  const snowData = useMemo(() => sectionSnow(section.data ?? [], samples, run.label), [section.data, samples, run.label]);
  const a = useMemo(() => picked ? analyse(picked) : null, [picked]);
  const count = hours.length;
  const timelineFrames = useMemo(() => hours.map(h => ({ ms: h.time })), [hours]);
  const days = useMemo(() => atmosphereDays(hours, now), [hours, now]);
  const selectedDay = days.find(d => at >= d.start && at <= d.end)?.key;
  const dayStrip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (model !== 'icon_eu') return;
    const strip = dayStrip.current, activeDay = strip?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!strip || !activeDay) return;
    const left = activeDay.offsetLeft;
    if (left < strip.scrollLeft) strip.scrollTo({ left });
    else if (left + activeDay.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollTo({ left: left + activeDay.offsetWidth - strip.clientWidth });
  }, [model, selectedDay]);
  useEffect(() => { if (!playing || count < 2) return; const id = setInterval(() => setIndex(i => (Math.min(i, count - 1) + 1) % count), pace); return () => clearInterval(id); }, [playing, pace, count]);
  const step = (by: number) => { setPlaying(false); setIndex((at + by + count) % count); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const target = e.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.closest('[role="slider"]'))) return;
      const next = airArrowStep(e.key, at, count);
      if (next === null) return;
      e.preventDefault();
      setPlaying(false);
      setIndex(next);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [at, count]);
  const l850 = picked?.levels.find(l => l.p === 850), te850 = l850 ? thetaE(l850.t, l850.rh, 850) : null, s = picked?.surface, sb = a?.surfaceParcel, ml = a?.mixed;
  const inversions = a ? lowInversions(a.profile).filter(v => v.base < LOW_TOP) : [], zeros = picked ? zeroHeights(picked.levels) : [];
  const fog = a ? lowFogLayers(a.profile) : null;
  const fogFacts: Fact[] = [['Nebel/Hochnebel', fogSummary(fog)], ...(fog ?? []).flatMap((l, i): Fact[] => [[`Schicht ${i + 1} · Basis`, `${Math.round(l.base / 10) * 10} m ü. M.`], [`Schicht ${i + 1} · Obergrenze`, `${l.openTop ? '≥ ' : ''}${Math.round(l.top / 10) * 10} m ü. M.${l.openTop ? ' · nicht geschlossen' : ''}`], [`Schicht ${i + 1} · Dicke`, `${l.openTop ? '≥ ' : ''}${Math.round((l.top-l.base)/10)*10} m`]]), ['Ableitung', 'Modellabschätzung, keine Sichtweitenmessung']];
  const speed = (ms: number | null | undefined) => ms == null ? '–' : `${ms.toFixed(1)} m/s (${Math.round(ms * 1.944)} kn)`;
  const tile = (id: TileId) => ({ id, open: open === id, onToggle: () => { setAlt(false); setOpen(open === id ? null : id); } });
  const shown = (id: TileId) => open === null || open === id;
  const swap = (label: string) => ({ label: alt ? 'Diagramm' : label, on: alt, toggle: () => setAlt(v => !v) });
  const spatial = (mode: 'temp' | 'wind' | 'flow' | 'moist' | 'low' | 'theta') => section.isPending ? <p role="status">Streckendaten werden geladen …</p> : section.isError ? <p role="alert">{section.error.message}</p> : columns.some(h => h === null) ? <p role="alert">Für diesen Zeitpunkt fehlen Streckendaten.</p> : <SpatialSection columns={columns} samples={samples} marks={marks} {...(terrain.data ? {terrain: terrain.data} : {})} mode={mode} />;
  const probeHour = probePoint ? (view === 'route' ? columns[probePoint.index] : hours[probePoint.index]) : null;
  const probeFog = probeHour ? lowFogLayers(airProfile(probeHour)) : null;
  const probeValue = probePoint ? probeLevel(probeHour, probePoint.z) : null;
  const probeTheta = probeValue ? thetaE(probeValue.t, probeValue.rh, probeValue.p) : null;
  return <AirProbe.Provider value={{ enabled: probeEnabled, point: probePoint, set: setProbePoint }}><AirZoom.Provider value={{ win: routeWin, set: setRouteWin }}><div tabIndex={-1} onPointerDownCapture={e => e.currentTarget.focus({ preventScroll: true })} className="flex min-h-0 flex-col gap-2 lg:h-full">
    <div className="flex flex-wrap items-center gap-2">
      <Choice label="Wettermodell" value={model} options={MODEL_CHOICES} onChange={v => { setProbePoint(null); setPlaying(false); setModel(v); }} />
      <Choice label="Ansicht" value={view} options={VIEWS} onChange={v => { setProbePoint(null); setRouteWin(FULL_WINDOW); setView(v); setPlaying(false); }} />
      {view === 'route' ? <Choice label="Analysestrecke" value={routeId} options={ROUTE_CHOICES} onChange={v => { setProbePoint(null); setRouteWin(FULL_WINDOW); setRouteId(v); setPlaying(false); }} /> : null}
      <div className="flex min-w-0 max-w-full items-center gap-2">
        {view === 'route' ? <span className="shrink-0 text-xs text-muted-foreground">Einzelprofile bei</span> : null}
        <Choice label="Standort" value={place} options={PLACE_CHOICES} onChange={v => { setProbePoint(null); setPlace(v); setIndex(0); }} />
      </div>
      <div className="flex items-center gap-1 rounded-md bg-accent/10 p-1">
        <button type="button" aria-pressed={probeEnabled} title="Fadenkreuz zum Ablesen der Werte ein- oder ausschalten" onClick={() => { setProbeEnabled(v => !v); setProbePoint(null); }} className={cn(pill(probeEnabled), 'inline-flex items-center gap-1.5')}><Crosshair className="size-4" />Fadenkreuz</button>
        <button type="button" aria-label="Daten aktualisieren" disabled={active.isFetching || refreshing} onClick={() => void refresh()} className={cn(pill(false), 'inline-flex items-center px-2 disabled:opacity-50')}><RefreshCw className={cn('size-4', refreshing && 'animate-spin')} /></button>
      </div>
      <span data-testid="atmosphere-data-status" className="text-xs text-muted-foreground">{run.label} · Open-Meteo{profile ? ` · abgerufen ${airTime(profile.fetched)}` : ''}{profile && now-profile.fetched > 45*60000 ? ' · letzter verfügbarer Datenstand' : ''}{count && hours.at(-1)!.time < now + (run.horizon - 1) * 3600000 ? ` · reicht bis ${airTime(hours.at(-1)!.time)}` : ''}</span>
      <details className="relative ml-auto text-xs">
        <summary className="cursor-pointer text-muted-foreground">{measurements.isPending ? 'Messungen …' : observed.length ? `Messungen: ${observed.length} Stationen · vor ${Math.floor((now - observed[0]!.station.t) / 60000)} Min.` : 'Keine aktuellen Messungen'}</summary>
        {observed.length ? <ul className="absolute right-0 z-30 mt-1 max-h-80 w-[min(30rem,90vw)] space-y-2 overflow-y-auto rounded-lg border border-border bg-card p-3 shadow-lg">{observed.map(({ station: st, distance }) => <li key={st.id} className="border-b border-border/50 pb-2"><strong>{measurements.data?.names.find(n => n.id === st.id)?.name ?? `${st.lat.toFixed(3)} / ${st.lon.toFixed(3)}`}</strong> · {Math.round(st.altitude)} m · {distance.toFixed(1)} km<br />{airTime(st.t)} · T {text(st.temperature, '°C')} · Td {text(dewpoint(st.temperature!, st.humidity), '°C')} · {Math.round(st.humidity)} %</li>)}</ul> : null}
      </details>
    </div>
    {probeEnabled && probePoint ? <div data-testid="air-probe-summary" className="flex shrink-0 flex-wrap gap-x-3 gap-y-1 rounded-md border border-border bg-card px-3 py-2 text-xs">
      <strong>{view === 'route' ? `${samples[probePoint.index]?.km.toFixed(0) ?? '–'} km ab ${route.points[0]?.name ?? 'Start'}` : probeHour ? airTime(probeHour.time) : '–'} · {Math.round(probePoint.z)} m ü. M.</strong>
      {probeValue ? <><span>≈ T {text(probeValue.t, '°C')}</span><span>θe {text(probeTheta === null ? null : probeTheta - 273.15, '°C')}</span><span>Wind {text(probeValue.ws, 'km/h')} aus {text(probeValue.wd, '°', 0)}</span><span>Feuchte {text(probeValue.rh, '%')}</span><span>Wolken {text(probeValue.cc, '%')}</span><span>Nebel: {fogSummary(probeFog)} · Modell</span></> : <span>Keine Modelldaten auf dieser Höhe</span>}
    </div> : null}
    {refreshError ? <p role="alert">{refreshError} Vorhandene Daten bleiben sichtbar.</p> : null}
    {active.isPending ? <p role="status">Atmosphäre wird geladen …</p> : active.isError ? <p role="alert">{active.error.message} Bitte später erneut versuchen.</p> : !picked || !a ? <p role="alert">Der Modelllauf deckt die aktuelle Zeit nicht mehr ab. Bitte Daten aktualisieren.</p> : <>
      <div data-testid="air-tiles" className="grid min-h-0 flex-1 gap-2 lg:grid-cols-3 lg:grid-rows-[repeat(3,minmax(0,1fr))]">
        {shown('temp') ? <Tile {...tile('temp')} title="Temperatur" span="lg:col-start-1 lg:row-start-1" note={`850 hPa ${short(l850?.t, 1)} °C${te850 === null ? '' : ` · θe ${(te850 - 273.15).toFixed(1)} °C`}`} alt={swap('Profil')}
          legend={<><Scale label="Temperaturfarbskala" stops={[-40, -20, -10, 0, 10, 20]} tone={airTempRgb} unit="°C" /><Keys items={[['line', '#f8fafc', '0 °C'], ['line', '#475569', 'Isothermen alle 5 K, Farbstufen je 1 K'], ['dash', 'currentColor', '850 hPa'], ['area', '#94a3b8', 'schraffiert: Spread unter 2 K']]} /><p>{BARBS}</p></>}
          side={<><Facts items={airMass(picked)} /></>}>
          {open === 'temp' && alt ? <Sounding hour={picked} /> : view === 'route' ? spatial('temp') : <TimeHeight hours={hours} index={at} onPick={setIndex} mode="temp" />}
        </Tile> : null}
        {shown('theta') ? <Tile {...tile('theta')} title="θe · Pseudopotentialtemperatur" span="lg:col-start-1 lg:row-start-2" note={te850 === null ? '' : `850 hPa ${(te850 - 273.15).toFixed(1)} °C`}
          legend={<><Scale label="θe-Farbskala (Theta-ps)" stops={[-9, 3, 15, 27, 39, 51, 63, 75]} tone={thetaRgb} unit="°C" /><Keys items={[['line', '#475569', 'θe alle 3 °C (Farbstufen & Linien)'], ['dash', '#fbbf24', '850 hPa']]} /><p>{BARBS}</p></>}
          side={<><Facts items={airMass(picked)} />{view === 'route' ? <p className="text-muted-foreground">{route.label}</p> : null}</>}>
          {view === 'route' ? spatial('theta') : <TimeHeight hours={hours} index={at} onPick={setIndex} mode="theta" />}
        </Tile> : null}
        {shown('snow') ? <Tile {...tile('snow')} title="Schneefallgrenze" span="lg:col-start-1 lg:row-start-3" note={zeros.length ? `0 °C ${Math.round(zeros[0]! / 10) * 10} m` : ''}
          legend={<><Keys items={[['line', '#f4faff', 'Schneefallgrenze'], ['dash', '#5fd4c8', 'Nullgradgrenze'], ['area', '#bfe3f7', 'Übergangsbereich Schnee/Regen']]} /><p>Schnitt entlang der Strecke, mit Stationsabgleich wie auf der öffentlichen Seite</p></>}
          side={<Facts items={[['Nullgradgrenzen', zeros.map(z => `${Math.round(z)} m`).join(' · ') || 'keine'], ['T 850 hPa', text(l850?.t, '°C')], ['Niederschlag', text(s?.precip, 'mm')], ['T / Td Boden', s ? `${s.t.toFixed(1)} / ${s.td.toFixed(1)} °C` : '–']]} />}>
          <SnowSection time={picked.time} now={now} model={model} choose={view !== 'route' && open === 'snow'} {...(view === 'route' ? {points: route.points, data: snowData, ...(terrain.data ? {terrain: terrain.data} : {})} : {})} />
        </Tile> : null}
        {shown('wind') ? <Tile {...tile('wind')} title={view === 'route' ? 'Wind · Strecke' : `Wind · ${run.range}`} span="lg:col-start-2 lg:row-start-1"
          legend={<><Scale label="Windfarbskala" stops={SPEED_STOPS.slice(0, 7).map(x => x[0])} tone={speedRgb} unit="km/h" /><Keys items={[['line', '#f8fafc', 'Isotachen alle 10 km/h, fett 50 / 100 km/h']]} /><p>{view === 'route' ? `Windfiedern in Kartenorientierung: N oben · O rechts · Schaft zur Windherkunft. ${BARBS}` : BARBS}</p></>}
          side={<><Facts items={[['Böen am Boden', text(s?.gust, 'km/h', 0)], ['Stärkster Wind', a.strongest ? `${Math.round(a.strongest.ws!)} km/h · ${a.strongest.p} hPa` : '–'], ['Scherung 0–1 km', speed(a.shear1)], ['Scherung 0–6 km', speed(a.shear6)]]} /></>}>
          {view === 'route' ? spatial('wind') : <TimeHeight hours={hours} index={at} onPick={setIndex} mode="wind" />}
        </Tile> : null}
        {shown('column') ? <Tile {...tile('column')} title={view === 'route' ? 'Wind · Strömung' : 'Wind · Säule'} span="lg:col-start-2 lg:row-start-2" note={a.strongest ? `max. ${Math.round(a.strongest.ws!)} km/h · ${a.strongest.p} hPa` : ''}
          legend={view === 'route' ? <><Scale label="Windfarbskala" stops={FLOW_SPEED_STOPS.slice(0, 7).map(x => x[0])} tone={flowSpeedRgb} unit="km/h" /><p>Farbe: gesamte Windstärke. Bewegung: Windanteil entlang der Strecke (0–6’000 m), kein Querwind. Bodennah dem Gelände folgend, keine modellierte Vertikalbewegung.</p></> : <><Scale label="Windfarbskala" stops={SPEED_STOPS.slice(0, 7).map(x => x[0])} tone={speedRgb} unit="km/h" /><p>Blick von Süden · Pfeil: wohin der Wind weht · ≈ Zwischenwert</p></>}
          side={<Facts items={[['Böen am Boden', text(s?.gust, 'km/h', 0)], ['Stärkster Wind', a.strongest ? `${Math.round(a.strongest.ws!)} km/h · ${a.strongest.p} hPa${a.strongest.wd === null ? '' : ` · ${compass(a.strongest.wd)}`}` : '–'], ['Scherung 0–1 km', speed(a.shear1)], ['Scherung 0–6 km', speed(a.shear6)]]} />}>
          {view === 'route' ? spatial('flow') : <div className={`mx-auto w-full ${open ? 'max-w-[calc((100cqh-3rem)*1.5)]' : 'max-w-[calc(100cqh*0.78)]'}`}><WindLevels profile={a.profile} hasSurface={Boolean(s)} controls={open === 'column'} /></div>}
        </Tile> : null}
        {shown('hodo') ? <Tile {...tile('hodo')} title="Hodograph" span="lg:col-start-2 lg:row-start-3" note={`0–6 km ${short(a.shear6)} m/s`}
          legend={<><Keys items={HODOGRAPH_BANDS.map((b): [KeyKind, string, string] => ['line', b.tone, `${b.label} über Grund`])} /><p>Ringe in m/s · Punkt = Modellfläche · ✕ Zugrichtung (Bunkers, rechts)</p></>}
          side={<><Facts items={[['Scherung 0–1 km', speed(a.shear1)], ['Scherung 0–6 km', speed(a.shear6)], ['Helizität 0–1 km', text(a.srh1, 'm²/s²', 0)], ['Helizität 0–3 km', text(a.srh3, 'm²/s²', 0)]]} /></>}>
          <Hodograph profile={a.profile} storm={a.storm} />
        </Tile> : null}
        {shown('moist') ? <Tile {...tile('moist')} title="Wolken & Feuchte" span="lg:col-start-3 lg:row-start-1" note={`PW ${short(a.water)} mm`}
          legend={<><Scale label="Feuchtefarbskala" stops={HUMIDITY_STOPS.slice(0, 6).map(x => x[0])} tone={humidityRgb} unit="%" /><Keys items={[['area', '#e2e8f0', 'Wolke: je deckender, desto mehr Bedeckung'], ['area', '#7089b2', 'Schattierte Unterseite · hohe Wolken durchscheinend'], ['line', '#ffffff', 'Wolkenobergrenze (4/8)'], ['line', '#a5c8f5', 'Wolkenuntergrenze (4/8)'], ['dash', 'currentColor', 'Stockwerksgrenzen 800 / 400 hPa'], ['dash', '#f8fafc', 'Feuchte 70 % und 90 %'], ['line', '#38bdf8', 'Nullgradgrenze'], ['area', '#e2e8f0', 'Balken unten: Bedeckung in Achteln'], ['area', '#38bdf8', 'Niederschlag mm/h']]} /></>}
          side={<>
            <ul data-testid="air-cloud-now" className="grid gap-2">{DECKS.map(d => { const cover = s?.[d.key] ?? null; return <li key={d.key} className="grid grid-cols-[3.5rem_minmax(0,1fr)_2.5rem] items-center gap-2">
              <span>{d.short}</span>
              <span data-okta={okta(cover) ?? ''} className="grid h-4 grid-cols-8 gap-0.5">{Array.from({ length: 8 }, (_, i) => <span key={i} className={`rounded-xs ${i < (okta(cover) ?? 0) ? 'bg-slate-200' : 'bg-slate-800'}`} />)}</span>
              <span className="text-right font-semibold">{cover === null ? '–' : `${okta(cover)}/8`}</span>
            </li>; })}</ul>
            <Facts items={[['Niederschlag', text(s?.precip, 'mm')], ['Ausfällbares Wasser', text(a.water, 'mm')], ['HKN Bodenpaket', a.level(sb?.lcl)], ['Feuchte 850 hPa', text(l850?.rh, '%', 0)], ['Taupunkt Boden', text(s?.td, '°C')]]} /></>}>
          {view === 'route' ? spatial('moist') : <TimeHeight hours={hours} index={at} onPick={setIndex} mode="moist" />}
        </Tile> : null}
        {shown('low') ? <Tile {...tile('low')} title="Untere Schichten" span="lg:col-start-3 lg:row-start-2" note={`${fogSummary(fog)} · Modell${view === 'route' ? ` bei ${selected.name}` : ''}`}
          legend={<><Scale label="Feuchtefarbskala" stops={HUMIDITY_STOPS.slice(0, 6).map(x => x[0])} tone={humidityRgb} unit="%" /><Keys items={[['area', '#f1f5f9', 'Wolke: je deckender, desto mehr Bedeckung'], ['line', '#ffffff', 'Wolkenobergrenze (4/8)'], ['line', '#a5c8f5', 'Wolkenuntergrenze (4/8)'], ['dash', '#67e8f9', 'Nebeluntergrenze · Modellabschätzung'], ['dash', '#ffffff', 'Nebelobergrenze · nur bei geschlossenem Deckel'], ['area', '#fde047', 'schraffiert: Inversion (durchgehendes Band)'], ['line', '#f8fafc', '0 °C'], ['line', '#475569', 'Isothermen jedes Grad'], ['area', '#64748b', 'unter Grund']]} /><p>Höhe in m ü. M. bis {LOW_TOP} m · {BARBS}</p></>}
          side={<><p className="mb-2 text-xs text-muted-foreground">{view === 'route' ? `Einzelprofil bei ${selected.name}` : selected.name}</p><Facts items={[...fogFacts, ...(inversions.length ? inversions.map((v, i): Fact => [`Inversion ${i + 1}`, `${Math.round(v.base / 10) * 10}–${Math.round(v.top / 10) * 10} m · +${v.dT.toFixed(1)} K`]) : [['Inversion', 'keine'] as Fact]), ['Tiefe Wolken', s?.low == null ? '–' : `${okta(s.low)}/8`], ['T / Td Boden', s ? `${s.t.toFixed(1)} / ${s.td.toFixed(1)} °C` : '–'], ...a.profile.slice(1).filter(l => l.z <= LOW_TOP).map((l): Fact => [`${l.p} hPa · ${Math.round(l.z / 10) * 10} m`, `${l.t.toFixed(1)} °C · ${Math.round(l.rh)} %${l.ws === null || l.wd === null ? '' : ` · ${compass(l.wd)} ${Math.round(l.ws)} km/h`}`])]} /></>}>
          {view === 'route' ? spatial('low') : <LowSection hours={hours} index={at} onPick={setIndex} />}
        </Tile> : null}
        {shown('skewt') ? <Tile {...tile('skewt')} title="Skew-T" span="lg:col-start-3 lg:row-start-3" note={`CAPE ${short(sb?.cape)} · LI ${short(sb?.lifted, 1)}`} alt={swap('Tabelle')}
          legend={<><Keys items={[['line', '#fb7185', 'Temperatur'], ['line', '#38bdf8', 'Taupunkt'], ['dash', '#fbbf24', 'Gehobenes Bodenpaket'], ['area', '#f43f5e', 'CAPE'], ['area', '#38bdf8', 'CIN'], ['area', '#fde047', 'Inversion'], ['line', '#f59e0b', 'Trockenadiabaten'], ['dash', '#22c55e', 'Feuchtadiabaten'], ['dash', '#2dd4bf', 'Mischungsverhältnis 1 · 2 · 4 · 7 · 10 · 16 g/kg'], ['area', '#64748b', 'unter Grund']]} /><p>HKN · NFK · GGN, Höhen in m ü. M. · {BARBS}</p></>}
          side={<Facts items={[['CAPE Boden', text(sb?.cape, 'J/kg', 0)], ['CIN Boden', sb?.cin == null ? '–' : text(sb.cin, 'J/kg', 0)], ['CAPE ML 50 hPa', text(ml?.cape, 'J/kg', 0)], [`CAPE ${run.label}`, text(s?.cape, 'J/kg', 0)], ['Lifted Index', text(sb?.lifted, 'K')], ['HKN', a.level(sb?.lcl)], ['NFK', a.level(sb?.lfc)], ['GGN', a.level(sb?.el)], ['Ausfällbares Wasser', text(a.water, 'mm')], ...airMass(picked).slice(1)]} />}>
          {open === 'skewt' && alt ? <div className="h-full overflow-auto"><LevelTable hour={picked} /></div> : <SkewT profile={a.profile} parcel={sb ?? null} />}
        </Tile> : null}
      </div>
      <section aria-label="Zeitsteuerung" aria-keyshortcuts="ArrowLeft ArrowRight" data-testid="air-timebar" className="sticky bottom-2 z-20 shrink-0 rounded-lg border border-border bg-card/95 px-3 py-2 shadow-lg backdrop-blur lg:static">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex shrink-0 items-center gap-1">
            <Button size="icon" variant="ghost" aria-label="Eine Stunde zurück" onClick={() => step(-1)}><SkipBack className="size-4" /></Button>
            <Button size="icon" aria-label={playing ? 'Anhalten' : 'Abspielen'} onClick={() => setPlaying(v => !v)}>{playing ? <Pause className="size-4" /> : <Play className="size-4" />}</Button>
            <Button size="icon" variant="ghost" aria-label="Eine Stunde vor" onClick={() => step(1)}><SkipForward className="size-4" /></Button>
            <Button size="sm" variant="secondary" onClick={() => { setNow(Date.now()); setIndex(0); }}>Jetzt</Button>
          </div>
          <Choice label="Abspieltempo" value={pace} options={PACES} onChange={setPace} />
        </div>
        {model === 'icon_eu' ? <div ref={dayStrip} role="group" aria-label="Prognosetag" className="relative mt-2 flex min-w-0 max-w-full gap-1 overflow-x-auto rounded-md bg-accent/10 p-1">
          {days.map(day => <button key={day.key} type="button" aria-pressed={day.key === selectedDay} className={pill(day.key === selectedDay)} onClick={() => { setPlaying(false); setIndex(day.start); }}>{day.label}</button>)}
        </div> : null}
        <FilmstripTimeline
          frames={timelineFrames}
          idx={at}
          isMobile={isMobile}
          playing={playing}
          color="var(--brand-blue)"
          bandMode="forecast-only"
          snapLabel
          compact
          ariaLabel="Zeitpunkt"
          formatBubble={d => d.getTime() === hours[0]!.time ? `Jetzt · ${airTime(d.getTime())}` : `${airTime(d.getTime())} · +${Math.round((d.getTime() - hours[0]!.time) / 3600000)} h`}
          onChange={i => { setPlaying(false); setIndex(i); }}
          onScrubMs={ms => { if (ms !== null) setPlaying(false); }}
        />
      </section>
    </>}
  </div></AirZoom.Provider></AirProbe.Provider>;
}

function airMass(hour: AirHour): Fact[] {
  const l = hour.levels.find(x => x.p === 850), te = l ? thetaE(l.t, l.rh, 850) : null;
  return [['T 850 hPa', text(l?.t, '°C')], ['θe 850 hPa', text(te === null ? null : te - 273.15, '°C')], ['Nullgradgrenzen', zeroHeights(hour.levels).map(z => `${Math.round(z)} m`).join(' · ') || 'keine']];
}
