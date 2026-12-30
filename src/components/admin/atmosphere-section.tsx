import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { atPressure, flowSpeedRgb, thetaE, type AirHour } from '@/lib/atmosphere';
import { airProfile, pressureAtHeight } from '@/lib/convection';
import { blendClose, inversionMask, lowFogLayers, refineColumns, refinePositions } from '@/lib/atmosphere-contours';
import { buildAirFlowField, FULL_WINDOW, panRouteWindow, sectionLabels, zoomRouteWindow, type RouteWindow } from '@/lib/atmosphere-section';
import type { Sample } from '@/lib/snowcast';
import { WindFlow } from '@/components/snowcast/wind-flow';
import { Barb, ChartPlain, fitHeight } from './atmosphere-charts';
import { CloudLayer, FogBounds, FieldImage, HUM_TONE, InversionBand, IsoLines, TEMP_TONE, THETA_TONE, WIND_TONE } from './atmosphere-iso';
import { ProbeLayer } from './atmosphere-probe';

export type SpatialMode = 'temp' | 'wind' | 'flow' | 'moist' | 'theta' | 'low';
/** Shared horizontal zoom window so zooming any spatial tile aligns all neighbouring sections. */
export const AirZoom = createContext<{ win: RouteWindow; set: (fn: (w: RouteWindow) => RouteWindow) => void }>({ win: FULL_WINDOW, set: () => {} });
const W = 960, H = 430, L = 65, R = 66, T = 25, B = 65;
const BARBS = [950, 925, 850, 800, 700, 600, 500];
/** Drawn columns per model column: the fields curve through the sparse route points instead of standing as one block each. */
const FINE = 4;
const LABEL = { theta: 'θe', temp: 'Temperatur', wind: 'Wind', flow: 'Wind · Strömung', low: 'Untere Schichten', moist: 'Wolken & Feuchte' } as const;

