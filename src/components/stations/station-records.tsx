import { useQuery } from '@tanstack/react-query';
import { CloudRain, Gauge, Info, MapPin, Snowflake, Thermometer, Wind } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { SourceFooter } from '@/components/source-footer';
import { ClimateDaysChart, type ClimateView } from './climate-days-chart';
import { recordsQuery } from '@/lib/station-records-query';
import type { RecordMetric } from '@/lib/station-records';
import type { StationExtreme } from '@/lib/station-extremes';

const METRICS = [
  { key: 'max', label: 'Höchste Temperatur', unit: '°C', icon: Thermometer },
  { key: 'min', label: 'Tiefste Temperatur', unit: '°C', icon: Snowflake },
  { key: 'gust', label: 'Stärkste Windböe', unit: 'km/h', icon: Wind },
  { key: 'rain', label: 'Nassester Kalendertag', unit: 'mm', icon: CloudRain },
  { key: 'pressureMin', label: 'Tiefster Luftdruck', unit: 'hPa', icon: Gauge },
  { key: 'pressureMax', label: 'Höchster Luftdruck', unit: 'hPa', icon: Gauge },
] satisfies { key: RecordMetric; label: string; unit: string; icon: typeof Thermometer }[];
const date = (at: string) => new Intl.DateTimeFormat('de-CH', { timeZone: 'Europe/Zurich', day: 'numeric', month: 'numeric', year: 'numeric', ...(at.length > 10 ? { hour: '2-digit', minute: '2-digit' } as const : {}) }).format(new Date(at.length === 10 ? `${at}T12:00:00Z` : at));

