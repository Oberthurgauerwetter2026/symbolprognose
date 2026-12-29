import { useState } from 'react';
import { CalendarRange, CloudRain, Thermometer } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { recentYearWindow, regionCoverageNote, showYearLabel, summarizeYearInSeries, yearLabelStride, yearPointSelectable, type ClimateYearPoint, type ClimateYearsData } from '@/lib/climate-years';
import { dateCH, num, signed } from './climate-monitor';
import { FIRST_REGIONAL_CLIMATE_YEAR } from '@/lib/climate-chronicle';

type Kind = 'temp' | 'rain';
const HATCH = 'repeating-linear-gradient(135deg, rgba(255,255,255,0.28) 0 3px, transparent 3px 6px)';

function YearChart({ points, selectedYear, kind, stride, onSelect }: {
  points: ClimateYearPoint[]; selectedYear: number | null; kind: Kind; stride: number; onSelect: (year: number) => void;
}) {
  const lastYear = points.at(-1)?.year ?? null;
  const value = (p: ClimateYearPoint) => kind === 'temp' ? p.tempDev : p.rainRatio === null ? null : (p.rainRatio - 1) * 100;
  const values = points.flatMap(p => { const v = value(p); return v !== null ? [Math.abs(v)] : []; });
  const max = Math.max(kind === 'temp' ? 2.5 : 40, ...values) * 1.1;
  const title = kind === 'temp' ? 'Temperaturabweichung' : 'Niederschlagsabweichung';
  const move = (fromIdx: number, direction: -1 | 1) => {
    for (let i = fromIdx + direction; i >= 0 && i < points.length; i += direction) {
      const target = points[i];
      if (!target || !yearPointSelectable(target)) continue;
      onSelect(target.year);
      document.getElementById(`climate-${kind}-year-${target.year}`)?.focus();
      return;
    }
  };
  const Icon = kind === 'temp' ? Thermometer : CloudRain;
  return <section aria-label={title} className="min-w-0 first:pb-6 last:pt-6 md:first:pb-0 md:first:pr-6 md:last:pt-0 md:last:pl-6">
    <div className="flex items-baseline justify-between gap-2 px-1">
      <h4 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-card-foreground"><Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />{title}</h4>
      <p className="text-xs text-muted-foreground">{kind === 'temp' ? '°C' : '%'}</p>
    </div>
    <div className="mt-3 overflow-x-auto [scrollbar-width:none]">
      <div className="grid gap-0.5 sm:gap-1" style={{ gridTemplateColumns: `repeat(${points.length}, minmax(${points.length > 20 ? '0' : '1.35rem'}, 1fr))` }} role="group" aria-label={`${title}: Jahr wählen`}>
        {points.map((p, idx) => {
          const v = value(p), selectable = yearPointSelectable(p), active = selectedYear === p.year;
          const reading = v === null ? 'keine Einordnung' : kind === 'temp' ? `${signed(v, 1)} °C gegenüber dem langjährigen Schnitt` : `${num(p.rainRatio! * 100)} % vom langjährigen Schnitt`;
          const height = v === null ? 0 : Math.max(3, Math.abs(v) / max * 100);
          const color = kind === 'temp' ? (v ?? 0) >= 0 ? '#ff8a5c' : '#6fb8ff' : (v ?? 0) >= 0 ? '#38c6d9' : '#f6c343';
          const barStyle = (pos: boolean) => ({
            height: `${height}%`,
            backgroundColor: color,
            ...(p.running ? { backgroundImage: HATCH, opacity: 0.82 } : {}),
            ...(pos ? {} : {}),
          });
          const barClass = (pos: boolean) => `w-2/3 max-w-5 ${pos ? 'rounded-t-sm' : 'rounded-b-sm'} ${p.running ? 'border border-dashed border-white/75' : ''} ${active ? 'ring-1 ring-white/85' : ''}`;
          const shortYear = `’${String(p.year).slice(-2)}${p.running ? '*' : ''}`;
          return <button key={p.year} id={`climate-${kind}-year-${p.year}`} type="button" disabled={!selectable} aria-pressed={active} aria-keyshortcuts="ArrowLeft ArrowRight"
            aria-label={`Jahr ${p.year}${p.running ? ' (laufender Zwischenstand)' : ''}: ${selectable ? reading : 'zu wenige Messwerte'}`}
            onClick={() => onSelect(p.year)} onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); move(idx, e.key === 'ArrowLeft' ? -1 : 1); } }}
            className="group grid h-40 min-w-0 grid-rows-[minmax(0,1fr)_minmax(0,1fr)_auto] rounded-sm px-0.5 outline-hidden transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-default disabled:opacity-35 aria-pressed:bg-white/10 sm:h-44">
            <span className="flex min-h-0 items-end justify-center border-b border-white/35 pb-px" aria-hidden>
              {v !== null && v > 0 && <span className={barClass(true)} style={barStyle(true)} />}
            </span>
            <span className="flex min-h-0 items-start justify-center pt-px" aria-hidden>
              {v !== null && v < 0 && <span className={barClass(false)} style={barStyle(false)} />}
            </span>
            <span className={`pt-3 pb-2 text-center text-[10px] leading-none tabular-nums sm:text-xs ${active ? 'font-bold text-card-foreground' : 'text-muted-foreground'}`}>{showYearLabel(p.year, stride, lastYear) ? shortYear : ''}</span>
          </button>;
        })}
      </div>
    </div>
  </section>;
}

