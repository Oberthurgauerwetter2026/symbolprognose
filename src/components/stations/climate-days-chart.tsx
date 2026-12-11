import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Flame, Snowflake } from 'lucide-react';
import { CLIMATE_MAX_MISSING, climateBars, climateNorms, climateRank, type ClimateBar, type ClimateKey, type ClimateYear } from '@/lib/station-records';
import { Choice, Stepper } from './controls';

export type ClimateView = 'warm' | 'cold';
// Farben für den nachtblauen Grund: Sonnengold, Korallenrot und Purpur für Wärme, zwei Blautöne für Kälte.
const C = { warm: '#f6c343', hot: '#ff7d73', tropical: '#c9a2ff', frostOnly: '#9bd3ff', ice: '#4f9dff' };
const GRID = 'rgba(255,255,255,0.14)', TICK = { fill: 'rgba(255,255,255,0.82)', fontSize: 11 };
const NAMES: Record<ClimateKey, [string, string, string]> = {
  summer: ['Sommertag', 'Sommertage', 'Maximum ≥ 25 °C'], hot: ['Hitzetag', 'Hitzetage', 'Maximum ≥ 30 °C'], tropical: ['Tropennacht', 'Tropennächte', 'Minimum ≥ 20 °C'],
  frost: ['Frosttag', 'Frosttage', 'Minimum < 0 °C'], ice: ['Eistag', 'Eistage', 'Maximum < 0 °C'],
};
const TILE_COLOR: Record<ClimateKey, string> = { summer: C.warm, hot: C.hot, tropical: C.tropical, frost: C.frostOnly, ice: C.ice };
const VIEWS = {
  warm: { label: 'Wärme', icon: Flame, total: 'summer', lower: 'warm', upper: 'hot', lowerName: 'Sommertage 25 bis 29.9 °C', upperName: 'Hitzetage ab 30 °C' },
  cold: { label: 'Kälte', icon: Snowflake, total: 'frost', lower: 'frostOnly', upper: 'ice', lowerName: 'Frosttage mit Plusgraden am Tag', upperName: 'Eistage (Dauerfrost)' },
} as const;
const count = (n: number, key: ClimateKey) => `${n} ${NAMES[key][n === 1 ? 0 : 1]}`;
const round = (n: number) => Math.round(n);

function Tip({ active, payload, view }: { active?: boolean; payload?: { payload?: ClimateBar }[]; view: ClimateView }) {
  const b = payload?.[0]?.payload;
  if (!active || !b) return null;
  return <div className="rounded-lg border border-white/25 bg-card px-3 py-2 text-xs text-white shadow-lg">
    <p className="text-sm font-bold">{b.year}{b.running ? ' · laufend' : b.complete ? '' : ' · unvollständig'}</p>
    {view === 'warm' ? <><p className="tabular-nums">{count(b.summer, 'summer')}</p><p className="tabular-nums">davon {count(b.hot, 'hot')}</p><p className="tabular-nums">{count(b.tropical, 'tropical')}</p></>
      : <><p className="tabular-nums">{count(b.frost, 'frost')}</p><p className="tabular-nums">davon {count(b.ice, 'ice')}</p></>}
    <p className="mt-1 text-white/70">{b.days} Tage mit Werten</p>
  </div>;
}

