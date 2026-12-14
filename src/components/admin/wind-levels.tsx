import { useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { compass, speedRgb, type AirLevel } from '@/lib/atmosphere';
import { hash01 } from '@/lib/snowcast-view';
import { Button } from '@/components/ui/button';

const CALM = 2, TRAIL = 18, TICK = 0.03, DETAIL = 1.35, MAX_ZOOM = 8;
/** Wide and phone geometry in drawing units; the phone one keeps the labels readable. */
const WIDE = { W: 960, ROW: 64, PAD: 34, CX: 430, RX: 250, RY: 20, each: 34, gap: 30, big: 15, small: 12 }, NARROW = { W: 470, ROW: 60, PAD: 30, CX: 212, RX: 106, RY: 15, each: 18, gap: 10, big: 14, small: 11 };
const WANTED = [925, 850, 700, 600, 500, 400, 300, 200];
/** `at` is the place in the column in bands from the top (0.5 = centre of the first main row); `minor` rows appear only when zoomed in. */
export type WindRow = { key: string; title: string; height: string; ws: number | null; wd: number | null; at: number; p: number; minor?: boolean };
type Particle = { e: number; n: number; v: number; s: number; age: number; max: number; acc: number; he: number[]; hn: number[] };

/**
 * Highest level first: ground wind (when the column has one) and the main pressure levels as evenly spaced
 * rows; every other model level sits between its two neighbours by log-pressure as a `minor` row.
 */
export function windRows(profile: AirLevel[], hasSurface: boolean): WindRow[] {
  const main = profile.filter((l, i) => (i === 0 && hasSurface) || WANTED.includes(l.p)).reverse();
  const rows: WindRow[] = [];
  profile.forEach((l, i) => {
    const ground = i === 0 && hasSurface, m = main.indexOf(l), metres = `${Math.round(l.z / 10) * 10} m`;
    if (ground) rows.push({ key: 'boden', title: 'Boden', height: '10 m über Grund', ws: l.ws, wd: l.wd, at: m + 0.5, p: l.p });
    else if (m >= 0) rows.push({ key: String(l.p), title: `${l.p} hPa`, height: `${metres} ü. M.`, ws: l.ws, wd: l.wd, at: m + 0.5, p: l.p });
    else {
      const below = main.findIndex(x => x.p > l.p), up = main[below - 1], down = main[below];
      if (!up || !down) return;
      rows.push({ key: String(l.p), title: `${l.p} hPa`, height: metres, ws: l.ws, wd: l.wd, at: below - 0.5 + Math.log(l.p / up.p) / Math.log(down.p / up.p), p: l.p, minor: true });
    }
  });
  return rows.sort((x, y) => x.at - y.at);
}

/**
 * Wind between the levels at place `at` (bands from the top). East and north components (km/h, where the air
 * moves to) are interpolated between the nearest levels with wind, so a turning wind never passes through a
 * false direction; a level without wind is skipped, beyond the outermost level its wind holds, none gives null.
 */
export function windBetween(rows: WindRow[], at: number): { e: number; n: number; speed: number } | null {
  let a: WindRow | null = null, b: WindRow | null = null;
  for (const r of rows) {
    if (r.ws === null || r.wd === null) continue;
    if (r.at <= at) a = r; else { b = r; break; }
  }
  const lo = a ?? b, hi = b ?? a;
  if (!lo || !hi) return null;
  const part = (r: WindRow) => ({ e: -Math.sin(r.wd! * Math.PI / 180) * r.ws!, n: -Math.cos(r.wd! * Math.PI / 180) * r.ws! });
  const f = hi.at > lo.at ? (at - lo.at) / (hi.at - lo.at) : 0, x = part(lo), y = part(hi);
  const e = x.e + (y.e - x.e) * f, n = x.n + (y.n - x.n) * f;
  return { e, n, speed: Math.hypot(e, n) };
}

/** The visible part of the column in bands from the top; zooming keeps the place `frac` (0 = top edge, 1 = bottom edge) still. */
export type WindWindow = { top: number; span: number };
export function zoomWindow(w: WindWindow, count: number, factor: number, frac: number): WindWindow {
  const span = Math.min(count, Math.max(count / MAX_ZOOM, w.span / factor)), f = Math.min(1, Math.max(0, frac));
  return { span, top: Math.min(count - span, Math.max(0, w.top + f * w.span - f * span)) };
}

/** Interpolated places between neighbouring levels that lie at least `room` bands apart inside the window (at most three per gap). */
export function windSteps(rows: WindRow[], w: WindWindow, room: number): { at: number; p: number }[] {
  const out: { at: number; p: number }[] = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    const a = rows[i]!, b = rows[i + 1]!, n = Math.min(3, Math.floor((b.at - a.at) / room) - 1);
    for (let j = 1; j <= n; j++) { const f = j / (n + 1), at = a.at + (b.at - a.at) * f; if (at > w.top && at < w.top + w.span) out.push({ at, p: a.p * Math.pow(b.p / a.p, f) }); }
  }
  return out;
}