/** Mehrjahresvergleich ab dem ersten verfügbaren Messjahr, für die Region oder eine Einzelstation. */
export function ClimateYearsComparison({ data, pending, selectedYear, onYear }: {
  data: ClimateYearsData | undefined; pending: boolean; selectedYear: number | null; onYear: (year: number) => void;
}) {
  const [scope, setScope] = useState<'region' | string>('region');
  const [span, setSpan] = useState<'all' | 'recent'>('recent');
  const [historicalSelection, setHistoricalSelection] = useState<{ year: number; mapYear: number | null } | null>(null);
  const comparisonYear = historicalSelection && historicalSelection.mapYear === selectedYear ? historicalSelection.year : selectedYear;
  const selectYear = (year: number) => {
    if (year < FIRST_REGIONAL_CLIMATE_YEAR) setHistoricalSelection({ year, mapYear: selectedYear });
    else { setHistoricalSelection(null); onYear(year); }
  };
  if (pending && !data) {
    return <section aria-label="Jahre im Vergleich" className="mt-6" data-testid="climate-years-comparison">
      <h2 className="flex items-center gap-2 px-1 text-xl font-semibold tracking-tight"><CalendarRange className="size-5 shrink-0 text-muted-foreground" aria-hidden />Jahre im Vergleich</h2>
      <p role="status" className="mt-4 rounded-lg bg-card px-4 py-8 text-center text-sm text-muted-foreground shadow-md">Der Mehrjahresvergleich wird geladen …</p>
    </section>;
  }
  if (!data || data.failed || data.region.length < 2) return null;

  const station = scope === 'region' ? undefined : data.stations.find(s => s.id === scope);
  const allPoints = station ? station.years : data.region;
  const longSeries = allPoints.length > 20;
  const points = recentYearWindow(allPoints, span);
  const stride = yearLabelStride(points.length);
  const scopeName = station ? station.name : 'Region';
  const firstYear = allPoints[0]?.year;
  // Die Einordnung gilt immer für die ganze Reihe, auch wenn nur die letzten Jahre sichtbar sind.
  const summary = comparisonYear !== null ? summarizeYearInSeries(allPoints, comparisonYear, scopeName) : null;
  const hasRunning = points.some(p => p.running);
  const coverage = station ? null : regionCoverageNote(data.region);

  return <section aria-label="Jahre im Vergleich" className="mt-6" data-testid="climate-years-comparison">
    <div className="flex flex-wrap items-end justify-between gap-3 px-1">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight"><CalendarRange className="size-5 shrink-0 text-muted-foreground" aria-hidden />Jahre im Vergleich{firstYear ? ` (ab ${firstYear})` : ''}</h2>
        <p className="mt-1 text-xs text-muted-foreground">Abweichung vom langjährigen Schnitt 1991–2020 · Jahr antippen{longSeries && span === 'recent' ? ` · letzte ${points.length} von ${allPoints.length} Jahren` : ''}</p>
      </div>
      <div className="flex items-center gap-2" role="group" aria-label="Vergleichsreihe wählen">
        <button type="button" aria-pressed={!station} onClick={() => setScope('region')}
          className={`h-9 rounded-md px-3 text-xs font-medium outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-white/70 ${!station ? 'bg-white/15 text-card-foreground ring-1 ring-white/40' : 'bg-card text-muted-foreground hover:bg-white/10'}`}>
          Region
        </button>
        {longSeries && <div className="flex items-center gap-1 rounded-md bg-card p-1" role="group" aria-label="Zeitraum des Jahresvergleichs wählen">
          {([['recent', '20 J.'], ['all', 'Alle']] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={span === value} onClick={() => setSpan(value)}
            className={`h-7 rounded px-2 text-xs font-medium outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-white/70 ${span === value ? 'bg-white/15 text-card-foreground ring-1 ring-white/40' : 'text-muted-foreground hover:bg-white/10'}`}>{label}</button>)}
        </div>}
        <Select value={station ? station.id : ''} onValueChange={v => { if (v) setScope(v); }}>
          <SelectTrigger aria-label="Einzelstation für den Jahresvergleich wählen" className={`h-9 w-44 border-white/15 text-xs ${station ? 'bg-white/15 text-card-foreground ring-1 ring-white/40' : 'bg-card text-muted-foreground'}`}>
            <SelectValue placeholder="Einzelstation …" />
          </SelectTrigger>
          <SelectContent className="weather-detail border-border bg-card text-card-foreground">
            {data.stations.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
    </div>

    <div className="mt-4 rounded-lg bg-card px-3 py-5 shadow-md sm:p-5">
      <div className="grid divide-y divide-white/15 md:grid-cols-2 md:divide-x md:divide-y-0">
        <YearChart points={points} selectedYear={comparisonYear} kind="temp" stride={stride} onSelect={selectYear} />
        <YearChart points={points} selectedYear={comparisonYear} kind="rain" stride={stride} onSelect={selectYear} />
      </div>

      {summary && (summary.tempLine || summary.rainLine) && <div className="mt-5 border-t border-white/10 pt-4" data-testid="climate-years-summary">
        <p className="text-xs font-medium text-muted-foreground">
          Einordnung {summary.year}{summary.running ? '*' : ''}{summary.running && summary.through ? ` (Zwischenstand bis ${dateCH(summary.through)})` : ''}
        </p>
        <ul className="mt-1.5 space-y-1 text-sm font-medium text-card-foreground">
          {summary.tempLine && <li>{summary.tempLine}</li>}
          {summary.rainLine && <li>{summary.rainLine}</li>}
        </ul>
      </div>}

      {(hasRunning || coverage || station) && <div className="mt-3 space-y-1 border-t border-white/10 pt-3 text-[11px] leading-relaxed text-muted-foreground">
        {station && <p>Jahre vor 2013 gelten nur für diese Einzelstation im Diagramm; die Regionskarten oben bleiben unverändert.</p>}
        {hasRunning && <p>* Laufendes Jahr gestrichelt dargestellt: Zwischenstand, nicht direkt mit abgeschlossenen Volljahren vergleichbar.</p>}
        {coverage && <p>{coverage}</p>}
      </div>}
    </div>
  </section>;
}