/** Same route, instant and zoom window in every spatial product; 6000 m focus (3000 m for low) with fixed m/hPa axes. */
export function SpatialSection({ columns, samples, marks, terrain, mode }: { columns: (AirHour | null)[]; samples: Sample[]; marks: { km: number; name: string }[]; terrain?: { km: number; z: number }[]; mode: SpatialMode }) {
  const plain = useContext(ChartPlain), { win, set: setWin } = useContext(AirZoom), id = useId();
  const box = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 0, h: 0 });
  const winRef = useRef(win); winRef.current = win;
  const drag = useRef<{ x: number; moved: boolean } | null>(null);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const measure = () => { if (el.clientWidth > 0 && el.clientHeight > 0) setSize({ w: el.clientWidth, h: el.clientHeight }); };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    const onWheel = (e: WheelEvent) => {
      const cur = winRef.current, zoomed = cur.end - cur.start < 0.999;
      if (e.deltaY > 0 && !zoomed) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect(), focus = (e.clientX - rect.left) / Math.max(1, rect.width);
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1) * 0.0018);
      setWin(w => zoomRouteWindow(w, factor, focus));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener('wheel', onWheel); };
  }, [setWin]);
  const ratio = size.w > 0 && size.h > 0 ? size.h / size.w : H / W, HH = fitHeight(W * ratio, 270, 2048);
  const top = mode === 'low' ? 3000 : 6000, damp = mode === 'moist' || mode === 'low', isWind = mode === 'wind' || mode === 'flow', rows = plain ? 60 : 100;
  const total = Math.max(1, samples.at(-1)?.km ?? 1), km0 = win.start * total, km1 = win.end * total, spanKm = Math.max(1, km1 - km0);
  const plotW = W - L - R, plotH = HH - T - B, zoomed = win.end - win.start < 0.999;
  const x = (km: number) => L + (km - km0) / spanKm * plotW, y = (z: number) => HH - B - z / top * plotH;
  const data = useMemo(() => {
    const heights = Array.from({ length: rows + 1 }, (_, i) => i / rows * top);
    const profiles = columns.map(h => h ? airProfile(h) : []);
    if (mode === 'flow') return { heights, profiles, temp: [] as (number | null)[][], value: [] as (number | null)[][], cloud: null, inversion: null };
    const grid = (pick: (a: NonNullable<ReturnType<typeof atPressure>>) => number | null) => profiles.map(profile => heights.map(z => {
      const p = pressureAtHeight(profile, Math.max(z, profile[0]?.z ?? 0)), a = p === null ? null : atPressure(profile, p);
      return a ? pick(a) : null;
    }));
    // Humidity and cloud of route places standing much closer than the usual spacing merge, so one narrow column does not stand out as a pillar.
    const kms = samples.map(s => s.km), sigma = 0.4 * (kms.at(-1)! - kms[0]!) / Math.max(1, kms.length - 1);
    const soft = (g: (number | null)[][]) => blendClose(g, kms, sigma);
    const temp = refineColumns(grid(a => a.t), FINE, kms);
    const value = mode === 'wind' ? refineColumns(grid(a => a.ws), FINE, kms) : damp ? refineColumns(soft(grid(a => a.rh)), FINE, kms) : mode === 'theta' ? refineColumns(grid(a => { const v = thetaE(a.t, a.rh, a.p); return v === null ? null : v - 273.15; }), FINE, kms) : temp;
    // The model has no cloud value between the ground and its lowest pressure level: the lowest value reaches down, as in the time view, so fog is not cut off above the valley floor.
    const cloud = damp ? refineColumns(soft(profiles.map(profile => { const low = profile.find(l => l.cc != null); return heights.map(z => {
      const p = pressureAtHeight(profile, Math.max(z, profile[0]?.z ?? 0)), a = p === null ? null : atPressure(profile, p);
      return a ? a.cc ?? (low && a.z <= low.z ? low.cc ?? 0 : 0) : null;
    }); })), FINE, kms) : null;
    return { heights, profiles, temp, value, cloud, inversion: mode === 'low' ? inversionMask(temp) : null };
  }, [columns, samples, mode, top, damp, rows]);
  const xs = useMemo(() => samples.map(s => L + (s.km - km0) / spanKm * plotW), [samples, km0, spanKm, plotW]);
  const fx = useMemo(() => refinePositions(xs, FINE), [xs]);
  const ys = useMemo(() => data.heights.map(z => HH - B - z / top * plotH), [data.heights, top, HH, plotH]);
  const scale = plain ? 0.6 : 1.5, font = plain ? 18 : 13, tone = mode === 'wind' ? WIND_TONE : damp ? HUM_TONE : mode === 'theta' ? THETA_TONE : TEMP_TONE;
  const surface = useMemo(() => terrain?.length ? terrain : samples.flatMap((s, i) => { const z = columns[i]?.surface?.z; return z == null ? [] : [{ km: s.km, z }]; }), [terrain, samples, columns]);
  const path = surface.map((p, i) => `${i ? 'L' : 'M'}${x(p.km).toFixed(1)},${y(p.z).toFixed(1)}`).join(' ');
  const surfacePs = mode === 'moist' ? [850, 800, 700, 500, 400] : mode === 'low' ? [925, 850, 700] : [850, 700, 500];
  const surfaces = surfacePs.map(p => {
    const pts = columns.map((h, i) => { const l = h?.levels.find(l => l.p === p); return l && l.z < top ? { km: samples[i]!.km, x: xs[i]!, y: y(l.z) } : null; });
    const d = pts.reduce((o, pt, i) => o + (pt ? `${i === 0 || !pts[i - 1] ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)} ` : ''), '');
    let endY: number | null = null;
    const valid = pts.filter((pt): pt is NonNullable<typeof pt> => pt !== null);
    for (let i = 1; i < valid.length; i++) { const a = valid[i - 1]!, b = valid[i]!; if (a.km <= km1 && b.km >= km1 && b.km > a.km) { endY = a.y + (b.y - a.y) * (km1 - a.km) / (b.km - a.km); break; } }
    if (endY === null && valid.length) endY = valid.at(-1)!.y;
    return { p, d, endY };
  });
  // Exact pixel rect of the SVG plot box for the live WindFlow canvas overlay.
  const k = size.w > 0 && size.h > 0 ? Math.min(size.w / W, size.h / HH) : 0;
  const flowBox = k > 0 ? { left: (size.w - W * k) / 2 + L * k, top: (size.h - HH * k) / 2 + T * k, width: plotW * k, height: plotH * k } : null;
  const flowField = useMemo(() => mode === 'flow' && flowBox ? buildAirFlowField(columns, samples, surface, km0, km1, top, flowBox.height, flowBox.width) : null, [mode, columns, samples, surface, km0, km1, top, flowBox?.height, flowBox?.width]);
  const windCols = new Set<number>(); let lastCol = -Infinity;
  xs.forEach((xx, i) => { if (xx >= L + 14 && xx <= W - R - 14 && xx - lastCol >= (plain ? 66 : 48)) { windCols.add(i); lastCol = xx; } });
  const mid = (i: number, side: -1 | 1) => { const a = xs[i]!, b = xs[i + side]; return b === undefined ? a : (a + b) / 2; };
  const zTicks = mode === 'low' ? [0, 500, 1000, 1500, 2000, 2500, 3000] : [0, 1000, 2000, 3000, 4000, 5000, 6000];
  const clipX: [number, number] = [L, W - R];
  return <div ref={box} data-zoomed={zoomed ? '' : undefined} className={`relative h-full w-full select-none ${zoomed ? 'cursor-grab active:cursor-grabbing' : ''}`}
    onPointerDown={e => { if (zoomed && e.button === 0) drag.current = { x: e.clientX, moved: false }; }}
    onPointerMove={e => { const d = drag.current; if (!d || !size.w) return; const dx = e.clientX - d.x; if (!d.moved && Math.abs(dx) < 5) return; d.moved = true; d.x = e.clientX; setWin(w => panRouteWindow(w, -dx / Math.max(1, size.w))); }}
    onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
    <div className="absolute right-[4.2rem] top-0.5 z-10 flex items-center gap-0.5 rounded-md bg-background/80 p-0.5 backdrop-blur-xs">
      <Button size="icon" variant="ghost" className="size-6 text-xs font-bold" aria-label="Strecke vergrössern" onClick={() => setWin(w => zoomRouteWindow(w, 1.6))}>+</Button>
      <Button size="icon" variant="ghost" className="size-6 text-xs font-bold" aria-label="Strecke verkleinern" disabled={!zoomed} onClick={() => setWin(w => zoomRouteWindow(w, 1 / 1.6))}>−</Button>
      {zoomed ? <Button size="icon" variant="ghost" className="size-6" aria-label="Streckenausschnitt zurücksetzen" onClick={() => setWin(() => FULL_WINDOW)}><RotateCcw className="size-3.5" /></Button> : null}
    </div>
    <svg role="img" aria-label={`Strecken-Höhenschnitt: ${LABEL[mode]}`} data-testid={`air-spatial-${mode}`} viewBox={`0 0 ${W} ${HH}`} className="block h-full w-full">
      <defs>
        <clipPath id={id}><rect x={L} y={T} width={plotW} height={plotH} /></clipPath>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#0b1324" /><stop offset="100%" stopColor="#1e293b" /></linearGradient>
      </defs>
      <g clipPath={`url(#${id})`}>
        {mode === 'flow' ? <rect x={L} y={T} width={plotW} height={plotH} fill={`url(#${id}-sky)`} /> : <FieldImage xs={fx} ys={ys} grid={data.value} tone={tone} scale={scale} clipX={clipX} />}
        {data.cloud ? <CloudLayer xs={fx} ys={ys} zs={data.heights} grid={data.cloud} scale={scale} clipX={clipX} /> : null}
        {mode === 'flow' ? null : damp ? <IsoLines xs={fx} ys={ys} grid={data.value} step={10} labelStep={10} levels={[70, 90]} size={font} bold={() => false} halo suffix=" %" dash="1 4" />
          : mode === 'wind' ? <IsoLines xs={fx} ys={ys} grid={data.value} step={10} labelStep={20} size={font} bold={v => v > 0 && v % 50 === 0} halo />
          : mode === 'theta' ? <IsoLines xs={fx} ys={ys} grid={data.value} step={3} labelStep={plain ? 6 : 3} size={font} bold={() => false} />
          : <IsoLines xs={fx} ys={ys} grid={data.value} step={5} labelStep={plain ? 10 : 5} size={font} />}
        {damp ? <IsoLines xs={fx} ys={ys} grid={data.temp} step={mode === 'low' ? 1 : 5} labelStep={mode === 'low' ? 2 : 5} size={font} {...(mode === 'moist' ? { levels: [0], suffix: ' °C', nudge: 2 } : {})} boldTone="#38bdf8" /> : null}
        {mode === 'low' ? <FogBounds xs={xs} layers={data.profiles.map(p => lowFogLayers(p))} y={y} /> : null}
        {data.inversion ? <InversionBand xs={fx} ys={ys} grid={data.inversion} scale={scale} clipX={clipX} /> : null}
        {surfaces.map(s => s.d ? s.p === 850 ? <g key={s.p}>{mode === 'theta' || damp ? <path d={s.d} fill="none" stroke="#0f172a" strokeWidth="4.4" strokeDasharray={mode === 'theta' ? '10 5' : '8 5'} opacity={mode === 'theta' ? 0.85 : 0.6} /> : null}<path data-testid="air-spatial-850" d={s.d} fill="none" stroke="#fbbf24" strokeWidth={mode === 'theta' ? 2.4 : 2} strokeDasharray={mode === 'theta' ? '10 5' : '8 5'} /></g> : <g key={s.p}>{damp ? <path d={s.d} fill="none" stroke="#0f172a" strokeWidth="3" strokeDasharray="3 4" opacity="0.45" /> : null}<path data-surface={s.p} d={s.d} fill="none" stroke={damp || isWind ? '#f8fafc' : '#0f172a'} strokeWidth={mode === 'moist' && (s.p === 800 || s.p === 400) ? 2 : 1} strokeDasharray="3 4" opacity="0.65" /></g> : null)}
        <g style={mode === 'temp' || mode === 'theta' ? { color: '#0f172a' } : undefined}>
          {mode === 'moist' || mode === 'flow' ? null : columns.map((h, i) => windCols.has(i) && h ? h.levels.filter(l => l.z < top - 120 && l.z > (h.surface?.z ?? 0) + 150 && BARBS.includes(l.p)).map(l => <Barb key={`${i}-${l.p}`} level={l} x={xs[i]!} py={() => y(l.z)} halo={damp || mode === 'wind'} />) : null)}
        </g>
        {path ? <path data-testid="air-spatial-terrain" d={`${path} L${x(surface.at(-1)!.km)},${HH - B} L${x(surface[0]!.km)},${HH - B} Z`} fill="#334155" stroke="#cbd5e1" strokeWidth="1.2" /> : null}
      </g>
      {zTicks.filter((_, i) => !plain || i % 2 === 0 || mode === 'low').map(z => <g key={z}><line x1={L} x2={W - R} y1={y(z)} y2={y(z)} stroke="currentColor" opacity="0.15" /><text x={L - 8} y={y(z) + 4} textAnchor="end" fill="currentColor" fontSize={plain ? 17 : 12}>{z}</text></g>)}
      {surfaces.map(s => s.endY !== null && s.d && s.endY >= T + 6 && s.endY <= HH - B - 4 ? <text key={s.p} x={W - R + 5} y={s.endY + 4} fontSize={plain ? 14 : 11} fontWeight={s.p === 850 ? '600' : '400'} fill={s.p === 850 ? '#fbbf24' : 'currentColor'}>{`${s.p} hPa`}</text> : null)}
      {mode === 'moist' ? <g data-testid="air-route-cloud-decks"><text x={L + 8} y={T + 20} fontSize={font} fill="#f8fafc" stroke="#0f172a" strokeWidth="3" paintOrder="stroke">tief &gt;800 · mittel 800–400 · hoch &lt;400 hPa</text></g> : null}
      <text x={L} y="16" fill="currentColor" fontSize={plain ? 16 : 12}>m ü. M.</text>
      {mode === 'wind' ? <text data-testid="air-wind-compass" x={L + 95} y="16" fill="currentColor" fontSize={plain ? 17 : 12}><title>Windfiedern in Kartenorientierung: Norden oben, Osten rechts; Schaft zur Herkunft des Windes</title>N ↑ · O →</text> : null}
      <text x={W - 4} y="16" textAnchor="end" fill="currentColor" fontSize={plain ? 15 : 11} opacity="0.8">hPa</text>
      {sectionLabels(marks, total, plotW, plain, win).map(({ mark: m, row, anchor }) => <text key={m.name} x={x(m.km)} y={HH - 38 + row * 22} textAnchor={anchor} fontSize={plain ? 19 : 13} fill="currentColor">{m.name}</text>)}
      <ProbeLayer xs={xs} hours={columns} y={z => y(z)} height={HH - B} right={W - R} mode={mode} fromY={yy => (HH - B - yy) / plotH * top} />
    </svg>
    {flowField && flowBox ? <div className="pointer-events-none absolute inset-0"><WindFlow field={flowField} left={flowBox.left} top={flowBox.top} width={flowBox.width} height={flowBox.height} speedTone={flowSpeedRgb} /></div> : null}
  </div>;
}
