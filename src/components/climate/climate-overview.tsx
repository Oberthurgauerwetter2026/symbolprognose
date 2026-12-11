import { ChevronRight, CloudRain, Thermometer, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Stepper } from '@/components/stations/controls';
import { REGION_MIN_STATIONS, type StationBalance } from '@/lib/climate-region';
import type { ClimateAssessment } from '@/lib/climate-appearance';
import type { ClimateRegionData } from '@/lib/climate-monitor.server';
import { ClimateRegion, type RegionMarker } from './climate-region';
import { TONE, dateCH, num, signed } from './climate-monitor';

const NONE = 'Ohne Einordnung';
const tempText = (s: StationBalance) => s.tempDev === null ? '–' : signed(s.tempDev, 1);
const rainText = (s: StationBalance) => s.rainRatio === null ? '–' : `${num(s.rainRatio * 100)} %`;

function MapTile({ icon: Icon, title, a, value, unit, note, markers, selected, onPick }: { icon: LucideIcon; title: string; a: ClimateAssessment; value: string; unit: string; note: string; markers: RegionMarker[]; selected: string | undefined; onPick: (id: string) => void }) {
  const color = TONE[a.tone];
  return <section aria-label={title} className="min-w-0 rounded-lg bg-card p-3 shadow-md sm:p-4">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
      <div className="min-w-0"><h3 className="flex items-center gap-2 text-base font-semibold"><Icon className="size-5 shrink-0" style={{ color }} aria-hidden />{title}</h3><p className="mt-0.5 text-sm font-semibold" style={{ color }}>{a.label}</p></div>
      <p className="text-right text-3xl font-bold leading-none tabular-nums">{value}<span className="ml-1 text-sm font-normal text-muted-foreground">{unit}</span></p>
    </div>
    <div className="mx-auto mt-1 max-w-md"><ClimateRegion color={color} markers={markers} selected={selected} onPick={onPick} /></div>
    <p className="text-[11px] text-muted-foreground">{note}</p>
  </section>;
}

/** Regionsübersicht: der Oberthurgau als Ganzes aus allen Stationen, darunter jede Station zur Auswahl. */
export function ClimateOverview({ data, pending, failed, selected, onStation, onYear, onRetry }: {
  data: ClimateRegionData | undefined; pending: boolean; failed: boolean; selected: string | undefined;
  onStation: (id: string) => void; onYear: (year: number) => void; onRetry: () => void;
}) {
  const region = data?.region ?? null, stations = data?.stations ?? [], years = data?.years ?? [], year = data?.year ?? null, norm = data?.norm ?? null;
  const index = year === null ? -1 : years.indexOf(year);
  const ref = norm ? `Güttingen ${norm.from}–${norm.to}` : 'dem Bezug';
  const marker = (text: (s: StationBalance) => string, a: (s: StationBalance) => ClimateAssessment): RegionMarker[] => stations.map(s => ({ id: s.id, name: s.name, lat: s.lat, lon: s.lon, text: text(s), color: TONE[a(s).tone] }));
  const few = (n: number) => n < REGION_MIN_STATIONS ? `Nur ${num(n)} bewertbare ${n === 1 ? 'Station' : 'Stationen'}: Die Fläche bleibt ohne Einordnung.` : `Fläche: mittlere Station von ${num(n)} Stationen.`;
  return <section aria-label="Der Oberthurgau im Überblick">
    <div className="rounded-lg bg-card p-3 shadow-md sm:p-5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <h2 className="min-w-0 text-lg font-semibold sm:text-xl">Das Wetterjahr im Oberthurgau</h2>
        {year !== null && <div role="group" aria-label="Jahr"><Stepper label={String(year)} canPrev={index > 0} canNext={index >= 0 && index < years.length - 1} onPrev={() => { const y = years[index - 1]; if (y) onYear(y); }} onNext={() => { const y = years[index + 1]; if (y) onYear(y); }} /></div>}
      </div>
      {region && <div className="mt-2" aria-live="polite" data-testid="climate-head">
        <div className="flex flex-wrap gap-2" aria-label="Jahresbilanz der Region">
          {([[region.temperature, region.tempDev === null ? '' : ` · ${signed(region.tempDev, 1)} °C`], [region.rain, region.rainRatio === null ? '' : ` · ${num(region.rainRatio * 100)} %`]] as const).map(([a, extra], i) =>
            <span key={i} className="rounded-full px-2.5 py-1 text-sm font-semibold" style={{ color: TONE[a.tone], background: `${TONE[a.tone]}20` }}>{a.label === NONE ? `${i === 0 ? 'Temperatur' : 'Niederschlag'}: ohne Einordnung` : a.label}{extra}</span>)}
        </div>
        <p className="mt-2 flex flex-wrap gap-1.5 text-xs">
          {data?.running && <span className="rounded-full bg-white/15 px-2 py-0.5 font-semibold">Bisheriger Jahresverlauf</span>}
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-muted-foreground">{num(stations.length)} {stations.length === 1 ? 'Station' : 'Stationen'} mit Messwerten</span>
          {data?.through && <span className="rounded-full bg-white/10 px-2 py-0.5 text-muted-foreground">bis und mit {dateCH(data.through)}</span>}
        </p>
      </div>}
    </div>

    {pending && !region ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">Das Wetterjahr wird geladen …</p>
      : failed || !region ? <div role="status" className="py-10 text-center text-sm text-muted-foreground">Die Messreihen sind momentan nicht erreichbar.<Button variant="ghost" className="ml-2" onClick={onRetry}>Erneut laden</Button></div>
      : stations.length === 0 ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">Für dieses Jahr liegen keine Tageswerte vor.</p>
      : <>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <MapTile icon={Thermometer} title="Temperatur" a={region.temperature} value={region.tempDev === null ? '–' : signed(region.tempDev, 1)} unit="°C" note={`${few(region.tempStations)} Zahlen: Abweichung je Station in °C.`} markers={marker(tempText, s => s.temperature)} selected={selected} onPick={onStation} />
        <MapTile icon={CloudRain} title="Niederschlag" a={region.rain} value={region.rainRatio === null ? '–' : num(region.rainRatio * 100)} unit="%" note={`${few(region.rainStations)} Zahlen: Anteil am Bezug je Station.`} markers={marker(rainText, s => s.rain)} selected={selected} onPick={onStation} />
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
      <p className="mt-2 px-1 text-[11px] text-muted-foreground">Vergleich mit {ref}. Die Flächenfarbe zeigt die mittlere Station (Median) der Region, keine flächendeckende Messung; ein Strich bedeutet zu wenige Messtage. Orange: warm · Blau: kalt · Türkis: nass · Gold: trocken · Grau: üblich oder ohne Einordnung.</p>
    </>}
  </section>;
}
