import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, CloudRain, MapPin, Maximize2, Thermometer, X, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { adjacentChronicleMonth, chronicleMonthSelectable, returnChronicleMonth } from '@/lib/climate-chronicle';
import { REGION_MIN_STATIONS, regionMonthSummary, regionSummary, type StationBalance } from '@/lib/climate-region';
import type { ClimateAssessment } from '@/lib/climate-appearance';
import type { ClimateRegionData } from '@/lib/climate-monitor.server';
import { RAIN_SCALE, TEMP_SCALE, classColor, type ClimateScale } from '@/lib/climate-field';
import { ClimateRegion, type RegionField, type RegionMarker } from './climate-region';
import { ClimateMonthChronicle } from './climate-months';
import { TONE, dateCH, num, signed } from './climate-monitor';

const NO_VALUE = '#8a94a0';
const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const tempText = (s: StationBalance) => s.tempDev === null ? '–' : signed(s.tempDev, 1);
const rainText = (s: StationBalance) => s.rainRatio === null ? '–' : `${num(s.rainRatio * 100)} %`;

/** Kompakte Farbleiste: jede Klasse gleich breit, Beschriftung an ausgewählten Grenzen (Position in Klassenbreiten). */
function Legend({ scale, labels, unit, reference }: { scale: ClimateScale; labels: [number, string][]; unit: string; reference: string | null }) {
  const n = scale.colors.length;
  return <div className="mt-2" data-testid="climate-legend">
    <div className="flex h-2.5 overflow-hidden rounded-sm ring-1 ring-white/20">{scale.colors.map((c, i) => <span key={i} className="flex-1" style={{ background: `rgb(${c[0]},${c[1]},${c[2]})` }} />)}</div>
    <div className="relative mt-0.5 h-3.5 text-[10px] tabular-nums text-muted-foreground">{labels.map(([at, text]) => <span key={at} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${at / n * 100}%` }}>{text}</span>)}<span className="absolute right-0 hidden sm:inline">{unit}</span></div>
    {reference && <p className="mt-1 text-xs font-medium text-card-foreground" data-testid="climate-rain-reference">{reference}</p>}
  </div>;
}
const TEMP_LABELS: [number, string][] = [[1, '−7'], [4, '−4'], [6, '−2'], [8, '−1'], [9.5, '0'], [11, '+1'], [13, '+2'], [15, '+4'], [18, '+7']];
const RAIN_LABELS: [number, string][] = [[1, '15'], [3, '50'], [5, '80'], [6.5, '100'], [8, '120'], [10, '180'], [12, '300']];

function MapTile({ icon: Icon, title, period, a, value, unit, actual, note, field, legend, markers, selected, onPick, reference = null }: { icon: LucideIcon; title: string; period: string; a: ClimateAssessment; value: string; unit: string; actual: string; note: string; field: RegionField | null; legend: [number, string][]; markers: RegionMarker[]; selected: string | undefined; onPick: (id: string) => void; reference?: string | null }) {
  const color = TONE[a.tone];
  const [expanded, setExpanded] = useState(false);
  const openMap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target instanceof Element && e.target.closest('[data-station], [role="dialog"], button')) return;
    setExpanded(true);
  };
  return <section aria-label={title} className="min-w-0 border-white/10 p-4 max-md:border-b max-md:last:border-b-0 sm:p-5 md:p-6">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight"><Icon className="size-5 shrink-0" style={{ color }} aria-hidden />{title}</h3>
        <p className="mt-1 text-sm font-medium" style={{ color }}>{a.label}</p>
      </div>
      <div className="text-right">
        <p className="text-4xl font-semibold leading-none tracking-tight tabular-nums sm:text-5xl">{value}<span className="ml-1 text-base font-normal tracking-normal text-muted-foreground">{unit}</span></p>
        <p className="mt-1.5 text-[10px] text-muted-foreground">Median der Stationen</p>
      </div>
    </div>
    <p className="mt-2 text-xs tabular-nums text-muted-foreground">{actual}</p>
    <div className="mx-auto mt-2 w-full"><div className="relative -mx-4 cursor-zoom-in sm:-mx-5 md:-mx-6" onClick={openMap}>
      <ClimateRegion label={`${title}: Stationen auf der Karte`} color={color} field={field} markers={markers} selected={selected} onPick={onPick} />
      <Button size="icon" variant="ghost" aria-label={`${title}: Karte vergrössern`} onClick={() => setExpanded(true)} className="absolute right-2 top-2 size-9 bg-card/90"><Maximize2 className="size-4" /></Button>
    </div>{field && <Legend scale={field.scale} labels={legend} unit={unit} reference={reference} />}</div>
    <p className="mt-2 border-t border-white/10 pt-2 text-[11px] leading-relaxed text-muted-foreground">{note}</p>
    <Dialog open={expanded} onOpenChange={setExpanded}>
      <DialogContent className="weather-detail z-[800] h-[100svh] w-screen max-w-none grid-rows-[auto_minmax(0,1fr)] gap-3 border-0 bg-background p-3 text-card-foreground sm:h-[94svh] sm:w-[96vw] sm:max-w-6xl sm:p-5 [&>button:last-child]:hidden">
        <div className="pr-10"><DialogTitle className="flex items-center gap-2"><Icon className="size-5" aria-hidden />{title}</DialogTitle><DialogDescription className="mt-1">{period}</DialogDescription></div>
        <DialogClose asChild><Button size="icon" variant="ghost" aria-label="Kartenansicht schliessen" className="absolute right-2 top-2"><X /></Button></DialogClose>
        <div className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] gap-3 rounded-xl border border-white/15 bg-card p-3 shadow-md max-sm:self-center max-sm:grid-rows-[auto_auto_auto] sm:p-5" data-testid="climate-expanded-tile">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-white/10 pb-3">
            <div className="min-w-0"><p className="text-lg font-semibold sm:text-xl">{a.label}</p><p className="mt-1 text-xs tabular-nums text-muted-foreground">{actual}</p></div>
            <div className="text-right"><p className="text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl">{value}<span className="ml-1 text-base font-normal text-muted-foreground">{unit}</span></p><p className="text-[10px] text-muted-foreground">Median der Stationen</p></div>
          </div>
          {expanded && <div className="relative h-full min-h-0 cursor-zoom-out max-sm:-mx-3 max-sm:aspect-[360/310]" data-testid="climate-map-fullview" onClick={e => {
            if (e.target instanceof Element && e.target.closest('[data-station], [data-testid="climate-callout"], button')) return;
            setExpanded(false);
          }}>
            <ClimateRegion label={`${title}: Vergrösserte Karte`} color={color} field={field} markers={markers} selected={selected} onPick={id => { setExpanded(false); onPick(id); }} expanded />
          </div>}
          <div className="border-t border-white/10 pt-1">{field && <Legend scale={field.scale} labels={legend} unit={unit} reference={reference} />}<p className="mt-2 text-[11px] text-muted-foreground">{note}</p></div>
        </div>
      </DialogContent>
    </Dialog>
  </section>;
}

/** Gemeinsamer kompakter Kopf; die Monats- und Stationswahl folgt darunter. */
export function ClimateHead({ years, year, onYear }: { years: number[]; year: number | null; onYear: (year: number) => void }) {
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
  return <div className="mb-4 px-1 py-1">
    {year !== null && <div role="group" aria-label="Jahr" className="mx-auto grid max-w-xl grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
      <Button size="icon" variant="ghost" className={arrow} aria-label="Vorheriges Jahr" disabled={prev === undefined} onClick={() => { if (prev !== undefined) onYear(prev); }}><ChevronLeft /></Button>
      <div ref={strip} onScroll={onScroll} data-testid="climate-years" className="relative flex snap-x snap-mandatory items-center overflow-x-auto overscroll-x-contain px-[calc(50%-2rem)] [scrollbar-width:none] [mask-image:linear-gradient(90deg,transparent,black_28%,black_72%,transparent)]">
        {years.map(y => <button key={y} type="button" data-year={y} aria-current={y === year ? 'true' : undefined} aria-label={`Jahr ${y}`} {...(y === year ? { 'data-testid': 'climate-year' } : {})}
          onClick={() => { center(y, true); if (y !== year) onYear(y); }}
          className="h-11 w-16 shrink-0 snap-center rounded-md text-center text-base font-medium leading-none tabular-nums text-muted-foreground outline-hidden transition-[font-size,color] focus-visible:ring-2 focus-visible:ring-white/70 aria-[current=true]:text-2xl aria-[current=true]:font-bold aria-[current=true]:text-card-foreground">{y}</button>)}
      </div>
      <Button size="icon" variant="ghost" className={arrow} aria-label="Nächstes Jahr" disabled={next === undefined} onClick={() => { if (next !== undefined) onYear(next); }}><ChevronRight /></Button>
    </div>}
  </div>;
}

/** Monatswahl direkt über den Karten: zentrierte Auswahl, Wischen, Klick und Tastatur. */
function ClimateMonthStrip({ data, month, annual, onMonth }: {
  data: ClimateRegionData; month: number | null; annual: boolean; onMonth: (month: number | null) => void;
}) {
  const strip = useRef<HTMLDivElement>(null), timer = useRef<number | undefined>(undefined), interacting = useRef(false);
  const remembered = useRef<{ year: number | null; month: number | null }>({ year: null, month: null });
  useEffect(() => {
    if (remembered.current.year !== data.year) remembered.current = { year: data.year, month: null };
    if (month !== null) remembered.current.month = month;
  }, [month, data.year]);
  const returnMonth = returnChronicleMonth(data.months, remembered.current.year === data.year ? remembered.current.month : null);
  const prev = adjacentChronicleMonth(data.months, month, -1), next = adjacentChronicleMonth(data.months, month, 1);
  const center = (m: number) => {
    const box = strip.current, el = box?.querySelector<HTMLElement>(`[data-month="${m}"]`);
    if (box && el) box.scrollTo({ left: el.offsetLeft + el.offsetWidth / 2 - box.clientWidth / 2, behavior: 'auto' });
  };
  useEffect(() => { interacting.current = false; if (month !== null) center(month); }, [month, data.year]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const onScroll = () => {
    if (!interacting.current) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const box = strip.current; if (!box) return;
      const mid = box.scrollLeft + box.clientWidth / 2;
      let best: number | null = null, distance = Infinity;
      box.querySelectorAll<HTMLButtonElement>('[data-month]').forEach(el => {
        if (el.disabled) return;
        const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - mid);
        if (d < distance) { distance = d; best = Number(el.dataset['month']); }
      });
      interacting.current = false;
      if (best !== null && best !== month) onMonth(best);
    }, 180);
  };
  return <div role="group" aria-label="Monat für die Klimakarten" className="mb-3 grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-1 rounded-lg bg-card p-2 shadow-md">
    <Button size="icon" variant="ghost" aria-label="Vorheriger Monat" disabled={prev === null} onClick={() => { if (prev !== null) onMonth(prev); }}><ChevronLeft /></Button>
    <div ref={strip} data-testid="climate-month-strip" onScroll={onScroll} onPointerDown={() => { interacting.current = true; }} onWheel={() => { interacting.current = true; }}
      onKeyDown={e => { const m = e.key === 'ArrowLeft' ? prev : e.key === 'ArrowRight' ? next : null; if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); if (m !== null) onMonth(m); } }}
      className="relative flex snap-x snap-mandatory items-center overflow-x-auto overscroll-x-contain px-[calc(50%-3.5rem)] [scrollbar-width:none] [mask-image:linear-gradient(90deg,transparent,black_10%,black_90%,transparent)]">
      {data.months.map(m => <button key={m.month} type="button" data-month={m.month} disabled={!chronicleMonthSelectable(m)} aria-label={`${MONTH_NAMES[m.month]} ${data.year}`} aria-current={m.month === month ? 'true' : undefined}
        onClick={() => onMonth(m.month)} className="h-12 w-28 shrink-0 snap-center rounded-md px-3 text-center text-xs font-medium text-muted-foreground outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30 aria-[current=true]:bg-white/15 aria-[current=true]:ring-1 aria-[current=true]:ring-white/40 aria-[current=true]:ring-inset aria-[current=true]:text-base aria-[current=true]:font-bold aria-[current=true]:text-card-foreground">{MONTH_NAMES[m.month]}</button>)}
    </div>
    <span aria-live="polite" className="sr-only" data-testid="climate-card-period">{annual ? `Jahr ${data.year}` : month === null ? 'Kein Monat verfügbar' : `${MONTH_NAMES[month]} ${data.year}`}</span>
    <Button size="icon" variant="ghost" aria-label="Nächster Monat" disabled={next === null} onClick={() => { if (next !== null) onMonth(next); }}><ChevronRight /></Button>
    <Button size="sm" variant="ghost" disabled={annual && returnMonth === null} onClick={() => onMonth(annual ? returnMonth : null)} className="bg-white/10">{annual ? 'Monat' : 'Jahr'}</Button>
  </div>;
}

/** Oben die Karten eines Monats, darunter der feste Jahresverlauf; die Jahresbilanz folgt als eigener Bereich. */
export function ClimateOverview({ data, month, annual, pending, failed, selected, onMonth, onStation, onRetry }: {
  data: ClimateRegionData | undefined; month: number | null; annual: boolean; pending: boolean; failed: boolean; selected: string | undefined;
  onMonth: (month: number | null) => void; onStation: (id: string) => void; onRetry: () => void;
}) {
  const cards = useRef<HTMLDivElement>(null);
  const selectFromChart = (m: number) => {
    onMonth(m);
    if (window.matchMedia('(max-width: 767px)').matches) cards.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  };
  const chosen = month === null ? undefined : data?.months.find(m => m.month === month);
  const region = (annual ? data?.region : chosen?.region) ?? null, stations = (annual ? data?.stations : chosen?.stations) ?? [], missing = (annual ? data?.missing : chosen?.missing) ?? [];
  const norm = data?.norm ?? null;
  const periodName = month === null ? null : MONTH_NAMES[month];
  // Stationen ohne Wert bleiben grau auf der Karte, statt zu verschwinden: so ist sichtbar, wo Messungen fehlen.
  const marker = (text: (s: StationBalance) => string, scale: ClimateScale, value: (s: StationBalance) => number | null, lines: (s: StationBalance) => string[]): RegionMarker[] => [
    ...stations.map(s => { const v = value(s); return { id: s.id, name: s.name, lat: s.lat, lon: s.lon, text: text(s), color: v === null ? NO_VALUE : classColor(scale, v), lines: v === null ? ['Zu wenige Messtage für einen Vergleich.'] : lines(s), report: true, muted: v === null }; }),
    ...missing.map(s => ({ id: s.id, name: s.name, lat: s.lat, lon: s.lon, text: '–', color: NO_VALUE, lines: [annual ? 'Keine Messwerte in diesem Jahr.' : 'Keine Messwerte in diesem Monat.'], report: false, muted: true })),
  ];
  const tempLines = (s: StationBalance) => [`Abweichung ${tempText(s)} °C`, ...(s.meanTemp === null ? [] : [`${annual ? 'Jahresmittel' : 'Monatsmittel'} ${num(s.meanTemp, 1)} °C`, ...(s.tempNorm === null ? [] : [`Langjähriger Schnitt ${num(s.tempNorm, 1)} °C`])])];
  const rainLines = (s: StationBalance) => [`${rainText(s)} des langjährigen Schnitts`, ...(s.rainSum === null ? [] : [`${annual ? 'Jahressumme' : 'Monatssumme'} ${num(s.rainSum)} mm`, ...(s.rainNorm === null ? [] : [`Langjähriger Schnitt ${num(s.rainNorm)} mm`])])];
  const periodSummary = data?.year != null ? annual && region ? regionSummary(region, data.year, data.running) : chosen ? regionMonthSummary(chosen.region, data.year, chosen.month) : null : null;
  const through = annual ? data?.through : chosen?.through;
  const tempOf = (s: StationBalance) => s.tempDev, rainOf = (s: StationBalance) => s.rainRatio === null ? null : s.rainRatio * 100;
  // Stabile Referenz je Datenstand: die Karte rechnet ihr Farbfeld nur bei neuen Werten neu.
  const fields = useMemo(() => {
    const of = (scale: ClimateScale, value: (s: StationBalance) => number | null): RegionField | null => {
      const points = stations.flatMap(s => { const v = value(s); return v === null ? [] : [{ lat: s.lat, lon: s.lon, value: v }]; });
      return points.length >= REGION_MIN_STATIONS ? { scale, points } : null;
    };
    return { temp: of(TEMP_SCALE, tempOf), rain: of(RAIN_SCALE, rainOf) };
  }, [stations]);
  const few = (n: number) => n < REGION_MIN_STATIONS ? `${num(n)} Stationen · keine Flächenschätzung` : `Rechnerische Schätzung aus ${num(n)} Stationen.`;
  return <section aria-label="Monatliche Klimakarten und Jahresverlauf">
    <div ref={cards} className="scroll-mt-3" data-testid="climate-card-start">
      {data && <ClimateMonthStrip data={data} month={month} annual={annual} onMonth={onMonth} />}
      {region && <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-1 text-xs" aria-live="polite" data-testid="climate-head">
        <p className="font-medium text-card-foreground">{periodName && data?.year ? `${periodName} ${data.year}` : `Jahr ${data?.year ?? ''}`}{through && <span className="font-normal text-muted-foreground"> · bis {dateCH(through)}</span>}</p>
        <p className="text-muted-foreground">{num(stations.length)} {stations.length === 1 ? 'Station' : 'Stationen'}</p>
      </div>}
      {periodSummary && <div className="mb-3 rounded-lg bg-card px-4 py-3 shadow-md sm:px-5 sm:py-4" data-testid="climate-month-summary"><p className="text-lg font-semibold leading-snug text-card-foreground sm:text-xl">{periodSummary}</p></div>}

      {pending && !data ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">Das Wetterjahr wird geladen …</p>
        : failed || !data ? <div role="status" className="py-10 text-center text-sm text-muted-foreground">Die Messreihen sind momentan nicht erreichbar.<Button variant="ghost" className="ml-2" onClick={onRetry}>Erneut laden</Button></div>
        : (!annual && !chosen) || !region ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">Für dieses Jahr ist noch kein Monat auswertbar.</p>
        : stations.length === 0 ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">Für diesen Zeitraum liegen keine Tageswerte vor.</p>
        : <>
        <div className="grid overflow-hidden rounded-lg bg-card shadow-md md:grid-cols-2 md:divide-x md:divide-white/10">
          <MapTile icon={Thermometer} title="Temperatur" period={annual ? `Jahr ${data.year}` : `${periodName} ${data.year}`} a={region.temperature} value={region.tempDev === null ? '–' : signed(region.tempDev, 1)} unit="°C" actual={region.meanTemp !== null ? `Ist ${num(region.meanTemp, 1)} °C${region.tempNorm !== null ? ` · Soll ${num(region.tempNorm, 1)} °C` : ''}` : 'Kein auswertbares Temperaturmittel'} note={few(region.tempStations)} field={fields.temp} legend={TEMP_LABELS} markers={marker(tempText, TEMP_SCALE, tempOf, tempLines)} selected={selected} onPick={onStation} />
          <MapTile icon={CloudRain} title="Niederschlag" period={annual ? `Jahr ${data.year}` : `${periodName} ${data.year}`} a={region.rain} value={region.rainRatio === null ? '–' : num(region.rainRatio * 100)} unit="%" actual={region.rainSum !== null ? `Ist ${num(region.rainSum)} mm${region.rainNorm !== null ? ` · Soll ${num(region.rainNorm)} mm` : ''}` : 'Keine auswertbare Niederschlagssumme'} note={few(region.rainStations)} reference={region.rainNorm === null ? 'Langjähriger Schnitt (Soll): nicht verfügbar' : `Langjähriger Schnitt (Soll): ${num(region.rainNorm)} mm (entspricht 100 %)`} field={fields.rain} legend={RAIN_LABELS} markers={marker(rainText, RAIN_SCALE, rainOf, rainLines)} selected={selected} onPick={onStation} />
        </div>
        <p className="mt-3 px-1 text-xs text-muted-foreground"><MapPin className="mr-1.5 inline size-3.5 align-[-2px]" aria-hidden />Station antippen für Details.</p>
        <p className="mt-3 px-1 text-[11px] leading-relaxed text-muted-foreground">{norm ? `Norm: MeteoSchweiz ${norm.from}–${norm.to}${norm.localTemp || norm.localRain ? ' · 1-km-Raster' : ' · Güttingen'}` : 'Keine Norm verfügbar'} · Gestrichelt: Kantonsgrenze · Grau: ohne ausreichende Messwerte.</p>
      </>}
    </div>
    {data && data.months.length === 12 && <ClimateMonthChronicle months={data.months} selected={month} onSelect={selectFromChart} />}
  </section>;
}
