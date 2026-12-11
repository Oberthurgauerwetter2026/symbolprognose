import type { ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarRange, CloudRain, Info, MapPin, Snowflake, Sun, Thermometer, ThermometerSnowflake, ThermometerSun, Wind, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Stepper } from '@/components/stations/controls';
import { climateSummary, type ClimateExtreme, type ClimateReport, type ClimateValue } from '@/lib/climate-monitor';
import { climateAssessment, type ClimateTone } from '@/lib/climate-appearance';
import { ClimateRegion } from './climate-region';
import type { ClimateData } from '@/lib/climate-monitor.server';

// Farben für den nachtblauen Grund: Wärme orange/rot, Kälte eisblau/blau, Niederschlag türkis, Sonne gold, Wind neutral graugrün.
const C = { warm: '#ffa24d', hot: '#ff6f61', frost: '#a9dbff', ice: '#4f9dff', rain: '#38c6d9', gold: '#f6c343', wind: '#a9c7b8', plus: '#ff8a5c', minus: '#6fb8ff', norm: 'rgba(255,255,255,0.55)' };
const GRID = 'rgba(255,255,255,0.14)', TICK = { fill: 'rgba(255,255,255,0.82)', fontSize: 11 };
const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/** Schweizer Schreibweise der Vorlage: Dezimalkomma, Apostroph als Tausendertrennzeichen, echtes Minus. */
export function num(v: number, digits = 0): string {
  const fixed = Math.abs(v).toFixed(digits), [int = '0', frac] = fixed.split('.');
  return `${v < 0 && Number(fixed) !== 0 ? '−' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, '’')}${frac ? `,${frac}` : ''}`;
}
const signed = (v: number, digits = 0) => Number(Math.abs(v).toFixed(digits)) === 0 ? '±0' : `${v > 0 ? '+' : ''}${num(v, digits)}`;
const dateCH = (at: string) => at.length === 10 ? `${at.slice(8, 10)}.${at.slice(5, 7)}.${at.slice(0, 4)}`
  : new Intl.DateTimeFormat('de-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(at));
const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

function Definition({ label, children }: { label: string; children: ReactNode }) {
  return <Popover><PopoverTrigger asChild><Button variant="ghost" size="icon" className="-mr-1.5 -mt-1.5 size-8 shrink-0 text-muted-foreground" aria-label={`Definition: ${label}`}><Info className="size-4" /></Button></PopoverTrigger>
    <PopoverContent align="end" className="weather-detail w-64 border-border bg-card p-3 text-sm text-card-foreground"><p className="font-semibold">{label}</p><p className="mt-1 text-muted-foreground">{children}</p></PopoverContent></Popover>;
}

const TONE: Record<ClimateTone, string> = { warm: C.plus, cold: C.minus, wet: C.rain, dry: C.gold, neutral: '#aac1d5' };

/** Compact station-table row; all definitions and reference values stay available. */
function Metric({ label, value, compare, definition }: { label: string; value: string; compare?: ReactNode; definition: string }) {
  return <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 border-t border-white/10 py-1.5">
    <span className="min-w-0 text-sm">{label}</span><div className="text-right tabular-nums"><p className="text-base font-semibold leading-tight">{value}</p>{compare && <p className="text-[11px] text-muted-foreground">{compare}</p>}</div><Definition label={label}>{definition}</Definition>
  </div>;
}
const versus = (v: ClimateValue, digits = 0, unit = '') => v.norm === null ? null : <>Bezug {num(v.norm, digits)}{unit} · {signed(v.value - Number(v.norm.toFixed(digits)), digits)}</>;

function ClimateTile({ icon: Icon, title, label, color, value, unit, compare, children }: { icon: LucideIcon; title: string; label: string; color: string; value: string; unit: string; compare: ReactNode; children: ReactNode }) {
  return <section aria-label={title} className="min-w-0 rounded-lg bg-card p-3 shadow-md sm:p-4">
    <h3 className="flex items-center gap-2 text-base font-semibold"><Icon className="size-5" style={{ color }} aria-hidden />{title}</h3>
    <div className="mt-1 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-2">
      <div className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-3xl font-bold tabular-nums sm:text-4xl">{value}<span className="ml-1 text-sm font-normal text-muted-foreground">{unit}</span></p><div className="mt-1 text-xs tabular-nums" style={{ color }}>{compare}</div></div>
      <ClimateRegion color={color} />
    </div>
    <div className="mt-1">{children}</div>
  </section>;
}

function Extreme({ icon: Icon, color, label, value, when }: { icon: LucideIcon; color: string; label: string; value: string; when: string }) {
  return <li className="flex min-w-0 items-center gap-2 border-white/10 px-3 py-2 sm:border-l"><Icon className="size-4 shrink-0" style={{ color }} aria-hidden /><div className="min-w-0"><p className="text-[11px] text-muted-foreground">{label}</p><p className="text-base font-semibold leading-tight tabular-nums">{value}</p><p className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">{when}</p></div></li>;
}

type TipRow = { name: string; value: string; color?: string };
function Tip({ active, title, rows }: { active?: boolean | undefined; title: string; rows: TipRow[] }) {
  if (!active || !rows.length) return null;
  return <div className="rounded-lg border border-white/25 bg-card px-3 py-2 text-xs text-white shadow-lg"><p className="text-sm font-bold">{title}</p>{rows.map(r => <p key={r.name} className="flex items-center gap-1.5 tabular-nums">{r.color && <span aria-hidden className="size-2 rounded-sm" style={{ background: r.color }} />}{r.name}: {r.value}</p>)}</div>;
}
type TipState<T> = { active?: boolean; payload?: { payload?: T }[] };

function Chart({ title, note, legend, label, children }: { title: string; note?: string; legend?: { name: string; color: string; dashed?: boolean }[]; label: string; children: ReactNode }) {
  return <section aria-label={title} className="rounded-lg bg-card p-3 shadow-md sm:p-4">
    <h3 className="text-sm font-semibold">{title}</h3>{note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
    <div className="mt-3 h-52 sm:h-60" role="img" aria-label={label}>{children}</div>
    {legend && <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">{legend.map(l => <li key={l.name} className="flex items-center gap-1.5"><span aria-hidden className={l.dashed ? 'h-0 w-4 border-t-2 border-dashed' : 'size-2.5 rounded-sm'} style={l.dashed ? { borderColor: l.color } : { background: l.color }} />{l.name}</li>)}</ul>}
  </section>;
}

type MonthPoint = { m: string; name: string; dev: number | null; tavg: number | null; tavgNorm: number | null; rain: number | null; rainNorm: number | null; summerOnly: number; hot: number; frostOnly: number; ice: number };
function Charts({ r, refName: ref }: { r: ClimateReport; refName: string | null }) {
  const months: MonthPoint[] = MONTHS.map((m, i) => {
    const x = r.months.find(mm => mm.month === i);
    return { m, name: MONTH_NAMES[i] ?? m, dev: x && x.tavg !== null && x.tavgNorm !== null ? Math.round((x.tavg - x.tavgNorm) * 10) / 10 : null, tavg: x?.tavg ?? null, tavgNorm: x?.tavgNorm ?? null,
      rain: x?.rain ?? null, rainNorm: x?.rainNorm ?? null, summerOnly: x ? x.summer - x.hot : 0, hot: x?.hot ?? 0, frostOnly: x ? x.frost - x.ice : 0, ice: x?.ice ?? 0 };
  });
  const firsts = r.cumulative.filter((p, i, all) => p.day.slice(8) === '01' || (i === 0 && all.length < 32)).map(p => p.day);
  const axis = { tick: TICK, stroke: GRID, tickLine: false } as const;
  const cursor = { fill: 'rgba(255,255,255,0.08)' };
  const partial = r.running ? ' Der laufende Monat ist ein Zwischenstand.' : '';
  return <div className="mt-3 grid gap-3 lg:grid-cols-2">
    {ref && <Chart title="Temperatur: Abweichung pro Monat" note={`Monatsmittel gegenüber ${ref}.${partial}`} label="Balkendiagramm der monatlichen Temperaturabweichung" legend={[{ name: 'wärmer als der Bezug', color: C.plus }, { name: 'kühler als der Bezug', color: C.minus }]}>
      <ResponsiveContainer width="100%" height="100%"><BarChart data={months} margin={{ top: 8, right: 6, left: -14, bottom: 0 }}>
        <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="m" {...axis} interval={0} /><YAxis {...axis} width={48} tickFormatter={(v: number) => signed(v, 0)} />
        <Tooltip isAnimationActive={false} cursor={cursor} content={(s: TipState<MonthPoint>) => { const p = s.payload?.[0]?.payload; return <Tip active={s.active} title={`${p?.name ?? ''} ${r.year}`} rows={p && p.dev !== null && p.tavg !== null && p.tavgNorm !== null ? [{ name: 'Abweichung', value: `${signed(p.dev, 1)} °C` }, { name: 'Monatsmittel', value: `${num(p.tavg, 1)} °C` }, { name: 'Bezug', value: `${num(p.tavgNorm, 1)} °C` }] : []} />; }} />
        <ReferenceLine y={0} stroke="rgba(255,255,255,0.6)" />
        <Bar dataKey="dev" radius={[3, 3, 3, 3]} isAnimationActive={false}>{months.map(p => <Cell key={p.m} fill={(p.dev ?? 0) >= 0 ? C.plus : C.minus} />)}</Bar>
      </BarChart></ResponsiveContainer>
    </Chart>}
    <Chart title="Niederschlag pro Monat" note={ref ? `Monatssummen in mm, daneben ${ref}.${partial}` : 'Monatssummen in mm.'} label="Balkendiagramm der monatlichen Niederschlagssummen" legend={[{ name: `${r.year}`, color: C.rain }, ...(ref ? [{ name: 'Bezug', color: C.norm }] : [])]}>
      <ResponsiveContainer width="100%" height="100%"><BarChart data={months} margin={{ top: 8, right: 6, left: -14, bottom: 0 }} barGap={1}>
        <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="m" {...axis} interval={0} /><YAxis {...axis} width={48} />
        <Tooltip isAnimationActive={false} cursor={cursor} content={(s: TipState<MonthPoint>) => { const p = s.payload?.[0]?.payload; return <Tip active={s.active} title={`${p?.name ?? ''} ${r.year}`} rows={p && p.rain !== null ? [{ name: 'Gemessen', value: `${num(p.rain, 1)} mm`, color: C.rain }, ...(p.rainNorm !== null ? [{ name: 'Bezug', value: `${num(p.rainNorm, 1)} mm`, color: C.norm }] : [])] : []} />; }} />
        <Bar dataKey="rain" fill={C.rain} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        {ref && <Bar dataKey="rainNorm" fill={C.norm} radius={[3, 3, 0, 0]} isAnimationActive={false} />}
      </BarChart></ResponsiveContainer>
    </Chart>
    <Chart title="Kenntage pro Monat" note="Hitzetage sind Teil der Sommertage, Eistage Teil der Frosttage." label="Gestapeltes Balkendiagramm der Sommer-, Hitze-, Frost- und Eistage pro Monat" legend={[{ name: 'Sommertage 25 bis 29,9 °C', color: C.warm }, { name: 'Hitzetage ab 30 °C', color: C.hot }, { name: 'Frosttage', color: C.frost }, { name: 'Eistage', color: C.ice }]}>
      <ResponsiveContainer width="100%" height="100%"><BarChart data={months} margin={{ top: 8, right: 6, left: -14, bottom: 0 }}>
        <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="m" {...axis} interval={0} /><YAxis {...axis} width={48} allowDecimals={false} />
        <Tooltip isAnimationActive={false} cursor={cursor} content={(s: TipState<MonthPoint>) => { const p = s.payload?.[0]?.payload; return <Tip active={s.active} title={`${p?.name ?? ''} ${r.year}`} rows={p ? [{ name: 'Sommertage', value: num(p.summerOnly + p.hot), color: C.warm }, { name: 'davon Hitzetage', value: num(p.hot), color: C.hot }, { name: 'Frosttage', value: num(p.frostOnly + p.ice), color: C.frost }, { name: 'davon Eistage', value: num(p.ice), color: C.ice }] : []} />; }} />
        <Bar dataKey="summerOnly" stackId="k" fill={C.warm} isAnimationActive={false} /><Bar dataKey="hot" stackId="k" fill={C.hot} isAnimationActive={false} />
        <Bar dataKey="frostOnly" stackId="k" fill={C.frost} isAnimationActive={false} /><Bar dataKey="ice" stackId="k" fill={C.ice} isAnimationActive={false} />
      </BarChart></ResponsiveContainer>
    </Chart>
    <Chart title="Niederschlag im Jahresverlauf" note={ref ? `Aufsummiert seit 1. Januar, gestrichelt ${ref}.` : 'Aufsummiert seit 1. Januar.'} label="Liniendiagramm der aufsummierten Niederschlagsmenge" legend={[{ name: `${r.year}`, color: C.rain }, ...(ref ? [{ name: 'Bezug', color: '#ffffff', dashed: true }] : [])]}>
      <ResponsiveContainer width="100%" height="100%"><LineChart data={r.cumulative} margin={{ top: 8, right: 6, left: -14, bottom: 0 }}>
        <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="day" {...axis} ticks={firsts} interval={0} tickFormatter={(d: string) => MONTHS[Number(d.slice(5, 7)) - 1]?.slice(0, 1) ?? ''} /><YAxis {...axis} width={48} tickFormatter={(v: number) => num(v)} />
        <Tooltip isAnimationActive={false} content={(s: TipState<ClimateReport['cumulative'][number]>) => { const p = s.payload?.[0]?.payload; return <Tip active={s.active} title={p ? dateCH(p.day) : ''} rows={p ? [{ name: 'Gemessen', value: `${num(p.rain, 1)} mm`, color: C.rain }, ...(p.norm !== null ? [{ name: 'Bezug', value: `${num(p.norm, 1)} mm` }] : [])] : []} />; }} />
        {ref && <Line dataKey="norm" stroke="rgba(255,255,255,0.8)" strokeDasharray="5 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />}
        <Line dataKey="rain" stroke={C.rain} strokeWidth={2.5} dot={false} isAnimationActive={false} />
      </LineChart></ResponsiveContainer>
    </Chart>
  </div>;
}

/** Klimamonitor: das Wetterjahr einer Station auf einen Blick. */
export function ClimateMonitor({ data, stations, stationId, pending, failed, onStation, onYear, onRetry }: {
  data: ClimateData | undefined; stations: { id: string; name: string }[]; stationId: string; pending: boolean; failed: boolean;
  onStation: (id: string) => void; onYear: (year: number) => void; onRetry: () => void;
}) {
  const r = data?.report ?? null, norm = data?.norm ?? null, years = data?.years ?? [];
  const ref = norm ? `Güttingen ${norm.from}–${norm.to}` : null;
  const index = r ? years.indexOf(r.year) : -1;
  const summary = r ? climateSummary(r) : null;
  const t = r?.meanTemp ?? null, dev = t && t.norm !== null ? t.value - t.norm : null;
  const ex = r?.extremes;
  const assessment = r ? climateAssessment(r) : null;
  const rain = r?.rainSum ?? null;
  const rainPercent = rain && rain.norm !== null && rain.norm > 0 ? rain.value / rain.norm * 100 : null;
  const extreme = (e: ClimateExtreme | null | undefined, digits: number, unit: string) => e ? { value: `${num(e.value, digits)} ${unit}`, when: dateCH(e.at) } : null;
  const list: { icon: LucideIcon; color: string; label: string; e: { value: string; when: string } | null }[] = r && ex ? [
    { icon: ThermometerSun, color: C.hot, label: 'Höchste Temperatur', e: extreme(ex.tmax, 1, '°C') },
    { icon: ThermometerSnowflake, color: C.ice, label: 'Tiefste Temperatur', e: extreme(ex.tmin, 1, '°C') },
    { icon: Thermometer, color: C.warm, label: 'Wärmstes Tagesmittel', e: extreme(ex.warmest, 1, '°C') },
    { icon: Thermometer, color: C.frost, label: 'Kältestes Tagesmittel', e: extreme(ex.coldest, 1, '°C') },
    { icon: CloudRain, color: C.rain, label: 'Niederschlagsreichster Tag', e: extreme(ex.wettest, 1, 'mm') },
    { icon: Wind, color: C.wind, label: 'Stärkste Windböe', e: extreme(ex.gust, 0, 'km/h') },
    { icon: CalendarRange, color: C.gold, label: 'Längste Trockenperiode', e: r.drySpell ? { value: plural(r.drySpell.days, 'Tag', 'Tage'), when: r.drySpell.days === 1 ? dateCH(r.drySpell.from) : `${dateCH(r.drySpell.from)} – ${dateCH(r.drySpell.to)}` } : null },
  ] : [];
  const c = r?.counts;
  return <section aria-label="Klimamonitor">
    <div className="rounded-lg bg-card p-3 shadow-md sm:p-5">
      <h2 className="text-lg font-semibold sm:text-xl">Das Wetterjahr auf einen Blick</h2>
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <Select value={stationId} onValueChange={onStation}>
          <SelectTrigger aria-label="Wetterstation" className="h-11 min-w-0 bg-transparent text-base font-semibold sm:max-w-80"><MapPin className="size-4 shrink-0 text-accent" /><SelectValue placeholder="Station" /></SelectTrigger>
          <SelectContent className="weather-menu border-border">{stations.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
        </Select>
        {r && <div role="group" aria-label="Jahr"><Stepper label={String(r.year)} canPrev={index > 0} canNext={index >= 0 && index < years.length - 1} onPrev={() => { const y = years[index - 1]; if (y) onYear(y); }} onNext={() => { const y = years[index + 1]; if (y) onYear(y); }} /></div>}
      </div>
      {r && <div className="mt-3" aria-live="polite" data-testid="climate-head">
        <p className="flex flex-wrap gap-1.5 text-xs font-semibold">
          {r.running && <span className="rounded-full bg-white/15 px-2 py-0.5">Bisheriger Jahresverlauf</span>}
          {!r.complete && r.tempDays > 0 && <span className="rounded-full bg-white/15 px-2 py-0.5">Unvollständig: {num(r.tempDays)} von {num(r.expectedDays)} Tagen mit Werten</span>}
          {r.through && <span className="rounded-full bg-white/10 px-2 py-0.5 font-normal text-muted-foreground">Messwerte bis und mit {dateCH(r.through)}</span>}
        </p>
        {assessment && <div className="mt-3 flex flex-wrap gap-2" aria-label="Jahresbilanz">
          {[assessment.temperature, assessment.rain].map((a, i) => <span key={i} className="rounded-full px-2.5 py-1 text-sm font-semibold" style={{ color: TONE[a.tone], background: `${TONE[a.tone]}20` }}>{a.label}{i === 0 && dev !== null && a.label !== 'Ohne Einordnung' ? ` · ${signed(dev, 1)} °C` : i === 1 && rainPercent !== null && a.label !== 'Ohne Einordnung' ? ` · ${num(rainPercent)} %` : ''}</span>)}
        </div>}
        {summary && <p className="mt-2 text-sm text-muted-foreground">{summary}</p>}
      </div>}
    </div>

    {pending && !r ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">Das Wetterjahr wird geladen …</p>
      : failed || !r ? <div role="status" className="py-10 text-center text-sm text-muted-foreground">Die Messreihe ist momentan nicht erreichbar.<Button variant="ghost" className="ml-2" onClick={onRetry}>Erneut laden</Button></div>
      : r.tempDays === 0 && r.rainDays === 0 ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">Für dieses Jahr liegen an dieser Station keine Tageswerte vor.</p>
      : c && <>
      <section aria-label="Die Extreme des Jahres" className="mt-4"><h3 className="mb-2 px-1 text-sm font-semibold">Die Extreme des Jahres</h3>
        <ul className="grid grid-cols-2 gap-y-1 rounded-lg bg-card py-1 shadow-md sm:grid-cols-3 lg:grid-cols-4">{list.flatMap(item => item.e ? [<Extreme key={item.label} icon={item.icon} color={item.color} label={item.label} value={item.e.value} when={item.e.when} />] : [])}</ul>
      </section>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <ClimateTile icon={Thermometer} title="Temperatur" label={r.running ? 'Mitteltemperatur bisher' : 'Jahresmitteltemperatur'} color={TONE[assessment?.temperature.tone ?? 'neutral']} value={t ? num(t.value, 1) : '–'} unit="°C" compare={t?.norm != null && dev !== null ? <>{signed(dev, 1)} °C · Bezug {num(t.norm, 1)} °C</> : 'Kein Bezugswert'}>
          <Metric label="Sommertage" value={num(c.summer.value)} compare={versus(c.summer)} definition="Tage mit einer Höchsttemperatur ab 25 °C; Hitzetage sind darin enthalten." />
          <Metric label="Hitzetage" value={num(c.hot.value)} compare={versus(c.hot)} definition="Tage mit einer Höchsttemperatur ab 30 °C." />
          <Metric label="Sehr heisse Tage" value={num(c.veryHot.value)} compare={versus(c.veryHot)} definition="Tage mit einer Höchsttemperatur ab 35 °C." />
          <Metric label="Tropennächte" value={num(c.tropical.value)} compare={versus(c.tropical)} definition="Tage, an denen die Temperatur nie unter 20 °C fiel; aus dem Tiefstwert des Kalendertages abgeleitet." />
          <Metric label="Frosttage" value={num(c.frost.value)} compare={versus(c.frost)} definition="Tage mit einer Tiefsttemperatur unter 0 °C; Eistage sind darin enthalten." />
          <Metric label="Eistage" value={num(c.ice.value)} compare={versus(c.ice)} definition="Tage mit Dauerfrost: Die Höchsttemperatur blieb unter 0 °C." />
        </ClimateTile>
        <ClimateTile icon={CloudRain} title="Niederschlag" label={r.running ? 'Niederschlagssumme bisher' : 'Jahresniederschlag'} color={TONE[assessment?.rain.tone ?? 'neutral']} value={rain ? num(rain.value) : '–'} unit="mm" compare={rainPercent !== null && rain?.norm != null ? <>{num(rainPercent)} % des Bezugs · {num(rain.norm)} mm</> : 'Kein Bezugswert'}>
          <Metric label="Niederschlagstage" value={r.rainDays ? num(c.rainDay.value) : '–'} compare={r.rainDays ? versus(c.rainDay) : null} definition="Tage mit mindestens 1 mm Niederschlag." />
          <Metric label="Trockentage" value={r.rainDays ? num(c.dryDay.value) : '–'} compare={r.rainDays ? versus(c.dryDay) : null} definition="Tage mit weniger als 1 mm Niederschlag. Tage ohne Messwert zählen nicht." />
          <Metric label="Längste Trockenperiode" value={r.drySpell ? plural(r.drySpell.days, 'Tag', 'Tage') : '–'} definition="Längste Folge aufeinanderfolgender Tage mit weniger als 1 mm Niederschlag." />
          {ex?.wettest && <Metric label="Nassester Tag" value={`${num(ex.wettest.value, 1)} mm`} compare={dateCH(ex.wettest.at)} definition="Höchste gemessene Tagesniederschlagssumme." />}
          <p className="mt-2 text-[11px] text-muted-foreground">{num(r.rainDays)} Tage mit Niederschlagsmessung</p>
        </ClimateTile>
      </div>
      <p className="mt-2 px-1 text-[11px] text-muted-foreground">Die Regionsfarbe zeigt die Bilanz der gewählten Station gegenüber {ref ?? 'dem Bezug'}, keine flächendeckende Messung. Orange: warm · Blau: kalt · Türkis: nass · Gold: trocken · Grau: üblich oder ohne Einordnung.</p>
      {r.windDays > 0 && <section aria-label="Wind" className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg bg-card px-3 py-2.5 text-sm shadow-md">
        <h3 className="flex items-center gap-2 font-semibold"><Wind className="size-4" style={{ color: C.wind }} aria-hidden />Wind</h3>
        <p className="tabular-nums"><strong>{num(c.gust60.value)}</strong> Tage mit Böen ab 60 km/h</p><p className="tabular-nums"><strong>{num(c.gust75.value)}</strong> Sturmtage ab 75 km/h</p>
        <span className="text-xs text-muted-foreground">{num(r.windDays)} Messtage · ohne Bezugswert</span>
      </section>}

      <section aria-label="Jahresübersicht in Grafiken" className="mt-6"><h3 className="px-1 text-base font-semibold">Das Jahr in Grafiken</h3><Charts r={r} refName={ref} /></section>

      <p className="mt-4 px-1 text-xs text-muted-foreground">Messwerte: Station {data?.station?.name ?? ''}, abgeschlossene Kalendertage (Europe/Zurich); fehlende Tage werden nicht als null gezählt.{norm && <> Bezug: Mittel {norm.from}–{norm.to} der Station {norm.station}, berechnet aus den offiziellen Tageswerten ({norm.source}), jeweils nur für die Tage mit eigenem Messwert. Es ist nicht der homogenisierte Normwert der MeteoSchweiz und gilt für den Standort Güttingen.</>}</p>
    </>}
  </section>;
}
