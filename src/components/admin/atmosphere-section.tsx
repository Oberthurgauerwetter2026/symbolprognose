import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { atPressure, compass, speedRgb, thetaW, type AirHour, type AirLevel } from '@/lib/atmosphere';
import { airProfile, pressureAtHeight } from '@/lib/convection';
import { lowInversions } from '@/lib/atmosphere-contours';
import { buildAirFlowField, FULL_WINDOW, panRouteWindow, sectionLabels, zoomRouteWindow, type RouteWindow } from '@/lib/atmosphere-section';
import type { Sample } from '@/lib/snowcast';
import { WindFlow } from '@/components/snowcast/wind-flow';
import { Barb, ChartPlain, fitHeight } from './atmosphere-charts';
import { CloudLayer, FieldImage, HUM_TONE, IsoLines, TEMP_TONE, THETA_TONE, WIND_TONE } from './atmosphere-iso';
import { ProbeLayer } from './atmosphere-probe';

export type SpatialMode = 'temp' | 'wind' | 'flow' | 'moist' | 'theta' | 'low';
/** Shared horizontal zoom window so zooming any spatial tile aligns all neighbouring sections. */
export const AirZoom = createContext<{ win: RouteWindow; set: (fn: (w: RouteWindow) => RouteWindow) => void }>({ win: FULL_WINDOW, set: () => {} });
const W = 960, H = 430, L = 65, R = 66, T = 25, B = 65;
const BARBS = [950, 925, 850, 800, 700, 600, 500];
const LABEL = { theta: 'θw', temp: 'Temperatur', wind: 'Wind', flow: 'Wind · Strömung', low: 'Untere Schichten', moist: 'Wolken & Feuchte' } as const;