/** Jahresvergleich der Kenntage einer Station: gestapelte Säulen, Mittel der vollständigen Jahre, gewähltes Jahr als Geschichte. */
export function ClimateDaysChart({ years, stations, region, stationId, view, year, today, onView, onYear, onStation }: {
  years: ClimateYear[]; stations: { id: string; name: string }[]; region: boolean; stationId: string; view: ClimateView; year: number | undefined; today: string;
  onView: (view: ClimateView) => void; onYear: (year: number) => void; onStation: (id: string) => void;
}) {
  const currentYear = Number(today.slice(0, 4));
  const bars = climateBars(years, stationId, currentYear), norms = climateNorms(bars);
  const v = VIEWS[view], total: ClimateKey = v.total;
  const selected = bars.find(b => b.year === year) ?? [...bars].reverse().find(b => b.complete) ?? bars.at(-1);
  if (!selected) return <p role="status" className="py-8 text-center text-sm text-muted-foreground">Für diese Station liegen keine Temperatur-Tageswerte vor.</p>;
  const index = bars.indexOf(selected), norm = norms[total], rank = climateRank(bars, total, selected.year);
  const name = (id: string) => stations.find(s => s.id === id)?.name ?? 'Station';
  const diff = selected.complete && norm.mean !== null ? selected[total] - round(norm.mean) : null;
  const since = bars.find(b => b.complete)?.year ?? '';
  const badge = !selected.complete ? null : rank === 1 ? `Höchster Wert seit ${since}` : norm.min && selected[total] === norm.min.value ? `Tiefster Wert seit ${since}` : rank !== null ? `Rang ${rank} von ${norm.years} Jahren` : null;
  const story = view === 'warm'
    ? `Davon ${count(selected.hot, 'hot')} mit 30 °C oder mehr${selected.tropical ? ` und ${count(selected.tropical, 'tropical')}` : ', keine Tropennacht'}.`
    : `Davon ${count(selected.ice, 'ice')} mit Dauerfrost – das Thermometer blieb den ganzen Tag unter null.`;
  const pick = (state: { activeLabel?: string | number } | null) => { const y = Number(state?.activeLabel); if (Number.isFinite(y) && y > 0) onYear(y); };
  const cells = (color: string, hatch: string) => bars.map(b => <Cell key={b.year} fill={b.complete ? color : `url(#${hatch})`} fillOpacity={b.year === selected.year ? 1 : 0.8} stroke={b.year === selected.year ? '#ffffff' : 'none'} strokeWidth={1.5} />);
  const tiles: ClimateKey[] = view === 'warm' ? ['summer', 'hot', 'tropical'] : ['frost', 'ice'];
  const peers = region ? years.filter(y => y.year === selected.year && y.days > 0).map(y => ({ ...y, complete: climateBars([y], y.stationId, currentYear)[0]?.complete ?? false })).sort((a, b) => b[total] - a[total]) : [];
  const peerMax = Math.max(1, ...peers.map(p => p[total]));
  const tropTop = Math.max(3, ...bars.map(b => b.tropical));
  const upperOf = (p: ClimateYear) => view === 'warm' ? p.hot : p.ice;

  return <section aria-label="Klimatische Kenntage" className="mt-6">
    <div className="rounded-md bg-card p-3 shadow-md sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Klimatische Kenntage</h2>
        <div role="group" aria-label="Kenntage" className="flex gap-1">{(Object.keys(VIEWS) as ClimateView[]).map(id => { const Icon = VIEWS[id].icon; return <Choice key={id} active={id === view} onClick={() => onView(id)}><Icon className="size-4" />{VIEWS[id].label}</Choice>; })}</div>
      </div>
      {region && <div role="group" aria-label="Station im Diagramm" className="mt-3 flex gap-1 overflow-x-auto pb-1">{stations.filter(s => years.some(y => y.stationId === s.id && y.days > 0)).map(s => <Choice key={s.id} active={s.id === stationId} onClick={() => onStation(s.id)}>{s.name}</Choice>)}</div>}

      <div className="mt-4 grid gap-x-6 gap-y-2 border-t border-border pt-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center" aria-live="polite" data-testid="climate-story">
        <p className="flex items-baseline gap-2"><span className="text-5xl font-bold tabular-nums leading-none sm:text-6xl" style={{ color: view === 'warm' ? C.warm : C.frostOnly }}>{selected[total]}</span><span className="text-sm font-semibold">{NAMES[total][selected[total] === 1 ? 0 : 1]}<span className="block text-xs font-normal text-muted-foreground">{selected.year} · {name(stationId)}</span></span></p>
        <div className="min-w-0 text-sm">
          <p className="flex flex-wrap gap-1.5">
            {badge && <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs font-semibold">{badge}</span>}
            {diff !== null && norm.mean !== null && <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs font-semibold tabular-nums">{diff === 0 ? 'Genau im Mittel' : `${diff > 0 ? '+' : '−'}${Math.abs(diff)} zum Mittel (${round(norm.mean)})`}</span>}
            {!selected.complete && <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs font-semibold">{selected.running ? 'Laufendes Jahr – Zwischenstand' : `Unvollständig: ${selected.days} Tage mit Werten`}</span>}
          </p>
          <p className="mt-1.5 text-muted-foreground">{story}</p>
        </div>
      </div>

      <div className="mt-3 h-56 sm:h-72" role="img" aria-label={`Säulendiagramm ${NAMES[total][1]} pro Jahr, ${name(stationId)}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={bars} margin={{ top: 14, right: 6, left: -18, bottom: 0 }} barCategoryGap="18%" onClick={pick} style={{ cursor: 'pointer' }}>
            <defs>{(['warm', 'hot', 'tropical', 'frostOnly', 'ice'] as const).map(key => <pattern key={key} id={`kt-${key}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill={C[key]} fillOpacity={0.28} /><rect width="2.5" height="6" fill={C[key]} /></pattern>)}</defs>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="year" tick={TICK} stroke={GRID} tickLine={false} interval="preserveStartEnd" minTickGap={2} />
            <YAxis tick={TICK} stroke={GRID} tickLine={false} width={52} allowDecimals={false} domain={[0, 'auto']} />
            <Tooltip isAnimationActive={false} cursor={{ fill: 'rgba(255,255,255,0.08)' }} content={<Tip view={view} />} />
            <Bar dataKey={v.lower} stackId="k" isAnimationActive={false}>{cells(C[v.lower], `kt-${v.lower}`)}</Bar>
            <Bar dataKey={v.upper} stackId="k" radius={[4, 4, 0, 0]} isAnimationActive={false}>{cells(C[v.upper], `kt-${v.upper}`)}</Bar>
            {norm.mean !== null && <ReferenceLine y={norm.mean} stroke="rgba(255,255,255,0.75)" strokeDasharray="5 4" label={{ value: `Mittel ${round(norm.mean)}`, position: 'insideTopRight', fill: '#ffffff', fontSize: 11 }} />}
          </BarChart>
        </ResponsiveContainer>
      </div>
      {view === 'warm' && <>
        <p className="mt-3 text-xs font-semibold" style={{ color: C.tropical }}>Tropennächte pro Jahr</p>
        <div className="h-24" role="img" aria-label={`Säulendiagramm Tropennächte pro Jahr, ${name(stationId)}`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={bars} margin={{ top: 4, right: 6, left: -18, bottom: 0 }} barCategoryGap="18%" onClick={pick} style={{ cursor: 'pointer' }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="year" hide />
              <YAxis tick={TICK} stroke={GRID} tickLine={false} width={52} allowDecimals={false} domain={[0, tropTop]} ticks={[0, tropTop]} />
              <Tooltip isAnimationActive={false} cursor={{ fill: 'rgba(255,255,255,0.08)' }} content={<Tip view={view} />} />
              <Bar dataKey="tropical" radius={[3, 3, 0, 0]} isAnimationActive={false}>{cells(C.tropical, 'kt-tropical')}</Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </>}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <li className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm" style={{ background: C[v.lower] }} />{v.lowerName}</li>
          <li className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm" style={{ background: C[v.upper] }} />{v.upperName}</li>
          <li className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm border border-white/60 bg-[repeating-linear-gradient(45deg,rgba(255,255,255,0.7)_0_2px,transparent_2px_5px)]" />unvollständig oder laufend</li>
        </ul>
        <Stepper label={String(selected.year)} canPrev={index > 0} canNext={index < bars.length - 1} onPrev={() => { const b = bars[index - 1]; if (b) onYear(b.year); }} onNext={() => { const b = bars[index + 1]; if (b) onYear(b.year); }} />
      </div>
    </div>

    <div className={`mt-3 grid gap-3 ${tiles.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>{tiles.map(key => {
      const n = norms[key], r = climateRank(bars, key, selected.year), record = selected.complete && r === 1 && selected[key] > 0;
      return <article key={key} className="min-w-0 rounded-md bg-card p-3 shadow-md">
        <h3 className="truncate text-xs text-muted-foreground sm:text-sm">{NAMES[key][1]}</h3>
        <p className="mt-1 text-2xl font-semibold tabular-nums sm:text-3xl" style={{ color: TILE_COLOR[key] }}>{selected[key]}</p>
        <p className="mt-1 text-xs text-muted-foreground">{NAMES[key][2]}</p>
        <p className="mt-2 min-h-8 text-xs">{record ? <span className="font-semibold">Rekordjahr</span> : n.max ? <>Rekord: {n.max.value} <span className="text-muted-foreground">({n.max.year})</span></> : '–'}{n.mean !== null && <span className="block text-muted-foreground">Mittel {n.mean.toFixed(1)}</span>}</p>
      </article>;
    })}</div>

    {peers.length > 1 && <div className="mt-3 rounded-md bg-card p-3 shadow-md sm:p-5">
      <h3 className="text-sm font-semibold">{NAMES[total][1]} {selected.year} im Stationsvergleich</h3>
      <ol className="mt-3 space-y-2">{peers.map(p => <li key={p.stationId} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_2.5rem] items-center gap-2 text-sm sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_2.5rem]">
        <span className={`truncate ${p.stationId === stationId ? 'font-semibold' : ''}`}>{name(p.stationId)}{!p.complete && <span className="text-muted-foreground"> *</span>}</span>
        <span className="flex h-3 overflow-hidden rounded-full bg-white/10" aria-hidden><span style={{ width: `${((p[total] - upperOf(p)) / peerMax) * 100}%`, background: C[v.lower] }} /><span style={{ width: `${(upperOf(p) / peerMax) * 100}%`, background: C[v.upper] }} /></span>
        <span className="text-right font-semibold tabular-nums">{p[total]}</span>
      </li>)}</ol>
      {peers.some(p => !p.complete) && <p className="mt-3 text-xs text-muted-foreground">* Unvollständiges oder laufendes Messjahr; die Zahl ist ein Mindestwert.</p>}
    </div>}
    <p className="mt-2 px-1 text-xs text-muted-foreground">Mittel und Rangfolge nur aus Jahren mit höchstens {CLIMATE_MAX_MISSING} fehlenden Tagen. Hitzetage sind in den Sommertagen enthalten, Eistage in den Frosttagen. Tropennächte aus dem Kalendertagsminimum.</p>
  </section>;
}
