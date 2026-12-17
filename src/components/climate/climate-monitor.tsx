import type { ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarRange, CloudRain, MapPin, Star, Thermometer, ThermometerSnowflake, ThermometerSun, type LucideIcon } from 'lucide-react';
import { WindsockIcon } from '@/components/warnings/hazard-icons';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { climateHighlights, countDeviation, countScale, type ClimateExtreme, type ClimateHighlight, type ClimateReport, type ClimateValue, type HighlightCount } from '@/lib/climate-monitor';
import { climateAssessment, type ClimateTone } from '@/lib/climate-appearance';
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
export const signed = (v: number, digits = 0) => Number(Math.abs(v).toFixed(digits)) === 0 ? '±0' : `${v > 0 ? '+' : ''}${num(v, digits)}`;
export const dateCH = (at: string) => at.length === 10 ? `${at.slice(8, 10)}.${at.slice(5, 7)}.${at.slice(0, 4)}`
  : new Intl.DateTimeFormat('de-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(at));
const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

export const TONE: Record<ClimateTone, string> = { warm: C.plus, cold: C.minus, wet: C.rain, dry: C.gold, neutral: '#aac1d5' };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Pegel des Jahres: Mitte = langjähriger Schnitt, der Zeiger zeigt, wie weit das Jahr davon abweicht. */
function Gauge({ icon: Icon, title, label, color, value, sub, share, gradient, ends, testId }: { icon: LucideIcon; title: string; label: string; color: string; value: string; sub: string; share: number | null; gradient: string; ends: [string, string]; testId: string }) {
  return <section aria-label={title} className="min-w-0" data-testid={testId}>
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
      <div className="min-w-0"><h3 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Icon className="size-4 shrink-0" style={{ color }} aria-hidden />{title}</h3><p className="mt-0.5 text-lg font-bold leading-tight sm:text-xl" style={{ color }}>{label}</p></div>
      <p className="text-3xl font-bold leading-none tabular-nums sm:text-4xl" style={{ color }}>{value}</p>
    </div>
    <div className="relative mt-3 h-3 rounded-full" style={{ background: gradient }} aria-hidden>
      <span className="absolute -inset-y-1 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-white" />
      {share !== null && <span className="absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-md" style={{ left: `${share * 100}%`, background: color }} />}
    </div>
    <div className="mt-1.5 grid grid-cols-3 text-[10px] text-muted-foreground" aria-hidden><span>{ends[0]}</span><span className="text-center">Schnitt</span><span className="text-right">{ends[1]}</span></div>
    <p className="mt-1 text-xs tabular-nums text-muted-foreground">{sub}</p>
  </section>;
}

/** Kenntag als Balken: farbig das Jahr, der weisse Strich der langjährige Schnitt; `max` ist die gemeinsame Skala der Gruppe. Die Definition öffnet ein Tipp auf den Namen. */
function DayBar({ label, v, color, definition, max, known = true }: { label: string; v: ClimateValue; color: string; definition: string; max: number; known?: boolean }) {
  const diff = known ? countDeviation(v) : null;
  return <div className="border-t border-white/10 py-2" data-testid="climate-daybar">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2">
      <Popover><PopoverTrigger asChild><button type="button" aria-label={`${label}: Definition`} className="min-w-0 truncate rounded-sm py-1 text-left text-sm underline decoration-white/35 decoration-dotted underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-white/70">{label}</button></PopoverTrigger>
        <PopoverContent align="start" className="weather-detail w-64 border-border bg-card p-3 text-sm text-card-foreground"><p className="font-semibold">{label}</p><p className="mt-1 text-muted-foreground">{definition}</p></PopoverContent></Popover>
      <p className="tabular-nums"><span className="text-lg font-bold leading-none" style={{ color }}>{known ? num(v.value) : '–'}</span>{known && v.norm !== null && <span className="ml-1.5 text-[11px] text-muted-foreground">Schnitt {num(v.norm)}</span>}</p>
    </div>
    <div className="relative mt-1 h-2.5 rounded-full bg-white/10" aria-hidden>
      {known && v.value > 0 && <span className="absolute inset-y-0 left-0 min-w-1 rounded-full" data-testid="climate-daybar-fill" style={{ width: `${v.value / max * 100}%`, background: color }} />}
      {known && v.norm !== null && <span className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-white" style={{ left: `${v.norm / max * 100}%` }} />}
    </div>
    {diff !== null && <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">{diff === 0 ? 'Wie üblich' : `${plural(Math.abs(diff), 'Tag', 'Tage')} ${diff > 0 ? 'mehr' : 'weniger'} als üblich`}</p>}
  </div>;
}

function BarTile({ icon: Icon, title, color, children }: { icon: LucideIcon; title: string; color: string; children: ReactNode }) {
  return <section aria-label={title} className="min-w-0 rounded-lg bg-card px-3 pt-3 pb-1 shadow-md sm:px-4 sm:pt-4">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1"><h3 className="flex items-center gap-2 text-base font-semibold"><Icon className="size-5" style={{ color }} aria-hidden />{title}</h3>
      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground" aria-hidden><span className="h-3 w-0.5 rounded-full bg-white" />langjähriger Schnitt</p></div>
    {children}
    <p className="border-t border-white/10 py-2 text-[11px] text-muted-foreground">Gemeinsame Skala: Die Balkenlängen sind untereinander vergleichbar.</p>
  </section>;
}

type IconType = LucideIcon | typeof WindsockIcon;
function Extreme({ icon: Icon, color, label, value, when }: { icon: IconType; color: string; label: string; value: string; when: string }) {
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
function Charts({ r, refName: ref, tempRef }: { r: ClimateReport; refName: string | null; tempRef: string | null }) {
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
    {ref && <Chart title="Temperatur: Abweichung pro Monat" note={`Monatsmittel gegenüber ${tempRef ?? ref}.${partial}`} label="Balkendiagramm der monatlichen Temperaturabweichung" legend={[{ name: 'wärmer als der langjährige Schnitt', color: C.plus }, { name: 'kühler als der langjährige Schnitt', color: C.minus }]}>
      <ResponsiveContainer width="100%" height="100%"><BarChart accessibilityLayer data={months} margin={{ top: 8, right: 6, left: -14, bottom: 0 }}>
        <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="m" {...axis} interval={0} /><YAxis {...axis} width={48} tickFormatter={(v: number) => signed(v, 0)} />
        <Tooltip isAnimationActive={false} cursor={cursor} content={(s: TipState<MonthPoint>) => { const p = s.payload?.[0]?.payload; return <Tip active={s.active} title={`${p?.name ?? ''} ${r.year}`} rows={p && p.dev !== null && p.tavg !== null && p.tavgNorm !== null ? [{ name: 'Abweichung', value: `${signed(p.dev, 1)} °C` }, { name: 'Monatsmittel', value: `${num(p.tavg, 1)} °C` }, { name: 'Langjähriger Schnitt', value: `${num(p.tavgNorm, 1)} °C` }] : []} />; }} />
        <ReferenceLine y={0} stroke="rgba(255,255,255,0.6)" />
        <Bar dataKey="dev" radius={[3, 3, 3, 3]} isAnimationActive={false}>{months.map(p => <Cell key={p.m} fill={(p.dev ?? 0) >= 0 ? C.plus : C.minus} />)}</Bar>
      </BarChart></ResponsiveContainer>
    </Chart>}
    <Chart title="Niederschlag pro Monat" note={ref ? `Monatssummen in mm, daneben ${ref}.${partial}` : 'Monatssummen in mm.'} label="Balkendiagramm der monatlichen Niederschlagssummen" legend={[{ name: `${r.year}`, color: C.rain }, ...(ref ? [{ name: 'Langjähriger Schnitt', color: C.norm }] : [])]}>
      <ResponsiveContainer width="100%" height="100%"><BarChart accessibilityLayer data={months} margin={{ top: 8, right: 6, left: -14, bottom: 0 }} barGap={1}>
        <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="m" {...axis} interval={0} /><YAxis {...axis} width={48} />
        <Tooltip isAnimationActive={false} cursor={cursor} content={(s: TipState<MonthPoint>) => { const p = s.payload?.[0]?.payload; return <Tip active={s.active} title={`${p?.name ?? ''} ${r.year}`} rows={p && p.rain !== null ? [{ name: 'Gemessen', value: `${num(p.rain, 1)} mm`, color: C.rain }, ...(p.rainNorm !== null ? [{ name: 'Langjähriger Schnitt', value: `${num(p.rainNorm, 1)} mm`, color: C.norm }] : [])] : []} />; }} />
        <Bar dataKey="rain" fill={C.rain} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        {ref && <Bar dataKey="rainNorm" fill={C.norm} radius={[3, 3, 0, 0]} isAnimationActive={false} />}
      </BarChart></ResponsiveContainer>
    </Chart>
    <Chart title="Kenntage pro Monat" note="Hitzetage sind Teil der Sommertage, Eistage Teil der Frosttage." label="Gestapeltes Balkendiagramm der Sommer-, Hitze-, Frost- und Eistage pro Monat" legend={[{ name: 'Sommertage 25 bis 29,9 °C', color: C.warm }, { name: 'Hitzetage ab 30 °C', color: C.hot }, { name: 'Frosttage', color: C.frost }, { name: 'Eistage', color: C.ice }]}>
      <ResponsiveContainer width="100%" height="100%"><BarChart accessibilityLayer data={months} margin={{ top: 8, right: 6, left: -14, bottom: 0 }}>
        <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="m" {...axis} interval={0} /><YAxis {...axis} width={48} allowDecimals={false} />
        <Tooltip isAnimationActive={false} cursor={cursor} content={(s: TipState<MonthPoint>) => { const p = s.payload?.[0]?.payload; return <Tip active={s.active} title={`${p?.name ?? ''} ${r.year}`} rows={p ? [{ name: 'Sommertage', value: num(p.summerOnly + p.hot), color: C.warm }, { name: 'davon Hitzetage', value: num(p.hot), color: C.hot }, { name: 'Frosttage', value: num(p.frostOnly + p.ice), color: C.frost }, { name: 'davon Eistage', value: num(p.ice), color: C.ice }] : []} />; }} />
        <Bar dataKey="summerOnly" stackId="k" fill={C.warm} isAnimationActive={false} /><Bar dataKey="hot" stackId="k" fill={C.hot} isAnimationActive={false} />
        <Bar dataKey="frostOnly" stackId="k" fill={C.frost} isAnimationActive={false} /><Bar dataKey="ice" stackId="k" fill={C.ice} isAnimationActive={false} />
      </BarChart></ResponsiveContainer>
    </Chart>
    <Chart title="Niederschlag im Jahresverlauf" note={ref ? `Aufsummiert seit 1. Januar, gestrichelt ${ref}.` : 'Aufsummiert seit 1. Januar.'} label="Liniendiagramm der aufsummierten Niederschlagsmenge" legend={[{ name: `${r.year}`, color: C.rain }, ...(ref ? [{ name: 'Langjähriger Schnitt', color: '#ffffff', dashed: true }] : [])]}>
      <ResponsiveContainer width="100%" height="100%"><LineChart accessibilityLayer data={r.cumulative} margin={{ top: 8, right: 6, left: -14, bottom: 0 }}>
        <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="day" {...axis} ticks={firsts} interval={0} tickFormatter={(d: string) => MONTHS[Number(d.slice(5, 7)) - 1]?.slice(0, 1) ?? ''} /><YAxis {...axis} width={48} tickFormatter={(v: number) => num(v)} />
        <Tooltip isAnimationActive={false} content={(s: TipState<ClimateReport['cumulative'][number]>) => { const p = s.payload?.[0]?.payload; return <Tip active={s.active} title={p ? dateCH(p.day) : ''} rows={p ? [{ name: 'Gemessen', value: `${num(p.rain, 1)} mm`, color: C.rain }, ...(p.norm !== null ? [{ name: 'Langjähriger Schnitt', value: `${num(p.norm, 1)} mm` }] : [])] : []} />; }} />
        {ref && <Line dataKey="norm" stroke="rgba(255,255,255,0.8)" strokeDasharray="5 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />}
        <Line dataKey="rain" stroke={C.rain} strokeWidth={2.5} dot={false} isAnimationActive={false} />
      </LineChart></ResponsiveContainer>
    </Chart>
  </div>;
}

const COUNT_NAMES: Record<HighlightCount, [string, string]> = { summer: ['Sommertag', 'Sommertage'], hot: ['Hitzetag', 'Hitzetage'], veryHot: ['sehr heisser Tag', 'sehr heisse Tage'], tropical: ['Tropennacht', 'Tropennächte'], frost: ['Frosttag', 'Frosttage'], ice: ['Eistag', 'Eistage'], rainDay: ['Niederschlagstag', 'Niederschlagstage'] };
const COUNT_COLORS: Record<HighlightCount, string> = { summer: C.warm, hot: C.hot, veryHot: '#ff4d6d', tropical: C.gold, frost: C.frost, ice: C.ice, rainDay: C.rain };
function highlightText(h: ClimateHighlight): { color: string; title: string; detail: string } {
  if (h.kind === 'count') return { color: COUNT_COLORS[h.key], title: plural(h.value, ...COUNT_NAMES[h.key]), detail: `${num(Math.abs(h.diff))} ${h.diff > 0 ? 'mehr' : 'weniger'} als im langjährigen Schnitt (${num(h.norm)})` };
  const month = MONTH_NAMES[h.month] ?? '';
  if (h.kind === 'monthTemp') return { color: h.diff > 0 ? C.plus : C.minus, title: `${month}: ${signed(h.diff, 1)} °C`, detail: `Monatsmittel ${num(h.value, 1)} °C statt ${num(h.norm, 1)} °C – grösste Abweichung nach ${h.diff > 0 ? 'oben' : 'unten'}` };
  return { color: h.ratio > 1 ? C.rain : C.gold, title: `${month}: ${num(h.ratio * 100)} % Niederschlag`, detail: `${num(h.value)} mm statt ${num(h.norm)} mm – ${h.ratio > 1 ? 'nassester' : 'trockenster'} Monat gegenüber dem Schnitt` };
}
/** Die auffälligsten Abweichungen des Jahres, automatisch aus den Messwerten; ein unauffälliges Jahr zeigt die Rubrik nicht. */
function Highlights({ r }: { r: ClimateReport }) {
  const items = climateHighlights(r);
  if (!items.length) return null;
  return <section aria-label="Highlights des Jahres" className="mt-3 rounded-lg bg-card px-3 pt-3 pb-1 shadow-md sm:px-4 sm:pt-4" data-testid="climate-highlights">
    <h3 className="flex items-center gap-2 text-base font-semibold"><Star className="size-5" style={{ color: C.gold }} aria-hidden />Highlights des Jahres</h3>
    <ul className="mt-2 grid gap-x-8 md:grid-cols-2">{items.map((h, i) => { const t = highlightText(h); return <li key={i} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 border-t border-white/10 py-2.5">
      <span aria-hidden className="mt-1 h-9 w-1 rounded-full" style={{ background: t.color }} />
      <div className="min-w-0"><p className="text-base font-semibold leading-tight tabular-nums">{t.title}</p><p className="mt-0.5 text-xs text-muted-foreground">{t.detail}</p></div>
    </li>; })}</ul>
  </section>;
}

/** Klimamonitor, Reiter «Stationen im Detail»: das Wetterjahr einer gewählten Station; Jahr und Stationsliste kommen aus der Regionsübersicht. */
export function ClimateMonitor({ data, stations, stationId, pending, failed, onStation, onRetry }: {
  data: ClimateData | undefined; stations: { id: string; name: string }[]; stationId: string | undefined; pending: boolean; failed: boolean;
  onStation: (id: string) => void; onRetry: () => void;
}) {
  const r = stationId ? data?.report ?? null : null, norm = data?.norm ?? null;
  const ref = !norm ? null : norm.localRain ? `der langjährige Schnitt des Standorts ${norm.from}–${norm.to}` : `Güttingen ${norm.from}–${norm.to}`;
  const t = r?.meanTemp ?? null, dev = t && t.norm !== null ? t.value - t.norm : null;
  const ex = r?.extremes;
  const assessment = r ? climateAssessment(r) : null;
  const rain = r?.rainSum ?? null;
  const rainPercent = rain && rain.norm !== null && rain.norm > 0 ? rain.value / rain.norm * 100 : null;
  const extreme = (e: ClimateExtreme | null | undefined, digits: number, unit: string) => e ? { value: `${num(e.value, digits)} ${unit}`, when: dateCH(e.at) } : null;
  const list: { icon: IconType; color: string; label: string; e: { value: string; when: string } | null }[] = r && ex ? [
    { icon: ThermometerSun, color: C.hot, label: 'Höchste Temperatur', e: extreme(ex.tmax, 1, '°C') },
    { icon: ThermometerSnowflake, color: C.ice, label: 'Tiefste Temperatur', e: extreme(ex.tmin, 1, '°C') },
    { icon: CloudRain, color: C.rain, label: 'Nassester Tag', e: extreme(ex.wettest, 1, 'mm') },
    { icon: WindsockIcon, color: C.wind, label: 'Stärkste Windböe', e: extreme(ex.gust, 0, 'km/h') },
    { icon: CalendarRange, color: C.gold, label: 'Längste Trockenperiode', e: r.drySpell ? { value: plural(r.drySpell.days, 'Tag', 'Tage'), when: r.drySpell.days === 1 ? dateCH(r.drySpell.from) : `${dateCH(r.drySpell.from)} – ${dateCH(r.drySpell.to)}` } : null },
  ] : [];
  const c = r?.counts;
  // Eine Skala je Gruppe: 5 Tropennächte dürfen nicht so lang wirken wie 97 Sommertage.
  const tempMax = c ? countScale([c.summer, c.hot, c.veryHot, c.tropical, c.frost, c.ice]) : 1, rainMax = c ? countScale([c.rainDay, c.dryDay]) : 1;
  return <section aria-label="Einzelne Station">
    <div className="rounded-lg bg-card p-3 shadow-md sm:p-5">
      <div>
        <Select value={stationId ?? ''} onValueChange={onStation}>
          <SelectTrigger aria-label="Wetterstation" className="h-11 min-w-0 bg-transparent text-base font-semibold sm:max-w-80"><MapPin className="size-4 shrink-0 text-accent" /><SelectValue placeholder="Station wählen" /></SelectTrigger>
          <SelectContent className="weather-menu border-border">{stations.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {r && <div className="mt-3" aria-live="polite" data-testid="climate-station-head">
        <p className="flex flex-wrap gap-1.5 text-xs font-semibold">
          {r.running && <span className="rounded-full bg-white/15 px-2 py-0.5">Bisheriger Jahresverlauf</span>}
          {!r.complete && r.tempDays > 0 && <span className="rounded-full bg-white/15 px-2 py-0.5">Unvollständig: {num(r.tempDays)} von {num(r.expectedDays)} Tagen mit Werten</span>}
          {r.through && <span className="rounded-full bg-white/10 px-2 py-0.5 font-normal text-muted-foreground">Messwerte bis und mit {dateCH(r.through)}</span>}
        </p>
        {assessment && (t || rain) && <div className="mt-4 grid gap-x-8 gap-y-5 md:grid-cols-2" aria-label="Jahresbilanz">
          <Gauge testId="climate-gauge-temp" icon={Thermometer} title={r.running ? 'Temperatur bisher' : 'Temperatur'} label={assessment.temperature.label} color={TONE[assessment.temperature.tone]}
            value={dev !== null ? `${signed(dev, 1)} °C` : t ? `${num(t.value, 1)} °C` : '–'} share={dev !== null ? clamp01((dev + 3) / 6) : null}
            sub={t ? `Mittel ${num(t.value, 1)} °C${t.norm !== null ? ` · Schnitt ${num(t.norm, 1)} °C` : ''}` : 'Keine Temperaturwerte'}
            gradient="linear-gradient(90deg, #4f9dff, #dfe9f2 50%, #ff6f61)" ends={['kühler', 'wärmer']} />
          <Gauge testId="climate-gauge-rain" icon={CloudRain} title={r.running ? 'Niederschlag bisher' : 'Niederschlag'} label={assessment.rain.label} color={TONE[assessment.rain.tone]}
            value={rainPercent !== null ? `${num(rainPercent)} %` : rain ? `${num(rain.value)} mm` : '–'} share={rainPercent !== null ? clamp01((rainPercent - 50) / 100) : null}
            sub={rain ? `${num(rain.value)} mm${rain.norm !== null ? ` · Schnitt ${num(rain.norm)} mm` : ''}` : 'Keine Niederschlagswerte'}
            gradient="linear-gradient(90deg, #c9973f, #e8eef2 50%, #38c6d9)" ends={['trockener', 'nasser']} />
        </div>}
      </div>}
    </div>

    {!stationId ? <p className="px-1 py-6 text-center text-sm text-muted-foreground">Wähle eine Station, um ihr Jahr mit Kenntagen, Extremen und Grafiken zu sehen.</p>
      : pending && !r ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">Das Wetterjahr wird geladen …</p>
      : failed || !r ? <div role="status" className="py-10 text-center text-sm text-muted-foreground">Die Messreihe ist momentan nicht erreichbar.<Button variant="ghost" className="ml-2" onClick={onRetry}>Erneut laden</Button></div>
      : r.tempDays === 0 && r.rainDays === 0 ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">Für dieses Jahr liegen an dieser Station keine Tageswerte vor.</p>
      : c && <>
      <Highlights r={r} />
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <BarTile icon={Thermometer} title="Warme und kalte Tage" color={TONE[assessment?.temperature.tone ?? 'neutral']}>
          <DayBar max={tempMax} label="Sommertage" v={c.summer} color={C.warm} definition="Tage mit einer Höchsttemperatur ab 25 °C; Hitzetage sind darin enthalten." />
          <DayBar max={tempMax} label="Hitzetage" v={c.hot} color={C.hot} definition="Tage mit einer Höchsttemperatur ab 30 °C." />
          <DayBar max={tempMax} label="Sehr heisse Tage" v={c.veryHot} color="#ff4d6d" definition="Tage mit einer Höchsttemperatur ab 35 °C." />
          <DayBar max={tempMax} label="Tropennächte" v={c.tropical} color={C.gold} definition="Tage, an denen die Temperatur nie unter 20 °C fiel; aus dem Tiefstwert des Kalendertages abgeleitet." />
          <DayBar max={tempMax} label="Frosttage" v={c.frost} color={C.frost} definition="Tage mit einer Tiefsttemperatur unter 0 °C; Eistage sind darin enthalten." />
          <DayBar max={tempMax} label="Eistage" v={c.ice} color={C.ice} definition="Tage mit Dauerfrost: Die Höchsttemperatur blieb unter 0 °C." />
        </BarTile>
        <BarTile icon={CloudRain} title="Nasse und trockene Tage" color={TONE[assessment?.rain.tone ?? 'neutral']}>
          <DayBar max={rainMax} label="Niederschlagstage" v={c.rainDay} known={r.rainDays > 0} color={C.rain} definition="Tage mit mindestens 1 mm Niederschlag." />
          <DayBar max={rainMax} label="Trockentage" v={c.dryDay} known={r.rainDays > 0} color={C.gold} definition="Tage mit weniger als 1 mm Niederschlag. Tage ohne Messwert zählen nicht." />
        </BarTile>
      </div>

      <section aria-label="Jahresübersicht in Grafiken" className="mt-5"><h3 className="px-1 text-base font-semibold">Das Jahr in Grafiken</h3><Charts r={r} refName={ref} tempRef={norm?.localTemp ? `dem langjährigen Schnitt des Standorts ${norm.from}–${norm.to}` : null} /></section>

      <section aria-label="Die Extreme des Jahres" className="mt-5"><h3 className="mb-2 px-1 text-base font-semibold">Die Extreme des Jahres</h3>
        <ul className="grid grid-cols-2 gap-y-1 rounded-lg bg-card py-1 shadow-md sm:grid-cols-3 lg:grid-cols-5">{list.flatMap(item => item.e ? [<Extreme key={item.label} icon={item.icon} color={item.color} label={item.label} value={item.e.value} when={item.e.when} />] : [])}</ul>
      </section>

      <p className="mt-4 px-1 text-xs text-muted-foreground">Messwerte: Station {data?.station?.name ?? ''}, abgeschlossene Kalendertage (Europe/Zurich); fehlende Tage werden nicht als null gezählt.{norm?.localTemp && <> Klimareferenz: MeteoSchweiz, Normperiode 1991–2020, standortbezogene interpolierte Temperaturwerte im 1-km-Raster. Der Tagesverlauf innerhalb eines Monats folgt der Messreihe Güttingen und ist auf die Monatsnorm des Standorts verschoben.</>}{norm?.localRain && <> Niederschlag: standortbezogene Monatswerte aus demselben Raster, innerhalb des Monats nach der Messreihe Güttingen verteilt.</>}{norm && <> Langjähriger Schnitt {norm.from}–{norm.to} für {norm.localRain ? 'die Kenntage' : 'Niederschlag und Kenntage'}: Station {norm.station}, berechnet aus den offiziellen Tageswerten ({norm.source}), jeweils nur für die Tage mit eigenem Messwert; nicht der homogenisierte Normwert der MeteoSchweiz.</>}</p>
    </>}
  </section>;
}
