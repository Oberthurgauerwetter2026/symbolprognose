import { ProbeLayer } from './atmosphere-probe';
import { useContext, useId, useMemo } from 'react';
import { atPressure, thetaW, type AirHour } from '@/lib/atmosphere';
import { airProfile, pressureAtHeight } from '@/lib/convection';
import { lowInversions } from '@/lib/atmosphere-contours';
import { sectionLabels } from '@/lib/atmosphere-section';
import type { Sample } from '@/lib/snowcast';
import { Barb, ChartPlain, Zoom, fitHeight, useRatio } from './atmosphere-charts';
import { CloudLayer, FieldImage, HUM_TONE, IsoLines, TEMP_TONE, THETA_TONE, WIND_TONE } from './atmosphere-iso';

export type SpatialMode = 'temp' | 'wind' | 'moist' | 'theta' | 'low';
const W = 960, H = 430, L = 65, R = 35, T = 25, B = 65, ROWS = 120;
/** Pressure surfaces drawn as height lines along the route; 850 hPa is the marked one. */
const SURFACES = [850, 700, 500, 300], BARBS = [925, 850, 700, 600, 500, 400, 300];
const LABEL = { theta: 'θw', temp: 'Temperatur', wind: 'Wind', low: 'Untere Schichten', moist: 'Wolken & Feuchte' } as const;
/** Same route and instant in every product; height coordinates allow a real terrain silhouette. */
export function SpatialSection({ columns, samples, marks, terrain, mode }: { columns: (AirHour | null)[]; samples: Sample[]; marks: { km: number; name: string }[]; terrain?: { km: number; z: number }[]; mode: SpatialMode }) {
  const plain = useContext(ChartPlain), [box, ratio] = useRatio(H / W), HH = fitHeight(W * ratio, 270, 2048), id = useId(), top = mode === 'low' ? 3000 : 11000, damp = mode === 'moist' || mode === 'low';
  const total = Math.max(1, samples.at(-1)?.km ?? 1), x = (km: number) => L + km / total * (W - L - R), y = (z: number) => HH - B - z / top * (HH - T - B);
  const data = useMemo(() => {
    const heights = Array.from({ length: ROWS + 1 }, (_, i) => i / ROWS * top);
    const profiles = columns.map(h => h ? airProfile(h) : []);
    // Below a column's model ground its lowest value is held: the terrain silhouette covers it, so no holes open between columns.
    const grid = (pick: (a: NonNullable<ReturnType<typeof atPressure>>) => number | null) => profiles.map(profile => heights.map(z => {
      const p = pressureAtHeight(profile, Math.max(z, profile[0]?.z ?? 0)), a = p === null ? null : atPressure(profile, p);
      return a ? pick(a) : null;
    }));
    const temp = grid(a => a.t);
    const value = mode === 'wind' ? grid(a => a.ws) : damp ? grid(a => a.rh) : mode === 'theta' ? grid(a => { const v = thetaW(a.t, a.rh, a.p); return v === null ? null : v - 273.15; }) : temp;
    return { heights, profiles, temp, value, cloud: damp ? grid(a => a.cc ?? 0) : null };
  }, [columns, mode, top, damp]);
  const xs = useMemo(() => samples.map(s => L + s.km / total * (W - L - R)), [samples, total]), ys = useMemo(() => data.heights.map(z => HH - B - z / top * (HH - T - B)), [data.heights, top, HH]);
  const scale = plain ? 1.5 : 2, size = plain ? 18 : 13, tone = mode === 'wind' ? WIND_TONE : damp ? HUM_TONE : mode === 'theta' ? THETA_TONE : TEMP_TONE;
  const surface = terrain?.length ? terrain : samples.flatMap((s, i) => { const z = columns[i]?.surface?.z; return z == null ? [] : [{ km: s.km, z }]; });
  const path = surface.map((p, i) => `${i ? 'L' : 'M'}${x(p.km).toFixed(1)},${y(p.z).toFixed(1)}`).join(' ');
  const surfaces = SURFACES.map(p => {
    const pts = columns.map((h, i) => { const l = h?.levels.find(l => l.p === p); return l && l.z < top ? { x: xs[i]!, y: y(l.z) } : null; });
    return { p, d: pts.reduce((o, pt, i) => o + (pt ? `${i === 0 || !pts[i - 1] ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)} ` : ''), ''), end: pts.at(-1) ?? null };
  });
  // Thin wind columns by their screen spacing, not by route indices: close named stops must not form a black clump.
  const barbs = new Set<number>(); let lastBarb = -Infinity;
  xs.forEach((xx, i) => { if (xx > L + 12 && xx < W - R - 12 && xx - lastBarb >= (plain ? 60 : 42)) { barbs.add(i); lastBarb = xx; } });
  const mid = (i: number, side: -1 | 1) => { const a = xs[i]!, b = xs[i + side]; return b === undefined ? a : (a + b) / 2; };
  return <Zoom><div ref={box} className="h-full w-full"><svg role="img" aria-label={`Strecken-Höhenschnitt: ${LABEL[mode]}`} data-testid={`air-spatial-${mode}`} viewBox={`0 0 ${W} ${HH}`} className="block h-full w-full">
    <defs><clipPath id={id}><rect x={L} y={T} width={W - L - R} height={HH - T - B} /></clipPath><pattern id={`${id}-inv`} width="10" height="10" patternUnits="userSpaceOnUse"><path d="M0 10L10 0" stroke="#fde047" strokeWidth="1.1" /></pattern></defs>
    <g clipPath={`url(#${id})`}>
      <FieldImage xs={xs} ys={ys} grid={data.value} tone={tone} scale={scale} />
      {data.cloud ? <CloudLayer xs={xs} ys={ys} grid={data.cloud} scale={scale} /> : null}
      {damp ? <IsoLines xs={xs} ys={ys} grid={data.value} step={10} labelStep={10} levels={[70, 90]} size={size} bold={() => false} halo suffix=" %" />
        : mode === 'wind' ? <IsoLines xs={xs} ys={ys} grid={data.value} step={10} labelStep={20} size={size} bold={v => v > 0 && v % 50 === 0} halo />
        : mode === 'theta' ? <IsoLines xs={xs} ys={ys} grid={data.value} step={2} labelStep={plain ? 8 : 4} size={size} bold={() => false} />
        : <IsoLines xs={xs} ys={ys} grid={data.value} step={5} labelStep={plain ? 10 : 5} size={size} />}
      {damp ? <IsoLines xs={xs} ys={ys} grid={data.temp} step={mode === 'low' ? 1 : 5} labelStep={mode === 'low' ? 2 : 5} size={size} {...(mode === 'moist' ? { levels: [0], suffix: ' °C', nudge: 2 } : {})} boldTone="#38bdf8" /> : null}
      {mode === 'low' ? data.profiles.flatMap((p, i) => lowInversions(p).filter(v => v.base < top).map(v => <rect key={`${i}-${v.base}`} data-low-inversion x={mid(i, -1)} y={y(v.top)} width={Math.max(1, mid(i, 1) - mid(i, -1))} height={Math.max(1, y(v.base) - y(v.top))} fill={`url(#${id}-inv)`} />)) : null}
      {surfaces.map(s => s.d ? s.p === 850 ? <path key={s.p} data-testid="air-spatial-850" d={s.d} fill="none" stroke="#fbbf24" strokeWidth="2" strokeDasharray="8 5" /> : <path key={s.p} data-surface={s.p} d={s.d} fill="none" stroke={damp || mode === 'wind' ? '#f8fafc' : '#0f172a'} strokeWidth="1" strokeDasharray="3 4" opacity="0.7" /> : null)}
      <g style={mode === 'temp' || mode === 'theta' ? { color: '#0f172a' } : undefined}>{mode === 'moist' ? null : columns.map((h, i) => barbs.has(i) && h ? h.levels.filter(l => l.z < top && l.z > (h.surface?.z ?? 0) + 150 && BARBS.includes(l.p)).map(l => <Barb key={`${i}-${l.p}`} level={l} x={xs[i]!} py={() => y(l.z)} halo={mode === 'wind' || damp} />) : null)}</g>
      {path ? <path data-testid="air-spatial-terrain" d={`${path} L${x(surface.at(-1)!.km)},${HH - B} L${x(surface[0]!.km)},${HH - B} Z`} fill="#334155" stroke="#cbd5e1" strokeWidth="1.2" /> : null}
    </g>
    {Array.from({ length: Math.floor(top / 1000) + 1 }, (_, i) => i * 1000).filter((_, i) => !plain || i % 2 === 0).map(z => <g key={z}><line x1={L} x2={W - R} y1={y(z)} y2={y(z)} stroke="currentColor" opacity="0.15" /><text x={L - 8} y={y(z) + 4} textAnchor="end" fill="currentColor" fontSize={plain ? 18 : 12}>{z}</text></g>)}
    {surfaces.map(s => s.end && s.d ? <text key={s.p} x={W - R + 4} y={s.end.y + 4} fontSize={plain ? 14 : 11} fill={s.p === 850 ? '#fbbf24' : 'currentColor'}>{s.p}</text> : null)}
    <text x={L} y="16" fill="currentColor" fontSize={plain ? 18 : 12}>m ü. M. · rechts: Druckflächen in hPa</text>
    {sectionLabels(marks, total, W - L - R, plain).map(({ mark: m, row }) => <text key={m.name} x={x(m.km)} y={HH - 38 + row * 22} textAnchor={m === marks[0] ? 'start' : m === marks.at(-1) ? 'end' : 'middle'} fontSize={plain ? 20 : 13} fill="currentColor">{m.name}</text>)}
    <ProbeLayer xs={xs} hours={columns} y={z => y(z)} height={HH - B} mode={mode} fromY={yy => (HH - B - yy) / (HH - T - B) * top} />
  </svg></div></Zoom>;
}
