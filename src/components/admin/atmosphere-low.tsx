import { useContext, useMemo } from 'react';
import { humidityRgb, type AirHour } from '@/lib/atmosphere';
import { atHeight, lowInversions } from '@/lib/atmosphere-contours';
import { airProfile } from '@/lib/convection';
import { airTime, Barb, ChartPlain, Zoom } from './atmosphere-charts';
import { IsoLines } from './atmosphere-iso';

const W = 960, H = 370, L = 65, R = 35, T = 25, B = 40, STEP = 50;
/** Upper edge of the low-level view in m above sea level: fog, low stratus and their inversion sit below it. */
export const LOW_TOP = 3000;

/** Time-height section of the lowest layers by height: humidity, model cloud, isotherms every degree, inversions and wind. */
export function LowSection({ hours, index, onPick }: { hours: AirHour[]; index: number; onPick: (n: number) => void }) {
  const plain = useContext(ChartPlain);
  const first = hours[0]!.time, span = Math.max(1, hours.at(-1)!.time - first), x = (time: number) => L + (time - first) / span * (W - L - R);
  const left = (i: number) => i === 0 ? L : (x(hours[i - 1]!.time) + x(hours[i]!.time)) / 2, right = (i: number) => i === hours.length - 1 ? W - R : (x(hours[i + 1]!.time) + x(hours[i]!.time)) / 2;
  const still = useMemo(() => {
    const profiles = hours.map(airProfile), ground = Math.min(...profiles.map(p => p[0]!.z)), floor = Math.floor(ground / 100) * 100;
    const y = (z: number) => H - B - (Math.min(LOW_TOP, Math.max(floor, z)) - floor) / (LOW_TOP - floor) * (H - T - B);
    const rows = Math.round((LOW_TOP - floor) / STEP), heights = Array.from({ length: rows + 1 }, (_, j) => floor + j * STEP);
    const cells = profiles.flatMap((p, i) => Array.from({ length: rows }, (_, j) => {
      const a = atHeight(p, heights[j]! + STEP / 2); if (!a) return null;
      const box = { x: left(i), y: y(heights[j + 1]!), width: right(i) - left(i) + 0.3, height: y(heights[j]!) - y(heights[j + 1]!) + 0.3 };
      return <g key={`${i}-${j}`}><rect {...box} fill={`rgb(${humidityRgb(a.rh).join(',')})`} opacity="0.8" />{a.cc !== null && a.cc >= 20 ? <rect data-low-cloud {...box} fill="#f1f5f9" opacity={Math.min(0.8, a.cc / 100 * 0.8)} /> : null}</g>;
    }));
    const inversions = profiles.flatMap((p, i) => lowInversions(p).filter(v => v.base < LOW_TOP).map(v => <rect key={`${i}-${v.base}`} data-low-inversion x={left(i)} y={y(v.top)} width={right(i) - left(i) + 0.3} height={Math.max(1, y(v.base) - y(v.top))} fill="url(#air-low-inv)"><title>{`${airTime(hours[i]!.time)}: Inversion ${Math.round(v.base)}–${Math.round(v.top)} m, +${v.dT.toFixed(1)} K`}</title></rect>));
    const grid = profiles.map(p => heights.map(z => atHeight(p, z)?.t ?? null));
    const every = plain ? 6 : 3;
    return <>
      {cells}{inversions}
      <rect x={L} y={y(ground)} width={W - L - R} height={H - B - y(ground)} fill="#64748b" />
      {heights.filter(z => z % 500 === 0).map(z => <g key={z}><line x1={L} x2={W - R} y1={y(z)} y2={y(z)} stroke="currentColor" opacity="0.18" /><text x={L - 10} y={y(z) + 4} textAnchor="end" fill="currentColor" fontSize={plain ? 20 : 12}>{z}</text></g>)}
      {plain ? null : <text x="10" y="15" fill="currentColor" fontSize="12">m ü. M.</text>}
      <IsoLines xs={hours.map(h => x(h.time))} ys={heights.map(y)} grid={grid} step={1} labelStep={plain ? 4 : 2} size={plain ? 17 : 12} />
      {hours.map((h, i) => h.time % (every * 3600000) === 0 && x(h.time) > L + 26 ? <g key={`b${h.time}`}>{profiles[i]!.slice(1).filter(l => l.z <= LOW_TOP).map(l => <Barb key={l.p} level={l} x={x(h.time)} py={() => y(l.z)} />)}</g> : null)}
      {hours.map((h, i) => i % (plain ? 12 : 6) === 0 ? <text key={`t${h.time}`} x={x(h.time)} y={H - 12} textAnchor={plain && i === 0 ? 'start' : 'middle'} fontSize={plain ? 20 : 12} fill="currentColor">{i === 0 ? 'Jetzt' : airTime(h.time)}</text> : null)}
    </>;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- geometry helpers derive from hours only
  }, [hours, plain]);
  const cx = x(hours[index]!.time);
  return <Zoom><svg role="img" aria-label="Zeit-Höhen-Schnitt der untersten 3000 Meter für die nächsten 48 Stunden: Feuchte, Wolken, Temperatur und Inversionen" data-section="low" viewBox={`0 0 ${W} ${H}`} className="block h-full w-full">
    <defs><pattern id="air-low-inv" width="11" height="11" patternUnits="userSpaceOnUse"><path d="M0 11 L11 0" stroke="#fde047" strokeWidth="1.1" opacity="0.85" /></pattern></defs>
    {still}
    <line data-testid="air-low-cursor" x1={cx} x2={cx} y1={T} y2={H - B} stroke="currentColor" strokeWidth="2" />
    {hours.map((h, i) => <rect key={`hit${h.time}`} x={left(i)} y={T} width={Math.max(6, right(i) - left(i))} height={H - T - B} fill="transparent" onClick={() => onPick(i)} style={{ cursor: 'pointer' }}><title>{airTime(h.time)} wählen</title></rect>)}
  </svg></Zoom>;
}
