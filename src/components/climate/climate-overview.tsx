import { useEffect, useMemo, useRef } from 'react';
import { ChevronLeft, ChevronRight, CloudRain, Map as MapIcon, MapPin, Thermometer, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Choice } from '@/components/stations/controls';
import { REGION_MIN_STATIONS, type StationBalance } from '@/lib/climate-region';
import type { ClimateAssessment } from '@/lib/climate-appearance';
import type { ClimateRegionData } from '@/lib/climate-monitor.server';
import { RAIN_SCALE, TEMP_SCALE, classColor, type ClimateScale } from '@/lib/climate-field';
import { ClimateRegion, type RegionField, type RegionMarker } from './climate-region';
import { TONE, dateCH, num, signed } from './climate-monitor';

const NONE = 'Ohne Einordnung';
const tempText = (s: StationBalance) => s.tempDev === null ? '–' : signed(s.tempDev, 1);
const rainText = (s: StationBalance) => s.rainRatio === null ? '–' : `${num(s.rainRatio * 100)} %`;

/** Kompakte Farbleiste: jede Klasse gleich breit, Beschriftung an ausgewählten Grenzen (Position in Klassenbreiten). */
function Legend({ scale, labels, unit }: { scale: ClimateScale; labels: [number, string][]; unit: string }) {
  const n = scale.colors.length;
  return <div className="mt-1" aria-hidden="true" data-testid="climate-legend">
    <div className="flex h-2.5 overflow-hidden rounded-sm ring-1 ring-white/20">{scale.colors.map((c, i) => <span key={i} className="flex-1" style={{ background: `rgb(${c[0]},${c[1]},${c[2]})` }} />)}</div>
    <div className="relative mt-0.5 h-3.5 text-[10px] tabular-nums text-muted-foreground">{labels.map(([at, text]) => <span key={at} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${at / n * 100}%` }}>{text}</span>)}<span className="absolute right-0 hidden sm:inline">{unit}</span></div>
  </div>;
}
const TEMP_LABELS: [number, string][] = [[1, '−7'], [4, '−4'], [6, '−2'], [8, '−1'], [9.5, '0'], [11, '+1'], [13, '+2'], [15, '+4'], [18, '+7']];
const RAIN_LABELS: [number, string][] = [[1, '15'], [3, '50'], [5, '80'], [6.5, '100'], [8, '120'], [10, '180'], [12, '300']];

function MapTile({ icon: Icon, title, a, value, unit, note, field, legend, markers, selected, onPick }: { icon: LucideIcon; title: string; a: ClimateAssessment; value: string; unit: string; note: string; field: RegionField | null; legend: [number, string][]; markers: RegionMarker[]; selected: string | undefined; onPick: (id: string) => void }) {
  const color = TONE[a.tone];
  return <section aria-label={title} className="min-w-0 rounded-lg bg-card p-3 shadow-md sm:p-4">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
      <div className="min-w-0"><h3 className="flex items-center gap-2 text-base font-semibold"><Icon className="size-5 shrink-0" style={{ color }} aria-hidden />{title}</h3><p className="mt-0.5 text-xs font-medium" style={{ color }}>{a.label}</p></div>
      <p className="text-right text-3xl font-bold leading-none tabular-nums">{value}<span className="ml-1 text-sm font-normal text-muted-foreground">{unit}</span></p>
    </div>
    <div className="mx-auto mt-1 max-w-md"><ClimateRegion color={color} field={field} markers={markers} selected={selected} onPick={onPick} />{field && <Legend scale={field.scale} labels={legend} unit={unit} />}</div>
    <p className="mt-1 text-[11px] text-muted-foreground">{note}</p>
  </section>;
}

export type ClimateView = 'region' | 'station';
/** Gemeinsamer kompakter Kopf beider Reiter; die Karten stehen im Vordergrund. */
export function ClimateHead({ years, year, view, onYear, onView }: { years: number[]; year: number | null; view: ClimateView; onYear: (year: number) => void; onView: (view: ClimateView) => void }) {
  const index = year === null ? -1 : years.indexOf(year), prev = years[index - 1], next = index >= 0 ? years[index + 1] : undefined;
  const arrow = 'size-9 shrink-0 rounded-full bg-white/10 hover:bg-white/20 [&_svg]:size-5';
  // Filmstreifen: alle Jahre nebeneinander, das gewählte rastet in der Mitte ein; Wischen wählt das Jahr in der Mitte.
  const strip = useRef<HTMLDivElement>(null), settle = useRef<number | undefined>(undefined), mounted = useRef(false);
  const middle = (el: HTMLElement) => el.offsetLeft + el.offsetWidth / 2;
  const center = (y: number, smooth: boolean) => {
    const box = strip.current, el = box?.querySelector<HTMLElement>(`[data-year="${y}"]`);
    if (!box || !el) return;
    box.scrollTo({ left: middle(el) - box.clientWidth / 2, behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  };
  useEffect(() => { if (year === null || years.length === 0) return; center(year, mounted.current); mounted.current = true; }, [year, years.length]);
  useEffect(() => () => window.clearTimeout(settle.current), []);
  const onScroll = () => {
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      const box = strip.current; if (!box) return;
      const mid = box.scrollLeft + box.clientWidth / 2;
      let best: HTMLElement | null = null, dist = Infinity;
      box.querySelectorAll<HTMLElement>('[data-year]').forEach(el => { const d = Math.abs(middle(el) - mid); if (d < dist) { dist = d; best = el; } });
      const y = Number((best as HTMLElement | null)?.dataset['year']);
      if (Number.isInteger(y) && y !== year) onYear(y);
    }, 180);
  };
  return <div className="mb-3 rounded-lg bg-card px-3 py-2 shadow-md sm:px-4 sm:py-3">
    {year !== null && <div role="group" aria-label="Jahr" className="mx-auto grid max-w-xl grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
      <Button size="icon" variant="ghost" className={arrow} aria-label="Vorheriges Jahr" disabled={prev === undefined} onClick={() => { if (prev !== undefined) onYear(prev); }}><ChevronLeft /></Button>
      <div ref={strip} onScroll={onScroll} data-testid="climate-years" className="relative flex snap-x snap-mandatory items-center overflow-x-auto overscroll-x-contain px-[calc(50%-2rem)] [scrollbar-width:none] [mask-image:linear-gradient(90deg,transparent,black_28%,black_72%,transparent)]">
        {years.map(y => <button key={y} type="button" data-year={y} aria-current={y === year ? 'true' : undefined} aria-label={`Jahr ${y}`} {...(y === year ? { 'data-testid': 'climate-year' } : {})}
          onClick={() => { center(y, true); if (y !== year) onYear(y); }}
          className="h-11 w-16 shrink-0 snap-center rounded-md text-center text-base font-medium leading-none tabular-nums text-muted-foreground outline-hidden transition-[font-size,color] focus-visible:ring-2 focus-visible:ring-white/70 aria-[current=true]:text-2xl aria-[current=true]:font-bold aria-[current=true]:text-card-foreground">{y}</button>)}
      </div>
      <Button size="icon" variant="ghost" className={arrow} aria-label="Nächstes Jahr" disabled={next === undefined} onClick={() => { if (next !== undefined) onYear(next); }}><ChevronRight /></Button>
    </div>}
    <div role="group" aria-label="Ansicht" className="mt-2 flex justify-center gap-1">
      <Choice active={view === 'region'} onClick={() => onView('region')}><MapIcon className="size-4" />Überblick</Choice>
      <Choice active={view === 'station'} onClick={() => onView('station')}><MapPin className="size-4" />Stationen im Detail</Choice>
    </div>
  </div>;
}

/** Regionsübersicht: der Oberthurgau als Ganzes aus allen Stationen, darunter jede Station zur Auswahl. */
export function ClimateOverview({ data, pending, failed, selected, onStation, onRetry }: {
  data: ClimateRegionData | undefined; pending: boolean; failed: boolean; selected: string | undefined;
  onStation: (id: string) => void; onRetry: () => void;
}) {
  const region = data?.region ?? null, stations = data?.stations ?? [], norm = data?.norm ?? null;
  const ref = !norm ? 'dem langjährigen Schnitt' : norm.localTemp && norm.localRain ? `dem langjährigen Schnitt ${norm.from}–${norm.to} des jeweiligen Standorts` : norm.localTemp ? `dem langjährigen Schnitt ${norm.from}–${norm.to} (Temperatur je Standort, Niederschlag Güttingen)` : `dem langjährigen Schnitt von Güttingen ${norm.from}–${norm.to}`;
  const marker = (text: (s: StationBalance) => string, scale: ClimateScale, value: (s: StationBalance) => number | null): RegionMarker[] => stations.map(s => { const v = value(s); return { id: s.id, name: s.name, lat: s.lat, lon: s.lon, text: text(s), color: v === null ? TONE.neutral : classColor(scale, v) }; });
  const tempOf = (s: StationBalance) => s.tempDev, rainOf = (s: StationBalance) => s.rainRatio === null ? null : s.rainRatio * 100;
  // Stabile Referenz je Datenstand: die Karte rechnet ihr Farbfeld nur bei neuen Werten neu.
  const fields = useMemo(() => {
    const of = (scale: ClimateScale, value: (s: StationBalance) => number | null): RegionField | null => {
      const points = stations.flatMap(s => { const v = value(s); return v === null ? [] : [{ lat: s.lat, lon: s.lon, value: v }]; });
      return points.length >= REGION_MIN_STATIONS ? { scale, points } : null;
    };
    return { temp: of(TEMP_SCALE, tempOf), rain: of(RAIN_SCALE, rainOf) };
  }, [data?.stations]);
  const few = (n: number) => n < REGION_MIN_STATIONS ? `Nur ${num(n)} bewertbare ${n === 1 ? 'Station' : 'Stationen'}: Die Fläche bleibt ohne Einordnung.` : `Fläche: zwischen ${num(n)} Stationen rechnerisch verteilt.`;
  return <section aria-label="Der Oberthurgau im Überblick">
    {region && <div className="rounded-lg bg-card px-3 py-2 shadow-md sm:px-4" aria-live="polite" data-testid="climate-head">
      <div className="flex flex-wrap gap-2" aria-label="Jahresbilanz der Region">
        {([[region.temperature, region.tempDev === null ? '' : ` · ${signed(region.tempDev, 1)} °C`], [region.rain, region.rainRatio === null ? '' : ` · ${num(region.rainRatio * 100)} %`]] as const).map(([a, extra], i) =>
          <span key={i} className="rounded-full px-2.5 py-1 text-xs font-semibold sm:text-sm" style={{ color: TONE[a.tone], background: `${TONE[a.tone]}20` }}>{a.label === NONE ? `${i === 0 ? 'Temperatur' : 'Niederschlag'}: ohne Einordnung` : a.label}{extra}</span>)}
      </div>
      <p className="mt-2 flex flex-wrap gap-1.5 text-xs">
        {data?.running && <span className="rounded-full bg-white/15 px-2 py-0.5 font-semibold">Bisheriger Jahresverlauf</span>}
        <span className="rounded-full bg-white/10 px-2 py-0.5 text-muted-foreground">{num(stations.length)} {stations.length === 1 ? 'Station' : 'Stationen'} mit Messwerten</span>
        {data?.through && <span className="rounded-full bg-white/10 px-2 py-0.5 text-muted-foreground">bis und mit {dateCH(data.through)}</span>}
      </p>
    </div>}

    {pending && !region ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">Das Wetterjahr wird geladen …</p>
      : failed || !region ? <div role="status" className="py-10 text-center text-sm text-muted-foreground">Die Messreihen sind momentan nicht erreichbar.<Button variant="ghost" className="ml-2" onClick={onRetry}>Erneut laden</Button></div>
      : stations.length === 0 ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">Für dieses Jahr liegen keine Tageswerte vor.</p>
      : <>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <MapTile icon={Thermometer} title="Temperatur" a={region.temperature} value={region.tempDev === null ? '–' : signed(region.tempDev, 1)} unit="°C" note={`${few(region.tempStations)} Zahlen: Abweichung je Station in °C.`} field={fields.temp} legend={TEMP_LABELS} markers={marker(tempText, TEMP_SCALE, tempOf)} selected={selected} onPick={onStation} />
        <MapTile icon={CloudRain} title="Niederschlag" a={region.rain} value={region.rainRatio === null ? '–' : num(region.rainRatio * 100)} unit="%" note={`${few(region.rainStations)} Zahlen: Anteil am langjährigen Schnitt je Station.`} field={fields.rain} legend={RAIN_LABELS} markers={marker(rainText, RAIN_SCALE, rainOf)} selected={selected} onPick={onStation} />
      </div>
      <section aria-label="Alle Stationen" className="mt-3 rounded-lg bg-card px-3 py-2 shadow-md sm:px-4">
        <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_4.5rem_1rem] items-center gap-2 pb-1 text-[11px] text-muted-foreground"><h3 className="text-sm font-semibold text-card-foreground">Alle Stationen</h3><span className="text-right">Temperatur</span><span className="text-right">Niederschlag</span><span /></div>
        <ul>{stations.map(s => <li key={s.id} className="border-t border-white/10">
          <button type="button" onClick={() => onStation(s.id)} aria-current={s.id === selected ? 'true' : undefined} aria-label={`${s.name}: Jahresbericht öffnen`}
            className="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_5.5rem_4.5rem_1rem] items-center gap-2 rounded-md text-left text-sm outline-hidden hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-white/70 aria-[current=true]:bg-white/10">
            <span className="min-w-0 truncate pl-1 font-medium">{s.name}</span>
            <span className="text-right font-semibold tabular-nums" style={{ color: TONE[s.temperature.tone] }}>{tempText(s)}{s.tempDev !== null && ' °C'}</span>
            <span className="text-right font-semibold tabular-nums" style={{ color: TONE[s.rain.tone] }}>{rainText(s)}</span>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
          </button></li>)}</ul>
      </section>
      <p className="mt-2 px-1 text-[11px] text-muted-foreground">Vergleich mit {ref}. Die Farbfläche verteilt die Werte der Stationen rechnerisch über die Region und ist keine flächendeckende Messung; die grosse Zahl ist die mittlere Station (Median). Ein Strich bedeutet zu wenige Messtage, eine graue Fläche zu wenige Stationen.{norm?.localTemp && ' Klimareferenz: MeteoSchweiz, Normperiode 1991–2020, standortbezogene interpolierte Temperaturwerte im 1-km-Raster.'}{norm?.localRain && ' Niederschlag: standortbezogene Werte aus demselben Raster.'}</p>
    </>}
  </section>;
}