/** Rotated wind arrow pointing where the air moves, with dark halo for readability over colour fields. */
function WindArrow({ level, x, y, colored, plain }: { level: AirLevel; x: number; y: number; colored: boolean; plain: boolean }) {
  if (level.ws === null || level.wd === null) return null;
  const tone = colored ? `rgb(${speedRgb(level.ws).join(',')})` : '#f8fafc', s = plain ? 0.92 : 0.78;
  return <g transform={`translate(${x.toFixed(1)},${y.toFixed(1)})`} data-wind-arrow>
    <title>{`${Math.round(level.p)} hPa: ${Math.round(level.ws)} km/h aus ${compass(level.wd)} (${Math.round(level.wd)}°)`}</title>
    {level.ws < 2 ? <circle r={3 * s} fill="none" stroke={tone} strokeWidth="1.6" /> : <g transform={`rotate(${level.wd + 180}) scale(${s})`}>
      <g stroke="#0f172a" fill="#0f172a" strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round" opacity="0.65"><line y1="11" y2="-6" /><path d="M0 -13 L5.5 -4 L-5.5 -4 Z" /></g>
      <g stroke={tone} fill={tone} strokeWidth="2.2" strokeLinecap="round"><line y1="11" y2="-6" /><path d="M0 -13 L5.5 -4 L-5.5 -4 Z" stroke="none" /></g>
    </g>}
    {colored && !plain && level.ws >= 5 ? <text y="19" textAnchor="middle" fontSize="10" fontWeight="600" fill="#f8fafc" stroke="#0f172a" strokeWidth="2.6" paintOrder="stroke">{Math.round(level.ws)}</text> : null}
  </g>;
}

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
    if (mode === 'flow') return { heights, profiles, temp: [] as (number | null)[][], value: [] as (number | null)[][], cloud: null };
    const grid = (pick: (a: NonNullable<ReturnType<typeof atPressure>>) => number | null) => profiles.map(profile => heights.map(z => {
      const p = pressureAtHeight(profile, Math.max(z, profile[0]?.z ?? 0)), a = p === null ? null : atPressure(profile, p);
      return a ? pick(a) : null;
    }));
    const temp = grid(a => a.t);
    const value = mode === 'wind' ? grid(a => a.ws) : damp ? grid(a => a.rh) : mode === 'theta' ? grid(a => { const v = thetaW(a.t, a.rh, a.p); return v === null ? null : v - 273.15; }) : temp;
    return { heights, profiles, temp, value, cloud: damp ? grid(a => a.cc ?? 0) : null };
  }, [columns, mode, top, damp, rows]);
  const xs = useMemo(() => samples.map(s => L + (s.km - km0) / spanKm * plotW), [samples, km0, spanKm, plotW]);
  const ys = useMemo(() => data.heights.map(z => HH - B - z / top * plotH), [data.heights, top, HH, plotH]);
  const scale = plain ? 0.6 : 1.5, font = plain ? 18 : 13, tone = mode === 'wind' ? WIND_TONE : damp ? HUM_TONE : mode === 'theta' ? THETA_TONE : TEMP_TONE;
  const surface = useMemo(() => terrain?.length ? terrain : samples.flatMap((s, i) => { const z = columns[i]?.surface?.z; return z == null ? [] : [{ km: s.km, z }]; }), [terrain, samples, columns]);
  const path = surface.map((p, i) => `${i ? 'L' : 'M'}${x(p.km).toFixed(1)},${y(p.z).toFixed(1)}`).join(' ');
  const surfacePs = mode === 'low' ? [925, 850, 700] : [850, 700, 500];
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
  const flowField = useMemo(() => isWind && flowBox ? buildAirFlowField(columns, samples, surface, km0, km1, top, flowBox.height) : null, [isWind, columns, samples, surface, km0, km1, top, flowBox?.height]);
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
        <pattern id={`${id}-inv`} width="10" height="10" patternUnits="userSpaceOnUse"><path d="M0 10L10 0" stroke="#fde047" strokeWidth="1.1" /></pattern>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#0b1324" /><stop offset="100%" stopColor="#1e293b" /></linearGradient>
      </defs>
      <g clipPath={`url(#${id})`}>
        {mode === 'flow' ? <rect x={L} y={T} width={plotW} height={plotH} fill={`url(#${id}-sky)`} /> : <FieldImage xs={xs} ys={ys} grid={data.value} tone={tone} scale={scale} clipX={clipX} smooth={damp} />}
        {data.cloud ? <CloudLayer xs={xs} ys={ys} grid={data.cloud} scale={scale} clipX={clipX} /> : null}
        {mode === 'flow' ? null : damp ? <IsoLines xs={xs} ys={ys} grid={data.value} step={10} labelStep={10} levels={[70, 90]} size={font} bold={() => false} halo suffix=" %" />
          : mode === 'wind' ? <IsoLines xs={xs} ys={ys} grid={data.value} step={10} labelStep={20} size={font} bold={v => v > 0 && v % 50 === 0} halo />
          : mode === 'theta' ? <IsoLines xs={xs} ys={ys} grid={data.value} step={2} labelStep={plain ? 8 : 4} size={font} bold={() => false} />
          : <IsoLines xs={xs} ys={ys} grid={data.value} step={5} labelStep={plain ? 10 : 5} size={font} />}
        {damp ? <IsoLines xs={xs} ys={ys} grid={data.temp} step={mode === 'low' ? 1 : 5} labelStep={mode === 'low' ? 2 : 5} size={font} {...(mode === 'moist' ? { levels: [0], suffix: ' °C', nudge: 2 } : {})} boldTone="#38bdf8" /> : null}
        {mode === 'low' ? data.profiles.flatMap((p, i) => lowInversions(p).filter(v => v.base < top).map(v => <rect key={`${i}-${v.base}`} data-low-inversion x={mid(i, -1)} y={y(v.top)} width={Math.max(1, mid(i, 1) - mid(i, -1))} height={Math.max(1, y(v.base) - y(v.top))} fill={`url(#${id}-inv)`} />)) : null}
        {surfaces.map(s => s.d ? s.p === 850 ? <path key={s.p} data-testid="air-spatial-850" d={s.d} fill="none" stroke="#fbbf24" strokeWidth="2" strokeDasharray="8 5" /> : <path key={s.p} data-surface={s.p} d={s.d} fill="none" stroke={damp || isWind ? '#f8fafc' : '#0f172a'} strokeWidth="1" strokeDasharray="3 4" opacity="0.65" /> : null)}
        <g style={mode === 'temp' || mode === 'theta' ? { color: '#0f172a' } : undefined}>
          {mode === 'moist' ? null : columns.map((h, i) => windCols.has(i) && h ? h.levels.filter(l => l.z < top - 120 && l.z > (h.surface?.z ?? 0) + 150 && BARBS.includes(l.p)).map(l => isWind ? <WindArrow key={`${i}-${l.p}`} level={l} x={xs[i]!} y={y(l.z)} colored={mode === 'flow'} plain={plain} /> : <Barb key={`${i}-${l.p}`} level={l} x={xs[i]!} py={() => y(l.z)} halo={damp} />) : null)}
        </g>
        {path ? <path data-testid="air-spatial-terrain" d={`${path} L${x(surface.at(-1)!.km)},${HH - B} L${x(surface[0]!.km)},${HH - B} Z`} fill="#334155" stroke="#cbd5e1" strokeWidth="1.2" /> : null}
      </g>
      {zTicks.filter((_, i) => !plain || i % 2 === 0 || mode === 'low').map(z => <g key={z}><line x1={L} x2={W - R} y1={y(z)} y2={y(z)} stroke="currentColor" opacity="0.15" /><text x={L - 8} y={y(z) + 4} textAnchor="end" fill="currentColor" fontSize={plain ? 17 : 12}>{z}</text></g>)}
      {surfaces.map(s => s.endY !== null && s.d && s.endY >= T + 6 && s.endY <= HH - B - 4 ? <text key={s.p} x={W - R + 5} y={s.endY + 4} fontSize={plain ? 14 : 11} fontWeight={s.p === 850 ? '600' : '400'} fill={s.p === 850 ? '#fbbf24' : 'currentColor'}>{`${s.p} hPa`}</text> : null)}
      <text x={L} y="16" fill="currentColor" fontSize={plain ? 16 : 12}>m ü. M.</text>
      <text x={W - 4} y="16" textAnchor="end" fill="currentColor" fontSize={plain ? 15 : 11} opacity="0.8">hPa</text>
      {sectionLabels(marks, total, plotW, plain, win).map(({ mark: m, row, anchor }) => <text key={m.name} x={x(m.km)} y={HH - 38 + row * 22} textAnchor={anchor} fontSize={plain ? 19 : 13} fill="currentColor">{m.name}</text>)}
      <ProbeLayer xs={xs} hours={columns} y={z => y(z)} height={HH - B} right={W - R} mode={mode} fromY={yy => (HH - B - yy) / plotH * top} />
    </svg>
    {flowField && flowBox ? <div className="pointer-events-none absolute inset-0" style={{ opacity: mode === 'wind' ? 0.78 : 1 }}><WindFlow field={flowField} left={flowBox.left} top={flowBox.top} width={flowBox.width} height={flowBox.height} /></div> : null}
  </div>;
}
