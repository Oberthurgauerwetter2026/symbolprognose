import { ProbeLayer } from './atmosphere-probe';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AIR_PRESSURES, atPressure, cloudThickness, dewpoint, okta, thetaE, thetaW, type AirHour, type AirLevel } from '@/lib/atmosphere';
import { airProfile, dryAdiabat, heightAtPressure, moistAdiabat, pressureAtHeight, windVector, type Parcel, type Wind } from '@/lib/convection';
import { FieldImage, HUM_TONE, IsoLines, TEMP_TONE, THETA_TONE, WIND_TONE, hatchTone } from './atmosphere-iso';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

const W = 960, H = 370, L = 65, R = 35, T = 25, B = 40, TOP = 200, SPAN = Math.log(1000 / TOP);
const y = (p: number) => H - B - Math.log(1000 / p) / SPAN * (H - T - B);
const ticks = [1000, 925, 850, 700, 600, 500, 400, 300, 200];
export const airTime = (n: number) => new Intl.DateTimeFormat('de-CH', { timeZone: 'Europe/Zurich', weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(n);
export type SectionMode = 'temp' | 'wind' | 'moist' | 'theta';
const DRY_HATCH = hatchTone(2);

/** True inside an overview tile: charts fit their tile, use larger thinned labels and keep the zoom buttons out of the way. */
export const ChartPlain = createContext(false);
/** Wheel/pinch zoom and drag for every chart; a tile shows only a reset button once zoomed, the opened chart the full buttons. */
export function Zoom({ children }: { children: ReactNode }) {
  const plain = useContext(ChartPlain), [zoomed, setZoomed] = useState(false);
  return <TransformWrapper minScale={1} maxScale={8} wheel={{ step: 0.002 }} doubleClick={{ disabled: true }} panning={{ velocityDisabled: true }} onTransform={(_, state) => setZoomed(state.scale > 1.01)}>
    {({ zoomIn, zoomOut, resetTransform }) => <div className="relative flex h-full flex-col" data-zoomed={zoomed ? '' : undefined}>
      {plain ? (zoomed ? <Button size="icon" variant="secondary" className="absolute right-1 top-1 z-10 size-7" aria-label="Ansicht zurücksetzen" onClick={() => resetTransform()}><RotateCcw className="size-4" /></Button> : null) : <div className="mb-1 flex shrink-0 justify-end gap-1">
        <Button size="sm" variant="outline" aria-label="Diagramm vergrössern" onClick={() => zoomIn()}>+</Button>
        <Button size="sm" variant="outline" aria-label="Diagramm verkleinern" onClick={() => zoomOut()}>−</Button>
        <Button size="sm" variant="ghost" onClick={() => resetTransform()}>Ansicht zurücksetzen</Button>
      </div>}
      {/* one finger still scrolls the page until the chart is zoomed in */}
      <div className="min-h-0 flex-1"><TransformComponent wrapperStyle={{ width: '100%', height: '100%', touchAction: zoomed ? 'none' : 'pan-y' }} contentStyle={{ width: '100%', height: '100%' }}>{children}</TransformComponent></div>
    </div>}
  </TransformWrapper>;
}
const PLAIN_TICKS = [1000, 850, 700, 500, 300, 200];
function Grid({ py = y, right = W - R, plain = false }: { py?: (p: number) => number; right?: number; plain?: boolean }) {
  return <>
    {(plain ? PLAIN_TICKS : ticks).map(p => <g key={p}><line x1={L} x2={right} y1={py(p)} y2={py(p)} stroke="currentColor" opacity="0.15" /><text x={L - 10} y={py(p) + 4} textAnchor="end" fill="currentColor" fontSize={plain ? 20 : 12}>{p}</text></g>)}
    {plain ? null : <text x="10" y="15" fill="currentColor" fontSize="12">hPa</text>}
  </>;
}
export function Barb({ level, x, py = y, halo = false }: { level: AirLevel; x: number; py?: (p: number) => number; halo?: boolean }) {
  if (level.ws === null || level.wd === null) return null;
  const knots = level.ws / 1.852, n = Math.round(knots / 5), flags = Math.floor(n / 10), full = Math.floor((n % 10) / 2), half = n % 2;
  return <g transform={`translate(${x},${py(level.p)}) rotate(${level.wd})`} stroke="currentColor" fill="currentColor" strokeWidth="1.4">
    <title>{`${Math.round(level.p)} hPa: ${Math.round(level.ws)} km/h aus ${Math.round(level.wd)}°`}</title>
    {halo ? <g stroke="#0f172a" fill="none" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" opacity="0.6">{n === 0 ? <circle r="3" /> : <><line y2="-23" />{Array.from({ length: flags }, (_, i) => <path key={`f${i}`} d={`M0 ${-23 + i * 6} l9 4 l-9 2 Z`} />)}{Array.from({ length: full }, (_, i) => <line key={`b${i}`} y1={-23 + flags * 6 + i * 4} x2="9" y2={-19 + flags * 6 + i * 4} />)}{half ? <line y1={-23 + flags * 6 + full * 4} x2="5" y2={-21 + flags * 6 + full * 4} /> : null}</>}</g> : null}
    {n === 0 ? <circle r="3" fill="none" /> : <>
      <line y2="-23" />
      {Array.from({ length: flags }, (_, i) => <path key={`f${i}`} d={`M0 ${-23 + i * 6} l9 4 l-9 2 Z`} />)}
      {Array.from({ length: full }, (_, i) => <line key={`b${i}`} y1={-23 + flags * 6 + i * 4} x2="9" y2={-19 + flags * 6 + i * 4} />)}
      {half ? <line y1={-23 + flags * 6 + full * 4} x2="5" y2={-21 + flags * 6 + full * 4} /> : null}
    </>}
  </g>;
}

const SECTION = {
  temp: { label: 'Zeit-Höhen-Schnitt der Temperatur für die nächsten 48 Stunden', barbs: [950, 900, 850, 800, 700, 600, 500, 400, 300], every: 3 },
  wind: { label: 'Zeit-Höhen-Schnitt des Windes für die nächsten 48 Stunden', barbs: [925, 850, 700, 600, 500, 400, 300], every: 3 },
  moist: { label: 'Zeit-Höhen-Schnitt von Feuchte und Bewölkung für die nächsten 48 Stunden', barbs: [], every: 6 },
  theta: { label: 'Zeit-Höhen-Schnitt der pseudopotentiellen Temperatur für die nächsten 48 Stunden', barbs: [925, 850, 700, 500, 300], every: 3 },
} as const;

/** Cloud storeys as ICON defines them: low below 800 hPa, middle 800–400 hPa, high above 400 hPa. */
export const DECKS = [
  { key: 'high', label: 'Hohe Wolken', short: 'hoch', range: 'über etwa 7 km', from: 400, to: TOP },
  { key: 'mid', label: 'Mittelhohe Wolken', short: 'mittel', range: 'etwa 2 bis 7 km', from: 800, to: 400 },
  { key: 'low', label: 'Tiefe Wolken', short: 'tief', range: 'Boden bis etwa 2 km', from: 1000, to: 800 },
] as const;
const DECK = 24;
const CLOUD_P = AIR_PRESSURES.filter(p => p >= TOP);
const deckOf = (p: number) => p > 800 ? 'low' : p >= 400 ? 'mid' : 'high';
const CLOUD_TONE = { low: ['#e8edf3', '#8fa0b5', 1], mid: ['#f4f7fa', '#b4c0d0', 0.97], high: ['#ffffff', '#dbe4ee', 0.86] } as const;
type Pt = [number, number];
/** Rounded outline through the midpoints of neighbouring points: it never overshoots a value. */
const round = (pts: Pt[], start: 'M' | 'L') => {
  const n = (v: number) => v.toFixed(1), first = pts[0]!, end = pts.at(-1)!;
  let d = `${start}${n(first[0])},${n(first[1])}`;
  for (let i = 1; i < pts.length - 1; i++) { const a = pts[i]!, b = pts[i + 1]!; d += ` Q${n(a[0])},${n(a[1])} ${n((a[0] + b[0]) / 2)},${n((a[1] + b[1]) / 2)}`; }
  return `${d} L${n(end[0])},${n(end[1])}`;
};
/** One closed cloud body per pressure level and spell of cover: thickness follows the cover, full cover reaches the neighbouring levels. */
function cloudBodies(hours: AirHour[], x: (time: number) => number, y: (p: number) => number) {
  return CLOUD_P.flatMap((p, k) => {
    const yc = y(p), lower = CLOUD_P[k - 1], upper = CLOUD_P[k + 1], deck = deckOf(p);
    const down = lower ? (y(Math.sqrt(p * lower)) - yc) * 1.06 : 2, up = upper ? (yc - y(Math.sqrt(p * upper))) * 1.06 : 6;
    const f = hours.map(h => cloudThickness(h.levels.find(l => l.p === p)?.cc ?? null)), out: ReactNode[] = [];
    for (let i = 0, s = -1; i <= f.length; i++) {
      if (i < f.length && f[i]! > 0) { if (s < 0) s = i; continue; }
      if (s < 0) continue;
      const e = i - 1, ids = Array.from({ length: e - s + 1 }, (_, j) => s + j), at = (j: number) => x(hours[j]!.time);
      const lead: Pt[] = s > 0 ? [[at(s - 1), yc]] : [], tail: Pt[] = e < f.length - 1 ? [[at(e + 1), yc]] : [];
      const top: Pt[] = [...lead, ...ids.map((j): Pt => [at(j), yc - up * f[j]!]), ...tail];
      const bottom: Pt[] = [...tail, ...[...ids].reverse().map((j): Pt => [at(j), yc + down * f[j]!]), ...lead];
      out.push(<path key={`${p}-${s}`} data-cloud-level={p} d={`${round(top, 'M')} ${round(bottom, 'L')} Z`} fill={`url(#air-cloud-${deck})`} opacity={CLOUD_TONE[deck][2]} stroke="#0f172a" strokeOpacity="0.7" strokeWidth="0.9" strokeLinejoin="round" />);
      s = -1;
    }
    return out;
  });
}

export function TimeHeight({ hours, index, onPick, mode = 'temp' }: { hours: AirHour[]; index: number; onPick: (n: number) => void; mode?: SectionMode }) {
  const first = hours[0]!.time, last = hours.at(-1)!.time, span = Math.max(1, last - first), x = (time: number) => L + (time - first) / span * (W - L - R);
  const left = (i: number) => i === 0 ? L : (x(hours[i - 1]!.time) + x(hours[i]!.time)) / 2, right = (i: number) => i === hours.length - 1 ? W - R : (x(hours[i + 1]!.time) + x(hours[i]!.time)) / 2;
  const plain = useContext(ChartPlain), cfg = SECTION[mode], decks = mode === 'moist' ? DECKS.length * DECK + 12 : 0, strip = mode === 'moist' ? decks + 34 : 0;
  // The drawing height follows the tile, so the section fills it instead of keeping one fixed shape.
  const [box, ratio] = useRatio((H + strip) / W), HH = fitHeight(W * ratio - strip, 230, 2048), rain = HH + decks + 28;
  const py = (p: number) => HH - B - Math.log(1000 / p) / SPAN * (HH - T - B);
  // Everything that does not depend on the selected hour is drawn once, so playback only moves the cursor.
  const still = useMemo(() => {
    const rows = 80, edges = Array.from({ length: rows + 1 }, (_, j) => 1000 * Math.exp(-j / rows * SPAN));
    const field = (pick: (a: NonNullable<ReturnType<typeof atPressure>>) => number | null) => ({ xs: hours.map(h => x(h.time)), ys: edges.map(py), grid: hours.map(h => edges.map(p => { const a = atPressure(h.levels, p); return a ? pick(a) : null; })) });
    const temps = field(a => a.t), size = plain ? 17 : 12, scale = plain ? 0.65 : 1.5, warm = mode === 'temp' || mode === 'theta';
    // Hatched where the spread is below 2 K; Theta-ps (θe) as its own field in °C.
    const spread = mode === 'temp' ? field(a => { const td = dewpoint(a.t, a.rh); return td === null ? null : a.t - td; }) : null;
    const theta = mode === 'theta' ? field(a => { const v = thetaE(a.t, a.rh, a.p); return v === null ? null : v - 273.15; }) : null;
    // Wind and humidity are banded bitmaps whose steps lie exactly on the labelled contour lines.
    const winds = mode === 'wind' ? field(a => a.ws) : null, damp = mode === 'moist' ? field(a => a.rh) : null;
    const shade = spread ? <><FieldImage {...temps} tone={TEMP_TONE} scale={scale} /><FieldImage {...spread} tone={DRY_HATCH} scale={scale} /></> : theta ? <FieldImage {...theta} tone={THETA_TONE} scale={scale} /> : winds ? <FieldImage {...winds} tone={WIND_TONE} scale={scale} /> : damp ? <FieldImage {...damp} tone={HUM_TONE} scale={scale} smooth /> : null;
    // Humidity lines lie above the cloud bodies so their labels stay readable.
    const lines = theta ? <IsoLines {...theta} step={3} labelStep={plain ? 6 : 3} size={size} bold={() => false} /> : winds ? <IsoLines {...winds} step={10} labelStep={20} size={size} bold={v => v > 0 && v % 50 === 0} halo /> : damp ? <IsoLines {...damp} step={10} labelStep={10} levels={[70, 90]} size={size} bold={() => false} halo suffix=" %" /> : null;
    // Isotherms every 5 K with labels (zero line bold), from the same log-pressure rows as the colour field.
    const isotherms = mode === 'temp' ? <IsoLines {...temps} step={5} labelStep={plain ? 10 : 5} size={size} /> : mode === 'moist' ? <IsoLines {...temps} step={5} labelStep={5} levels={[0]} size={size} boldTone="#38bdf8" suffix=" °C" nudge={2} /> : null;
    const wettest = Math.max(1, ...hours.map(h => h.surface?.precip ?? 0));
    return <>
      {shade}{mode === 'moist' ? <g data-testid="air-clouds">{cloudBodies(hours, x, py)}</g> : null}{lines}<Grid py={py} plain={plain} />{mode === 'theta' ? <g><line x1={L} x2={W - R} y1={py(850)} y2={py(850)} stroke="#0f172a" strokeWidth="4.2" strokeDasharray="10 5" opacity="0.85" /><line data-testid="air-850-theta" x1={L} x2={W - R} y1={py(850)} y2={py(850)} stroke="#fbbf24" strokeWidth="2.2" strokeDasharray="10 5" /></g> : mode === 'temp' ? <line data-testid="air-850" x1={L} x2={W - R} y1={py(850)} y2={py(850)} stroke="#0f172a" strokeWidth="1.4" strokeDasharray="10 6" opacity="0.8" /> : null}{isotherms}
      {hours.map(h => h.time % ((warm && plain ? 6 : cfg.every) * 3600000) === 0 && x(h.time) > L + 26 ? <g key={`b${h.time}`} style={warm ? { color: '#0f172a' } : undefined}>{h.levels.filter(l => (cfg.barbs as readonly number[]).includes(l.p)).map(l => <Barb key={l.p} level={l} x={x(h.time)} py={py} halo={mode === 'wind'} />)}</g> : null)}
      {hours.map((h, i) => i % (plain ? 12 : 6) === 0 ? <text key={`t${h.time}`} x={x(h.time)} y={HH - 12} textAnchor={plain && i === 0 ? 'start' : 'middle'} fontSize={plain ? 20 : 12} fill="currentColor">{i === 0 ? 'Jetzt' : airTime(h.time)}</text> : null)}
      {strip ? <g data-testid="air-cloud-decks">
        {[800, 400].map(p => <line key={p} x1={L} x2={W - R} y1={py(p)} y2={py(p)} stroke="currentColor" strokeWidth="1" strokeDasharray="8 5" opacity="0.55" />)}
        {DECKS.map(d => <text key={d.key} x={L + 8} y={py(d.to) + 15} fontSize={plain ? 17 : 12} fontWeight="600" fill="white" stroke="#0f172a" strokeWidth="3" paintOrder="stroke">{d.label}</text>)}
        {DECKS.map((d, k) => { const top = HH + 8 + k * DECK, h8 = DECK - 4; return <g key={`row${d.key}`} data-cloud-deck={d.key}>
          <text x={L - 10} y={top + 15} textAnchor="end" fontSize={plain ? 15 : 11} fill="currentColor">{d.short}</text>
          <rect x={L} y={top} width={W - L - R} height={h8} fill="#1e293b" />
          {hours.map((h, i) => { const n = okta(h.surface?.[d.key] ?? null); return n === null || n === 0 ? null : <rect key={h.time} data-okta={n} x={left(i) + 0.5} y={top + h8 - n / 8 * h8} width={Math.max(1, right(i) - left(i) - 1)} height={n / 8 * h8} fill="#e2e8f0"><title>{`${airTime(h.time)}: ${d.label} ${n}/8`}</title></rect>; })}
          {[2, 4, 6].map(n => <line key={n} x1={L} x2={W - R} y1={top + h8 - n / 8 * h8} y2={top + h8 - n / 8 * h8} stroke="#0f172a" strokeWidth="0.6" opacity="0.5" />)}
        </g>; })}
      </g> : null}
      {strip ? <g data-testid="air-precip-strip"><text x={L - 10} y={rain - 8} textAnchor="end" fontSize="11" fill="currentColor">mm/h</text><line x1={L} x2={W - R} y1={rain} y2={rain} stroke="currentColor" opacity="0.3" />
        {hours.map((h, i) => { const mm = h.surface?.precip ?? null; if (mm === null || mm <= 0) return null; const bar = Math.max(2, mm / wettest * 26); return <rect key={`p${h.time}`} x={left(i) + 1} width={Math.max(1, right(i) - left(i) - 2)} y={rain - bar} height={bar} fill="#38bdf8"><title>{`${airTime(h.time)}: ${mm.toFixed(1)} mm in der Stunde davor`}</title></rect>; })}
      </g> : null}
    </>;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- geometry helpers derive from hours and mode only
  }, [hours, mode, plain, HH]);
  const cx = x(hours[index]!.time);
  return <Zoom><div ref={box} className="h-full w-full"><svg role="img" aria-label={cfg.label} data-section={mode} viewBox={`0 0 ${W} ${HH + strip}`} className="block h-full w-full">
    <defs>
      {DECKS.map(d => <linearGradient key={d.key} id={`air-cloud-${d.key}`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={py(d.to)} y2={py(d.from)}><stop offset="0" stopColor={CLOUD_TONE[d.key][0]} /><stop offset="1" stopColor={CLOUD_TONE[d.key][1]} /></linearGradient>)}
    </defs>
    {still}
    <line data-testid="air-cursor" x1={cx} x2={cx} y1={T} y2={strip ? HH + decks - 4 : HH - B} stroke="currentColor" strokeWidth="2" />
    {strip ? DECKS.map((d, k) => { const n = okta(hours[index]!.surface?.[d.key] ?? null); return <text key={d.key} data-okta-now={d.key} x={W - R + 4} y={HH + 8 + k * DECK + 15} fontSize={plain ? 15 : 11} fontWeight="600" fill="currentColor">{n === null ? '–' : `${n}/8`}</text>; }) : null}
    {hours.map((h, i) => <rect key={`hit${h.time}`} x={left(i)} y={T} width={Math.max(6, right(i) - left(i))} height={HH - T - B} fill="transparent" onClick={() => onPick(i)} style={{ cursor: 'pointer' }}><title>{airTime(h.time)} wählen</title></rect>)}
    <ProbeLayer xs={hours.map(h => x(h.time))} hours={hours} mode={mode} height={HH - B} onPick={onPick}
      y={(z, i) => { const p = pressureAtHeight(airProfile(hours[i]!), z); return p === null ? null : py(p); }}
      fromY={(yy, i) => heightAtPressure(airProfile(hours[i]!), 1000 * Math.exp(-(HH - B - yy) / (HH - T - B) * SPAN))} />
  </svg></div></Zoom>;
}

/** Linear profile: temperature, dew point and the wet-bulb potential temperature of every level. */
export function Sounding({ hour }: { hour: AirHour }) {
  const x = (v: number) => L + (v + 70) / 120 * (W - L - R - 90);
  const curve = (get: (l: AirLevel) => number | null) => hour.levels.reduce((out, l) => { const v = get(l); return v === null ? out : `${out}${out ? 'L' : 'M'}${x(v)},${y(l.p)} `; }, '');
  return <Zoom><svg role="img" aria-label="Profil mit Temperatur, Taupunkt, θw und Wind" viewBox={`0 0 ${W} ${H}`} className="block h-full w-full">
    <Grid />
    {[-60, -40, -20, 0, 20, 40].map(t => <g key={t}><line x1={x(t)} x2={x(t)} y1={T} y2={H - B} stroke="currentColor" opacity={t === 0 ? 0.5 : 0.1} /><text x={x(t)} y={H - 15} textAnchor="middle" fill="currentColor" fontSize="12">{t} °C</text></g>)}
    <path d={curve(l => l.t)} stroke="#fb7185" strokeWidth="3" fill="none" /><path d={curve(l => dewpoint(l.t, l.rh))} stroke="#38bdf8" strokeWidth="3" fill="none" />
    <path d={curve(l => { const v = thetaW(l.t, l.rh, l.p); return v === null ? null : v - 273.15; })} stroke="#c4b5fd" strokeWidth="2" strokeDasharray="5 3" fill="none" />
    {hour.levels.map(l => <Barb key={l.p} level={l} x={W - 60} />)}
  </svg></Zoom>;
}

const PR = W - R - 110, SKEW = 0.75, MIX = [1, 2, 4, 7, 10, 16];
const STEPS = Array.from({ length: 17 }, (_, i) => 1000 - i * 50);
/** Skew-T geometry for a drawing height, so the diagram fills its tile instead of keeping one fixed shape. */
function skewGeo(HS: number) {
  const YB = HS - B, ys = (p: number) => YB - Math.log(1000 / p) / SPAN * (YB - T);
  const xs = (t: number, p: number) => L + (t + 35) / 75 * (PR - L) + (YB - ys(p)) * SKEW;
  const line = (points: [number, number][]) => points.map(([t, p], i) => `${i ? 'L' : 'M'}${xs(t, p).toFixed(1)},${ys(p).toFixed(1)}`).join(' ');
  /** Dew point (°C) of a saturation mixing ratio in g/kg. */
  const dewOf = (w: number, p: number) => { const k = Math.log(w * p / (622 + w) / 6.112); return 243.5 * k / (17.67 - k); };
  return {
    HS, YB, ys, xs, line,
    dry: Array.from({ length: 11 }, (_, i) => -30 + i * 20).map(theta => line(STEPS.map(p => [dryAdiabat(theta, 1000, p), p]))),
    moist: Array.from({ length: 7 }, (_, i) => -6 + i * 6).map(start => { let t = start, from = 1000; return line(STEPS.map(p => { t = moistAdiabat(t, from, p); from = p; return [t, p]; })); }),
    mix: MIX.map(w => ({ w, d: line([1000, 900, 800, 700, 600].map(p => [dewOf(w, p), p])), x: xs(dewOf(w, 600), 600), y: ys(600) })),
  };
}
/** Height-to-width ratio of the chart's box; a transform (zoom) does not change it. */
export function useRatio(initial: number) {
  const ref = useRef<HTMLDivElement>(null), [ratio, setRatio] = useState(initial);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const measure = () => { if (el.clientWidth > 0 && el.clientHeight > 0) setRatio(el.clientHeight / el.clientWidth); };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, ratio] as const;
}
/** Drawing height (chart units) for a measured box, within readable limits. */
export function fitHeight(h: number, min = 230, max = 640) { return Math.round(Math.min(max, Math.max(min, h)) / 10) * 10; }
const one = (n: number) => n.toFixed(1).replace('-', '−');

/** Skew-T log-p: isotherms lean to the right, so an isothermal layer is a line parallel to them. */
export function SkewT({ profile, parcel }: { profile: AirLevel[]; parcel: Parcel | null }) {
  const plain = useContext(ChartPlain), [box, ratio] = useRatio(0.625), HS = Math.round(Math.min(1150, Math.max(480, W * ratio)) / 10) * 10;
  const g = useMemo(() => skewGeo(HS), [HS]), { YB, ys, xs, line } = g, path = parcel?.path ?? [], fs = plain ? 19 : 12, sub = plain ? 17 : 11;
  const env = (get: (l: AirLevel) => number | null) => profile.reduce((out, l) => { const v = get(l); return v === null ? out : `${out}${out ? 'L' : 'M'}${xs(v, l.p).toFixed(1)},${ys(l.p).toFixed(1)} `; }, '');
  const areas = parcel?.lfc != null && parcel.el != null ? path.slice(1).flatMap((b, i) => {
    const a = path[i]!, warm = a.t + b.t > a.env + b.env, free = b.p <= parcel.lfc! && a.p >= parcel.el!, below = a.p >= parcel.lfc!;
    if (!(warm && free) && !(!warm && below)) return [];
    return [<path key={b.p} d={`M${xs(a.t, a.p)},${ys(a.p)} L${xs(b.t, b.p)},${ys(b.p)} L${xs(b.env, b.p)},${ys(b.p)} L${xs(a.env, a.p)},${ys(a.p)} Z`} fill={warm ? '#f43f5e' : '#38bdf8'} opacity="0.3" />];
  }) : [];
  const marks: [string, number | null | undefined][] = [['HKN', parcel?.lcl], ['NFK', parcel?.lfc], ['GGN', parcel?.el]];
  const ground = profile[0], halo = { stroke: 'var(--card)', paintOrder: 'stroke' } as const;
  const inversions = profile.slice(1).flatMap((b, i) => { const a = profile[i]!; return b.t > a.t + 0.05 ? [<line key={b.p} data-inversion x1={xs(a.t, a.p)} y1={ys(a.p)} x2={xs(b.t, b.p)} y2={ys(b.p)} stroke="#fde047" strokeWidth="11" strokeLinecap="round" opacity="0.45"><title>{`Inversion ${Math.round(a.z)}–${Math.round(b.z)} m: +${(b.t - a.t).toFixed(1)} K`}</title></line>] : []; });
  const zeros = profile.slice(1).flatMap((b, i) => { const a = profile[i]!; if (a.t === b.t || a.t * b.t > 0) return []; const f = a.t / (a.t - b.t); return [{ p: a.p * Math.exp(Math.log(b.p / a.p) * f), z: a.z + (b.z - a.z) * f }]; });
  const kms = Array.from({ length: 12 }, (_, i) => i + 1).flatMap(km => { const p = pressureAtHeight(profile, km * 1000); return p === null || p < TOP ? [] : [{ km, p }]; });
  const l850 = profile.find(l => l.p === 850), td850 = l850 ? dewpoint(l850.t, l850.rh) : null, tw850 = l850 ? thetaW(l850.t, l850.rh, 850) : null, te850 = l850 ? thetaE(l850.t, l850.rh, 850) : null;
  return <Zoom><div ref={box} className="h-full w-full"><svg role="img" aria-label="Skew-T-Diagramm mit Temperatur, Taupunkt, gehobenem Luftpaket und Wind" data-testid="air-skewt" viewBox={`0 0 ${W} ${HS}`} className="block h-full w-full">
    <defs><clipPath id="air-skew"><rect x={L} y={T} width={PR - L} height={YB - T} /></clipPath></defs>
    <Grid py={ys} right={PR} plain={plain} />
    <g clipPath="url(#air-skew)">
      {Array.from({ length: 18 }, (_, i) => -130 + i * 10).map(t => <line key={t} x1={xs(t, 1000)} y1={YB} x2={xs(t, TOP)} y2={T} stroke={t === 0 ? '#38bdf8' : 'currentColor'} strokeWidth={t === 0 ? 1.6 : 1} opacity={t === 0 ? 0.8 : t % 20 === 0 ? 0.22 : 0.1} />)}
      {g.dry.map((d, i) => <path key={`d${i}`} d={d} fill="none" stroke="#f59e0b" opacity="0.22" />)}
      {g.moist.map((d, i) => <path key={`m${i}`} d={d} fill="none" stroke="#22c55e" opacity="0.26" strokeDasharray="6 4" />)}
      {g.mix.map(m => <path key={`w${m.w}`} d={m.d} fill="none" stroke="#2dd4bf" opacity="0.4" strokeDasharray="2 5" />)}
      {plain ? null : g.mix.map(m => <text key={`wt${m.w}`} x={m.x} y={m.y - 4} textAnchor="middle" fontSize="10" fill="#2dd4bf">{m.w}</text>)}
      {ground && ground.p < 1000 ? <rect data-testid="air-ground" x={L} y={ys(ground.p)} width={PR - L} height={YB - ys(ground.p)} fill="currentColor" opacity="0.28" /> : null}
      {l850 ? <line x1={L} x2={PR} y1={ys(850)} y2={ys(850)} stroke="currentColor" opacity="0.45" /> : null}
      {areas}{inversions}
      <path d={env(l => l.t)} stroke="#fb7185" strokeWidth="3" strokeLinejoin="round" fill="none" />
      <path d={env(l => dewpoint(l.t, l.rh))} stroke="#38bdf8" strokeWidth="3" strokeLinejoin="round" fill="none" />
      {path.length > 1 ? <path data-testid="air-parcel" d={line(path.map(x => [x.t, x.p]))} stroke="#fbbf24" strokeWidth="2" strokeDasharray="7 4" fill="none" /> : null}
      {profile.map(l => { const td = dewpoint(l.t, l.rh), tip = `${Math.round(l.p)} hPa · ${Math.round(l.z)} m: T ${one(l.t)} °C${td === null ? '' : ` · Td ${one(td)} °C`} · ${Math.round(l.rh)} %`; return <g key={l.p} data-skew-level={l.p}>
        <circle cx={xs(l.t, l.p)} cy={ys(l.p)} r="4" fill="#fb7185" style={halo} strokeWidth="1.5"><title>{tip}</title></circle>
        {td === null ? null : <circle cx={xs(td, l.p)} cy={ys(l.p)} r="4" fill="#38bdf8" style={halo} strokeWidth="1.5"><title>{tip}</title></circle>}
      </g>; })}
      {zeros.map(z => <g key={z.p} data-skew-zero><circle cx={xs(0, z.p)} cy={ys(z.p)} r="6" fill="none" stroke="#38bdf8" strokeWidth="2" /><text x={xs(0, z.p) + 11} y={ys(z.p) + 5} fontSize={sub} fontWeight="600" fill="#38bdf8" style={halo} strokeWidth="4">{`0 °C ${Math.round(z.z / 10) * 10} m`}</text></g>)}
      {l850 ? <text data-testid="air-skew-850" x={L + 8} y={ys(850) - 7} fontSize={sub} fontWeight="600" fill="currentColor" style={halo} strokeWidth="4">{`850  T ${one(l850.t)}${td850 === null ? '' : ` · Td ${one(td850)}`}${tw850 === null ? '' : ` · θw ${one(tw850 - 273.15)} °C`}${plain || te850 === null ? '' : ` · θe ${Math.round(te850)} K`}`}</text> : null}
      {marks.map(([name, p]) => { if (p == null || p < TOP) return null; const z = heightAtPressure(profile, p); return <g key={name}><line x1={PR - 30} x2={PR} y1={ys(p)} y2={ys(p)} stroke="#fbbf24" strokeWidth="2.5" /><text x={PR - 35} y={ys(p) + 5} textAnchor="end" fontSize={sub} fontWeight="600" fill="#fbbf24" style={halo} strokeWidth="4">{`${name}${z === null ? '' : ` ${Math.round(z / 10) * 10} m`}`}</text></g>; })}
    </g>
    <rect x={L} y={T} width={PR - L} height={YB - T} fill="none" stroke="currentColor" opacity="0.35" />
    {[-30, -20, -10, 0, 10, 20, 30, 40].filter(t => !plain || t % 20 === 0).map(t => <text key={t} x={xs(t, 1000)} y={HS - 15} textAnchor="middle" fill="currentColor" fontSize={fs}>{t} °C</text>)}
    <g data-testid="air-skew-km">{kms.map(({ km, p }) => <g key={km}><line x1={PR} x2={PR + 7} y1={ys(p)} y2={ys(p)} stroke="currentColor" opacity="0.7" /><text x={PR + 10} y={ys(p) + (plain ? 6 : 4)} fontSize={sub} fill="currentColor" opacity="0.85">{km} km</text></g>)}</g>
    {profile.map(l => <Barb key={l.p} level={l} x={W - 42} py={ys} />)}
  </svg></div></Zoom>;
}

const BANDS: [number, string, string][] = [[1000, '#f43f5e', '0–1 km'], [3000, '#22c55e', '1–3 km'], [6000, '#3b82f6', '3–6 km'], [Infinity, '#a78bfa', 'über 6 km']];
/** Hodograph: tips of the wind vectors (where the wind blows to) from the ground to about 9 km above it. */
export function Hodograph({ profile, storm }: { profile: AirLevel[]; storm: Wind | null }) {
  const plain = useContext(ChartPlain), fs = plain ? 15 : 10, ground = profile[0]?.z ?? 0, S = 340, c = S / 2;
  const points = profile.flatMap(l => l.ws === null || l.wd === null || l.z - ground > 9000 ? [] : [{ ...windVector(l.ws, l.wd), agl: l.z - ground, p: l.p, ws: l.ws, wd: l.wd }]);
  if (points.length < 2) return <p role="status" className="text-sm text-muted-foreground">Für den Hodographen fehlen Winddaten.</p>;
  const reach = Math.max(20, Math.ceil(Math.max(...points.map(w => Math.hypot(w.u, w.v)), storm ? Math.hypot(storm.u, storm.v) : 0) / 10) * 10), k = (c - 22) / reach;
  const sx = (u: number) => c + u * k, sy = (v: number) => c - v * k;
  return <Zoom><svg role="img" aria-label="Hodograph: Winddrehung mit der Höhe" data-testid="air-hodograph" viewBox={`0 0 ${S} ${S}`} className="mx-auto block h-full w-full max-w-sm lg:max-w-none">
    {Array.from({ length: reach / 10 }, (_, i) => (i + 1) * 10).map(r => <g key={r}><circle cx={c} cy={c} r={r * k} fill="none" stroke="currentColor" opacity="0.2" /><text x={c - 4} y={c + r * k - 3} textAnchor="end" fontSize={fs} fill="currentColor" opacity="0.7">{r} m/s</text></g>)}
    <line x1={c - reach * k} x2={c + reach * k} y1={c} y2={c} stroke="currentColor" opacity="0.2" /><line y1={c - reach * k} y2={c + reach * k} x1={c} x2={c} stroke="currentColor" opacity="0.2" />
    <text x={S - 4} y={c - 4} textAnchor="end" fontSize={fs} fill="currentColor">nach O</text><text x={c + 4} y={12} fontSize={fs} fill="currentColor">nach N</text>
    {points.slice(1).map((b, i) => { const a = points[i]!, tone = BANDS.find(x => a.agl < x[0])![1]; return <line key={b.p} x1={sx(a.u)} y1={sy(a.v)} x2={sx(b.u)} y2={sy(b.v)} stroke={tone} strokeWidth="2.5" strokeLinecap="round" />; })}
    {points.map(w => <circle key={w.p} cx={sx(w.u)} cy={sy(w.v)} r="2.6" fill="currentColor"><title>{`${Math.round(w.p)} hPa · ${Math.round(w.agl)} m über Boden: ${Math.round(w.ws)} km/h aus ${Math.round(w.wd)}°`}</title></circle>)}
    {storm ? <g data-testid="air-storm-motion" stroke="currentColor" strokeWidth="2"><line x1={sx(storm.u) - 5} y1={sy(storm.v) - 5} x2={sx(storm.u) + 5} y2={sy(storm.v) + 5} /><line x1={sx(storm.u) - 5} y1={sy(storm.v) + 5} x2={sx(storm.u) + 5} y2={sy(storm.v) - 5} /><title>Geschätzte Zugrichtung eines rechts ausscherenden Gewitters (Bunkers)</title></g> : null}
  </svg></Zoom>;
}
export const HODOGRAPH_BANDS = BANDS.map(([, tone, label]) => ({ tone, label }));

export function LevelTable({ hour }: { hour: AirHour }) {
  const head = ['hPa', 'm ü. M.', 'T °C', 'Td °C', 'Feuchte %', 'θe K', 'θw °C', 'Wind km/h', 'aus °'];
  return <div className="overflow-x-auto"><table className="w-full text-right text-sm">
    <thead><tr className="border-b border-border text-muted-foreground">{head.map(s => <th className="px-2 py-2 font-medium" key={s}>{s}</th>)}</tr></thead>
    <tbody>{hour.levels.map(l => <tr className="border-b border-border/40" key={l.p}>
      {[l.p, Math.round(l.z), l.t, dewpoint(l.t, l.rh), l.rh, thetaE(l.t, l.rh, l.p), (() => { const w = thetaW(l.t, l.rh, l.p); return w === null ? null : w - 273.15; })(), l.ws, l.wd].map((v, i) => <td key={i} className="whitespace-nowrap px-2 py-2">{v === null ? '–' : i <= 1 || i === 4 ? String(Math.round(v)) : v.toFixed(1)}</td>)}
    </tr>)}</tbody>
  </table></div>;
}