/**
 * One air column seen from the south (north at the back, east to the right) with the ground at the bottom.
 * Particles fill the visible part of the column and drift in the true wind direction of their own height,
 * interpolated between all model levels; a new time only steers them. Zooming (wheel, pinch, buttons) stretches
 * only the height axis around the pointer: labels stay beside the column, the levels between the main rows get
 * their own labels and, with enough room, interpolated values marked «≈».
 */
export function WindLevels({ profile, hasSurface, controls = true }: { profile: AirLevel[]; hasSurface: boolean; controls?: boolean }) {
  const rows = useMemo(() => windRows(profile, hasSurface), [profile, hasSurface]);
  const count = useMemo(() => rows.filter(r => !r.minor).length, [rows]);
  const wrap = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), live = useRef(rows), still = useRef<(() => void) | null>(null);
  const [width, setWidth] = useState(0), [view, setView] = useState<WindWindow>({ top: 0, span: count });
  const win = view.span > count || view.span <= 0 ? { top: 0, span: count } : view, seen = useRef(win), touches = useRef(new Map<number, { x: number; y: number }>());
  live.current = rows; seen.current = win;
  const { W, ROW, PAD, CX, RX, RY, each, gap, big, small } = width > 0 && width < 560 ? NARROW : WIDE;
  const COL = count * ROW, HT = PAD + COL + 12, zoom = count / win.span, unit = COL / win.span, cy = (at: number) => PAD + (at - win.top) * unit;
  const geo = useRef({ W, PAD, COL, count }); geo.current = { W, PAD, COL, count };
  const zoomAt = (clientY: number | null, factor: number) => {
    const el = wrap.current; if (!el) return;
    const g = geo.current, box = el.getBoundingClientRect(), frac = clientY === null ? 0.5 : ((clientY - box.top) * g.W / box.width - g.PAD) / g.COL;
    setView(zoomWindow(seen.current, g.count, factor, frac));
  };
  const pan = (dy: number) => {
    const el = wrap.current; if (!el) return;
    const g = geo.current, w = seen.current, top = Math.min(g.count - w.span, Math.max(0, w.top - dy * g.W / el.getBoundingClientRect().width / g.COL * w.span));
    setView({ top, span: w.span });
  };
  const act = useRef({ zoomAt, pan }); act.current = { zoomAt, pan };
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    // fully zoomed out, the wheel scrolls the page on
    const wheel = (e: WheelEvent) => { if (e.deltaY > 0 && seen.current.span >= geo.current.count - 1e-6) return; e.preventDefault(); act.current.zoomAt(e.clientY, Math.exp(-e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1) * 0.0015)); };
    if (controls) el.addEventListener('wheel', wheel, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener('wheel', wheel); };
  }, [count, controls]);
  useEffect(() => {
    const cv = canvas.current; if (!cv || width <= 0 || !count) return;
    const k = width / W, dpr = Math.max(2, Math.min(3, window.devicePixelRatio || 1));
    cv.width = Math.round(width * dpr); cv.height = Math.round(HT * k * dpr);
    const ctx = cv.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr * k, 0, 0, dpr * k, 0, 0); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let seed = 1;
    const rnd = () => (reduced ? hash01(seed++ * 7 + 3) : Math.random());
    const spawn = (p: Particle) => {
      const w = seen.current;
      p.e = rnd() * 2 - 1; p.n = rnd() * 2 - 1; p.v = w.top + rnd() * w.span; p.s = 0; p.age = 0; p.max = 1.4 + rnd() * 2.6; p.acc = 0; p.he.length = 0; p.hn.length = 0;
    };
    const particles = Array.from({ length: count * each }, () => { const p: Particle = { e: 0, n: 0, v: 0, s: 0, age: 0, max: 0, acc: 0, he: [], hn: [] }; spawn(p); return p; });
    const advance = (dt: number) => {
      const view = seen.current;
      for (const p of particles) {
        if (!reduced && (p.v < view.top || p.v > view.top + view.span)) spawn(p);
        const w = windBetween(live.current, p.v);
        if (!w || w.speed < CALM) { p.he.length = 0; p.hn.length = 0; p.s = 0; continue; }
        p.s = w.speed; p.e += w.e / 70 * dt; p.n += w.n / 70 * dt; p.age += dt; p.acc += dt;
        if (Math.abs(p.e) > 1 || Math.abs(p.n) > 1 || p.age > p.max) { if (reduced) continue; spawn(p); continue; }
        if (p.acc < TICK) continue;
        p.acc = 0; p.he.push(p.e); p.hn.push(p.n);
        if (p.he.length > TRAIL) { p.he.shift(); p.hn.shift(); }
      }
    };
    const draw = () => {
      const view = seen.current;
      ctx.clearRect(0, 0, W, HT);
      ctx.save(); ctx.beginPath(); ctx.rect(CX - RX, PAD, RX * 2, COL); ctx.clip();
      for (const p of particles) {
        const m = p.he.length; if (m < 2) continue;
        const tone = speedRgb(p.s).map(c => Math.round(c + (255 - c) * 0.4)).join(','), y0 = PAD + (p.v - view.top) / view.span * COL;
        const fade = Math.max(0, Math.min(1, p.age / 0.3, (p.max - p.age) / 0.3));
        for (const [from, to, alpha, lw] of [[0, Math.floor(m / 2), 0.3, 1.2], [Math.floor(m / 2), m - 1, 0.85, 1.9]] as const) {
          if (to <= from) continue;
          ctx.beginPath();
          for (let j = from; j <= to; j++) { const px = CX + p.he[j]! * RX, py = y0 - p.hn[j]! * RY; if (j === from) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
          ctx.strokeStyle = `rgba(${tone},${alpha * fade})`; ctx.lineWidth = lw; ctx.stroke();
        }
      }
      ctx.restore();
    };
    if (reduced) {
      still.current = () => { seed = 1; for (const p of particles) { spawn(p); p.max = 99; } for (let n = 0; n < TRAIL; n++) advance(TICK); draw(); };
      still.current();
      return () => { still.current = null; };
    }
    let raf = 0, prev = performance.now();
    const tick = (now: number) => { advance(Math.min(0.05, Math.max(0, (now - prev) / 1000))); prev = now; draw(); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [width, count, HT, COL, W, ROW, PAD, CX, RX, RY, each]);
  useEffect(() => { still.current?.(); }, [rows, win.top, win.span]);
  if (!count) return <p role="status" className="text-sm text-muted-foreground">Für diese Stunde fehlen Winddaten.</p>;
  const tx = CX + RX + gap + 26, inside = (y: number) => y >= PAD + 6 && y <= PAD + COL - 6, detail = zoom >= DETAIL;
  const mains = rows.filter(r => !r.minor), near = (at: number) => Math.min(...mains.map(m => Math.abs(m.at - at))) * unit;
  const steps = windSteps(rows, win, 46 / unit);
  const arrow = (y: number, from: number | null, tone: string, size: number) => from !== null ? <g transform={`translate(${CX + RX + gap + 8},${y}) rotate(${from + 180}) scale(${size})`} stroke={tone} fill={tone} strokeWidth="2.4" strokeLinecap="round"><title>{`Der Wind weht nach ${compass(from + 180)}`}</title><line y1="10" y2="-6" /><path d="M0 -12 L5 -4 L-5 -4 Z" stroke="none" /></g> : <circle cx={CX + RX + gap + 8} cy={y} r={3 * size} fill="none" stroke="currentColor" strokeOpacity="0.5" />;
  const down = (e: React.PointerEvent<HTMLDivElement>) => { touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const t = touches.current, was = t.get(e.pointerId); if (!was) return;
    const others = [...t.entries()].filter(([id]) => id !== e.pointerId).map(([, v]) => v), other = others[0];
    if (other) zoomAt((e.clientY + other.y) / 2, Math.max(8, Math.hypot(e.clientX - other.x, e.clientY - other.y)) / Math.max(8, Math.hypot(was.x - other.x, was.y - other.y)));
    else pan(e.clientY - was.y);
    t.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const up = (e: React.PointerEvent<HTMLDivElement>) => { touches.current.delete(e.pointerId); };
  return <div>
    {controls ? <div className="mb-2 flex justify-end gap-1">
      <Button size="sm" variant="outline" aria-label="Diagramm vergrössern" onClick={() => zoomAt(null, 1.5)}>+</Button>
      <Button size="sm" variant="outline" aria-label="Diagramm verkleinern" onClick={() => zoomAt(null, 1 / 1.5)}>−</Button>
      <Button size="sm" variant="ghost" onClick={() => setView({ top: 0, span: count })}>Ansicht zurücksetzen</Button>
    </div> : null}
    <div ref={wrap} className={`relative w-full select-none ${zoom > 1.01 ? 'cursor-grab active:cursor-grabbing' : ''}`} style={controls ? { touchAction: 'none' } : undefined} data-testid="air-wind-levels" data-wind-zoom={zoom.toFixed(2)} onPointerDown={controls ? down : undefined} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
    <svg role="img" aria-label="Wind über das ganze Höhenprofil: Stärke und Himmelsrichtung je Höhe" viewBox={`0 0 ${W} ${HT}`} className="block w-full">
      <defs><linearGradient id="air-wind-column" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={cy(0)} y2={cy(count)}>
        {rows.map(row => <stop key={row.key} offset={row.at / count} stopColor={row.ws === null ? 'rgb(51,65,85)' : `rgb(${speedRgb(row.ws).join(',')})`} />)}
      </linearGradient></defs>
      <rect data-testid="air-wind-column" x={CX - RX} y={PAD} width={RX * 2} height={COL} rx="6" fill="url(#air-wind-column)" fillOpacity="0.2" stroke="currentColor" strokeOpacity="0.3" />
      <text x={CX - RX} y={PAD - 8} fontSize={small} fill="currentColor" opacity="0.75">W</text>
      <text x={CX + RX} y={PAD - 8} fontSize={small} fill="currentColor" opacity="0.75" textAnchor="end">O</text>
      <text x={CX} y={PAD - 8} fontSize={small} fill="currentColor" opacity="0.75" textAnchor="middle">Blick von Süden · Norden hinten</text>
      {mains.slice(1).map((_, i) => { const y = cy(i + 1); return y > PAD + 1 && y < PAD + COL - 1 ? <line key={i} x1={CX - RX} x2={CX + RX} y1={y} y2={y} stroke="currentColor" strokeOpacity="0.14" strokeDasharray="3 5" /> : null; })}
      {rows.map(row => {
        const y = cy(row.at); if (!inside(y)) return null;
        const moving = row.ws !== null && row.wd !== null, blowing = moving && row.ws! >= CALM, tone = moving ? `rgb(${speedRgb(row.ws!).join(',')})` : 'currentColor';
        if (row.minor) return <g key={row.key} data-wind-level={row.key} data-wind-minor>
          <line x1={CX - RX - 4} x2={CX - RX} y1={y} y2={y} stroke={tone} strokeWidth="1.5" strokeLinecap="round" opacity="0.8" />
          {detail && near(row.at) >= 26 ? <>
            <line x1={CX - RX} x2={CX + RX} y1={y} y2={y} stroke="currentColor" strokeOpacity="0.1" strokeDasharray="1 4" />
            <text x="4" y={y + 4} fontSize={small} fill="currentColor" opacity="0.9">{`${row.title} · ${row.height}`}</text>
            {arrow(y, blowing ? row.wd : null, tone, 0.7)}
            <text x={tx} y={y + 4} fontSize={small} fill="currentColor" opacity="0.9">{!moving ? 'kein Wert' : !blowing ? 'windstill' : `${Math.round(row.ws!)} km/h · ${compass(row.wd!)}`}</text>
          </> : null}
        </g>;
        return <g key={row.key} data-wind-level={row.key}>
          <line x1={CX - RX - 8} x2={CX - RX} y1={y} y2={y} stroke={tone} strokeWidth="3" strokeLinecap="round" />
          <text x="4" y={y - 2} fontSize={big} fontWeight="600" fill="currentColor">{row.title}</text>
          <text x="4" y={y + 14} fontSize={small} fill="currentColor" opacity="0.7">{row.height}</text>
          {arrow(y, blowing ? row.wd : null, tone, 1)}
          <text x={tx} y={y - 2} fontSize={big} fontWeight="600" fill="currentColor">{!moving ? 'kein Wert' : !blowing ? 'windstill' : `${Math.round(row.ws!)} km/h`}</text>
          {blowing ? <text x={tx} y={y + 14} fontSize={small} fill="currentColor" opacity="0.7">{`aus ${compass(row.wd!)} (${Math.round(row.wd!)}°)`}</text> : null}
        </g>;
      })}
      {steps.map(step => {
        const y = cy(step.at), w = windBetween(rows, step.at); if (!inside(y) || !w) return null;
        const blowing = w.speed >= CALM, from = (Math.atan2(-w.e, -w.n) * 180 / Math.PI + 360) % 360, tone = `rgb(${speedRgb(w.speed).join(',')})`;
        return <g key={step.at} data-wind-between opacity="0.6">
          <line x1={CX - RX - 3} x2={CX - RX} y1={y} y2={y} stroke={tone} strokeWidth="1.2" />
          <text x="4" y={y + 4} fontSize={small * 0.92} fontStyle="italic" fill="currentColor">{`≈ ${Math.round(step.p)} hPa`}</text>
          {arrow(y, blowing ? from : null, tone, 0.55)}
          <text x={tx} y={y + 4} fontSize={small * 0.92} fontStyle="italic" fill="currentColor">{blowing ? `≈ ${Math.round(w.speed)} km/h · ${compass(from)}` : 'windstill'}</text>
        </g>;
      })}
    </svg>
    <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />
  </div></div>;
}
