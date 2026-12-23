import { ProbeLayer } from './atmosphere-probe';
import { useContext, useMemo } from 'react';
import type { AirHour } from '@/lib/atmosphere';
import { atHeight, lowInversions } from '@/lib/atmosphere-contours';
import { airProfile } from '@/lib/convection';
import { airTime, Barb, ChartPlain, Zoom, fitHeight, useRatio } from './atmosphere-charts';
import { CloudLayer, FieldImage, HUM_TONE, IsoLines } from './atmosphere-iso';

const W = 960, H = 370, L = 65, R = 35, T = 25, B = 40, STEP = 25;
/** Upper edge of the low-level view in m above sea level: fog, low stratus and their inversion sit below it. */
export const LOW_TOP = 3000;

/** Time-height section of the lowest layers by height: humidity, model cloud, isotherms every degree, inversions and wind. */
export function LowSection({ hours, index, onPick }: { hours: AirHour[]; index: number; onPick: (n: number) => void }) {
  const plain = useContext(ChartPlain), [box, ratio] = useRatio(H / W), HH = fitHeight(W * ratio, 230, 2048);
  const first = hours[0]!.time, span = Math.max(1, hours.at(-1)!.time - first), x = (time: number) => L + (time - first) / span * (W - L - R);
  const left = (i: number) => i === 0 ? L : (x(hours[i - 1]!.time) + x(hours[i]!.time)) / 2, right = (i: number) => i === hours.length - 1 ? W - R : (x(hours[i + 1]!.time) + x(hours[i]!.time)) / 2;
  const still = useMemo(() => {
    const profiles = hours.map(airProfile), ground = Math.min(...profiles.map(p => p[0]!.z)), floor = Math.floor(ground / 100) * 100;
    const y = (z: number) => HH - B - (Math.min(LOW_TOP, Math.max(floor, z)) - floor) / (LOW_TOP - floor) * (HH - T - B);
    const rows = Math.round((LOW_TOP - floor) / STEP), heights = Array.from({ length: rows + 1 }, (_, j) => floor + j * STEP);
    // Below a column's ground its lowest value is held; the ground band covers it.
    const xs = hours.map(h => x(h.time)), ys = heights.map(y), scale = plain ? 0.65 : 1.5;
    const field = (pick: (a: NonNullable<ReturnType<typeof atHeight>>) => number | null) => profiles.map(p => heights.map(z => { const a = atHeight(p, Math.max(z, p[0]!.z)); return a ? pick(a) : null; }));
    const cells = <><FieldImage xs={xs} ys={ys} grid={field(a => a.rh)} tone={HUM_TONE} scale={scale} smooth /><CloudLayer xs={xs} ys={ys} grid={field(a => a.cc ?? 0)} scale={scale} /></>;
    const inversions = profiles.flatMap((p, i) => lowInversions(p).filter(v => v.base < LOW_TOP).map(v => <rect key={`${i}-${v.base}`} data-low-inversion x={left(i)} y={y(v.top)} width={right(i) - left(i) + 0.3} height={Math.max(1, y(v.base) - y(v.top))} fill="url(#air-low-inv)"><title>{`${airTime(hours[i]!.time)}: Inversion ${Math.round(v.base)}–${Math.round(v.top)} m, +${v.dT.toFixed(1)} K`}</title></rect>));
    const grid = field(a => a.t);
    const every = plain ? 6 : 3;
    return <>
      {cells}{inversions}
      <rect x={L} y={y(ground)} width={W - L - R} height={HH - B - y(ground)} fill="#64748b" />
      {heights.filter(z => z % 500 === 0).map(z => <g key={z}><line x1={L} x2={W - R} y1={y(z)} y2={y(z)} stroke="currentColor" opacity="0.18" /><text x={L - 10} y={y(z) + 4} textAnchor="end" fill="currentColor" fontSize={plain ? 20 : 12}>{z}</text></g>)}
      {plain ? null : <text x="10" y="15" fill="currentColor" fontSize="12">m ü. M.</text>}
      <IsoLines xs={xs} ys={ys} grid={grid} step={1} labelStep={plain ? 4 : 2} size={plain ? 17 : 12} />
      {hours.map((h, i) => h.time % (every * 3600000) === 0 && x(h.time) > L + 26 ? <g key={`b${h.time}`}>{profiles[i]!.slice(1).filter(l => l.z <= LOW_TOP).map(l => <Barb key={l.p} level={l} x={x(h.time)} py={() => y(l.z)} />)}</g> : null)}
      {hours.map((h, i) => i % (plain ? 12 : 6) === 0 ? <text key={`t${h.time}`} x={x(h.time)} y={HH - 12} textAnchor={plain && i === 0 ? 'start' : 'middle'} fontSize={plain ? 20 : 12} fill="currentColor">{i === 0 ? 'Jetzt' : airTime(h.time)}</text> : null)}
    </>;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- geometry helpers derive from hours only
  }, [hours, plain, HH]);
  const floor = Math.floor(Math.min(...hours.map(h => airProfile(h)[0]!.z)) / 100) * 100;
  const cx = x(hours[index]!.time);
  return <Zoom><div ref={box} className="h-full w-full"><svg role="img" aria-label="Zeit-Höhen-Schnitt der untersten 3000 Meter für die nächsten 48 Stunden: Feuchte, Wolken, Temperatur und Inversionen" data-section="low" viewBox={`0 0 ${W} ${HH}`} className="block h-full w-full">
    <defs><pattern id="air-low-inv" width="11" height="11" patternUnits="userSpaceOnUse"><path d="M0 11 L11 0" stroke="#fde047" strokeWidth="1.1" opacity="0.85" /></pattern></defs>
    {still}
    <line data-testid="air-low-cursor" x1={cx} x2={cx} y1={T} y2={HH - B} stroke="currentColor" strokeWidth="2" />
    {hours.map((h, i) => <rect key={`hit${h.time}`} x={left(i)} y={T} width={Math.max(6, right(i) - left(i))} height={HH - T - B} fill="transparent" onClick={() => onPick(i)} style={{ cursor: 'pointer' }}><title>{airTime(h.time)} wählen</title></rect>)}
    <ProbeLayer xs={hours.map(h => x(h.time))} hours={hours} height={HH - B} mode="low" onPick={onPick}
      y={z => HH - B - (z - floor) / (LOW_TOP - floor) * (HH - T - B)}
      fromY={yy => floor + (HH - B - yy) / (HH - T - B) * (LOW_TOP - floor)} />
  </svg></div></Zoom>;
}