export function StationRecords({ stations, stationId, onChange, view, year, chartStationId, today, onView, onYear, onChartStation }: { stations: StationExtreme[]; stationId: string | undefined; onChange: (id: string) => void; view: ClimateView; year: number | undefined; chartStationId: string | undefined; today: string; onView: (view: ClimateView) => void; onYear: (year: number) => void; onChartStation: (id: string) => void }) {
  const query = useQuery(recordsQuery(stationId));
  const data = query.data;
  // Ganze Region: das Diagramm zeigt eine Station (ohne Wahl die mit der längsten Reihe), nie ein Gemisch.
  const longest = [...new Set((data?.years ?? []).map(y => y.stationId))].map(id => ({ id, n: (data?.years ?? []).filter(y => y.stationId === id && y.days > 0).length })).sort((a, b) => b.n - a.n)[0]?.id;
  const chartStation = stationId ?? ((data?.years ?? []).some(y => y.stationId === chartStationId) ? chartStationId : undefined) ?? longest ?? '';
  const name = (id: string) => stations.find(s => s.id === id)?.name ?? 'Station';
  const note = query.isPending ? 'Rekorde werden geladen …' : query.isError || data?.failed ? 'Die Messreihe ist momentan nicht erreichbar.' : !data?.from ? 'Für diese Auswahl liegen keine Messwerte vor.' : '';
  return <section aria-label="Rekorde & Extreme">
    <div className="flex items-center gap-2">
      <Select value={stationId ?? 'region'} onValueChange={onChange}>
        <SelectTrigger aria-label="Station für Rekorde" className="h-11 min-w-0 flex-1 bg-card text-base font-semibold sm:max-w-96"><MapPin className="size-4 shrink-0 text-accent" /><SelectValue placeholder="Ganze Region Oberthurgau" /></SelectTrigger>
        <SelectContent className="weather-menu border-border"><SelectItem value="region">Ganze Region Oberthurgau</SelectItem>{stations.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
      </Select>
      <Dialog><DialogTrigger asChild><Button variant="ghost" size="icon" aria-label="Information zu Rekorden" title="Information zu Rekorden" className="shrink-0"><Info className="size-5" /></Button></DialogTrigger>
        <DialogContent className="weather-detail max-h-[80svh] overflow-y-auto"><DialogHeader><DialogTitle>Rekorde & Kenntage</DialogTitle><DialogDescription>Aus den verfügbaren Messreihen der regionalen Wetterstationen.</DialogDescription></DialogHeader>
          <div className="space-y-3 text-sm">
            <p>Temperatur, Böen und Tagesregen stammen aus abgeschlossenen Zürcher Kalendertagen. Der Luftdruck zeigt einzelne Messwerte, keine Tagesmittel. Manuelle Regenkorrekturen der Redaktion sind berücksichtigt.</p>
            <p>Messbeginn und Datenlücken unterscheiden sich je Station. Die Kenntage zählen nur Tage mit vorhandenem Temperaturminimum und -maximum; fehlende Tage werden nicht als null gezählt. Die Jahreswerte bleiben je Station getrennt.</p>
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2"><dt>Sommertage</dt><dd>Maximum ≥ 25 °C</dd><dt>Hitzetage</dt><dd>Maximum ≥ 30 °C</dd><dt>Frosttage</dt><dd>Minimum &lt; 0 °C</dd><dt>Eistage</dt><dd>Maximum &lt; 0 °C</dd><dt>Tropennächte*</dt><dd>Minimum ≥ 20 °C</dd></dl>
            <p className="text-xs text-muted-foreground">*Abgeleitet aus dem Kalendertagsminimum, nicht aus einer getrennten nächtlichen Messperiode. Laufende Jahre sind unvollständig.</p>
          </div>
        </DialogContent>
      </Dialog>
    </div>
    <div className="flex flex-wrap items-baseline justify-between gap-1 px-1 py-3"><h2 className="text-sm font-semibold">Rekorde & Extreme</h2>{data?.from && data.to && <p className="text-xs text-muted-foreground">{date(data.from)} – {date(data.to)}</p>}</div>
    {note ? <div role="status" className="py-8 text-center text-sm text-muted-foreground">{note}{(query.isError || data?.failed) && <Button variant="ghost" className="ml-2" onClick={() => { void query.refetch(); }}>Erneut laden</Button>}</div> : <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">{METRICS.map(m => {
        const record = data?.records[m.key];
        return <article key={m.key} className="min-w-0 rounded-md bg-card p-3 shadow-md sm:p-4">
          <div className="flex min-h-10 items-start gap-2 text-xs text-muted-foreground sm:text-sm"><m.icon className="size-4 shrink-0 text-accent" /><h3>{m.label}</h3></div>
          <p className="mt-2 text-2xl font-semibold tabular-nums sm:text-3xl">{record ? record.value.toFixed(1) : '–'} <span className="text-xs font-normal text-muted-foreground sm:text-sm">{m.unit}</span></p>
          <p className="mt-3 break-words text-xs font-medium sm:text-sm">{record ? name(record.stationId) : 'Keine Messung'}</p>
          <p className="mt-1 min-h-8 text-xs text-muted-foreground">{record ? date(record.at) : '–'}</p>
        </article>;
      })}</div>
      <ClimateDaysChart years={data?.years ?? []} stations={stations} region={!stationId} stationId={chartStation} view={view} year={year} today={today} onView={onView} onYear={onYear} onStation={onChartStation} />
      <details className="mt-3 rounded-md bg-card p-3 shadow-md"><summary className="cursor-pointer text-sm font-semibold">Alle Jahreswerte als Tabelle</summary>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Jahresübersicht der Kenntage">
        <table className="w-full min-w-[42rem] text-sm tabular-nums"><thead><tr className="border-b border-border text-xs text-muted-foreground">{['Jahr / Station', 'Tage mit Werten', 'Sommer', 'Hitze', 'Frost', 'Eis', 'Tropennächte*'].map((h, i) => <th key={h} scope="col" className={`px-3 py-3 font-medium ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
          <tbody>{data?.years.map(y => <tr key={`${y.stationId}/${y.year}`} className="border-b border-border/60"><th scope="row" className="px-3 py-3 text-left font-medium">{y.year}<span className="mt-1 block text-xs font-normal text-muted-foreground">{name(y.stationId)}</span></th>{[y.days, y.summer, y.hot, y.frost, y.ice, y.tropical].map((n, i) => <td key={i} className="px-3 py-3 text-right">{y.days ? n : '–'}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <p className="mt-2 px-1 text-xs text-muted-foreground">*Kalendertagsminimum ≥ 20 °C · Nur vorhandene Messwerte, laufendes Jahr unvollständig.</p>
      </details>
    </>}
    <SourceFooter data="eigene Stationen, MeteoSchweiz" className="mt-4" />
  </section>;
}
