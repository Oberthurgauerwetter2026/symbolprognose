import { useEffect, useMemo, useRef, useState } from 'react';
import { compass, speedRgb, type AirLevel } from '@/lib/atmosphere';
import { hash01 } from '@/lib/snowcast-view';
import { Zoom } from './atmosphere-charts';

const CALM = 2, TRAIL = 18, TICK = 0.03;
/** Wide and phone geometry in drawing units; the phone one keeps the labels readable. */
const WIDE = { W: 960, ROW: 64, PAD: 34, CX: 430, RX: 250, RY: 20, each: 34, gap: 30, big: 15, small: 12 }, NARROW = { W: 470, ROW: 60, PAD: 30, CX: 212, RX: 106, RY: 15, each: 18, gap: 10, big: 14, small: 11 };
const WANTED = [925, 850, 700, 600, 500, 400, 300, 200];
export type WindRow = { key: string; title: string; height: string; ws: number | null; wd: number | null };
type Particle = { e: number; n: number; v: number; s: number; age: number; max: number; acc: number; he: number[]; hn: number[] };

/** Highest level first: ground wind (when the column has one) and the main pressure levels above it. */
export function windRows(profile: AirLevel[], hasSurface: boolean): WindRow[] {
  const rows: WindRow[] = [];
  profile.forEach((l, i) => {
    if (i === 0 && hasSurface) rows.push({ key: 'boden', title: 'Boden', height: '10 m über Grund', ws: l.ws, wd: l.wd });
    else if (WANTED.includes(l.p)) rows.push({ key: String(l.p), title: `${l.p} hPa`, height: `${Math.round(l.z / 10) * 10} m ü. M.`, ws: l.ws, wd: l.wd });
  });
  return rows.reverse();
}

/**
 * Wind between the levels: `at` counts bands from the top (0.5 = centre of the first row). East and north
 * components (km/h, where the air moves to) are interpolated, so a turning wind never passes through a false
 * direction; a level without wind takes its neighbour's, none at all gives null.
 */
export function windBetween(rows: WindRow[], at: number): { e: number; n: number; speed: number } | null {
  if (!rows.length) return null;
  const c = Math.min(rows.length - 1, Math.max(0, at - 0.5)), i = Math.min(rows.length - 1, Math.floor(c)), f = c - i;
  const part = (r: WindRow | undefined) => r && r.ws !== null && r.wd !== null ? { e: -Math.sin(r.wd * Math.PI / 180) * r.ws, n: -Math.cos(r.wd * Math.PI / 180) * r.ws } : null;
  const a = part(rows[i]), b = part(rows[i + 1]) ?? a, lo = a ?? b;
  if (!lo || !b) return null;
  const e = lo.e + (b.e - lo.e) * f, n = lo.n + (b.n - lo.n) * f;
  return { e, n, speed: Math.hypot(e, n) };
}

/**
 * One air column seen from the south (north at the back, east to the right) with the ground at the bottom.
 * Particles fill the whole column and drift in the true wind direction of their own height, interpolated
 * between the levels; a new time only steers them.
 */
export function WindLevels({ profile, hasSurface }: { profile: AirLevel[]; hasSurface: boolean }) {
  const rows = useMemo(() => windRows(profile, hasSurface), [profile, hasSurface]);
  const wrap = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), live = useRef(rows), still = useRef<(() => void) | null>(null);
  const [width, setWidth] = useState(0);
  live.current = rows;
  const { W, ROW, PAD, CX, RX, RY, each, gap, big, small } = width > 0 && width < 560 ? NARROW : WIDE;
  const count = rows.length, COL = count * ROW, HT = PAD + COL + 12, cy = (i: number) => PAD + i * ROW + ROW / 2;
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const cv = canvas.current; if (!cv || width <= 0 || !count) return;
    const k = width / W, dpr = Math.max(2, Math.min(3, window.devicePixelRatio || 1)); // drawn at least double so the zoomed column stays sharp
    cv.width = Math.round(width * dpr); cv.height = Math.round(HT * k * dpr);
    const ctx = cv.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr * k, 0, 0, dpr * k, 0, 0); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let seed = 1;
    const rnd = () => (reduced ? hash01(seed++ * 7 + 3) : Math.random());
    const spawn = (p: Particle) => {
      p.e = rnd() * 2 - 1; p.n = rnd() * 2 - 1; p.v = rnd() * count; p.s = 0; p.age = 0; p.max = 1.4 + rnd() * 2.6; p.acc = 0; p.he.length = 0; p.hn.length = 0;
    };
    const particles = Array.from({ length: count * each }, () => { const p: Particle = { e: 0, n: 0, v: 0, s: 0, age: 0, max: 0, acc: 0, he: [], hn: [] }; spawn(p); return p; });
    const advance = (dt: number) => {
      for (const p of particles) {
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
      ctx.clearRect(0, 0, W, HT);
      ctx.save(); ctx.beginPath(); ctx.rect(CX - RX, PAD, RX * 2, COL); ctx.clip();
      for (const p of particles) {
        const m = p.he.length; if (m < 2) continue;
        const tone = speedRgb(p.s).map(c => Math.round(c + (255 - c) * 0.4)).join(','), y0 = PAD + p.v * ROW;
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
  useEffect(() => { still.current?.(); }, [rows]);
  if (!count) return <p role="status" className="text-sm text-muted-foreground">Für diese Stunde fehlen Winddaten.</p>;
  const tx = CX + RX + gap + 26;
  return <Zoom><div ref={wrap} className="relative w-full" data-testid="air-wind-levels">
    <svg role="img" aria-label="Wind über das ganze Höhenprofil: Stärke und Himmelsrichtung je Höhe" viewBox={`0 0 ${W} ${HT}`} className="block w-full">
      <defs><linearGradient id="air-wind-column" x1="0" x2="0" y1="0" y2="1">
        {rows.map((row, i) => <stop key={row.key} offset={(i + 0.5) / count} stopColor={row.ws === null ? 'rgb(51,65,85)' : `rgb(${speedRgb(row.ws).join(',')})`} />)}
      </linearGradient></defs>
      <rect data-testid="air-wind-column" x={CX - RX} y={PAD} width={RX * 2} height={COL} rx="6" fill="url(#air-wind-column)" fillOpacity="0.2" stroke="currentColor" strokeOpacity="0.3" />
      <text x={CX - RX} y={PAD - 8} fontSize={small} fill="currentColor" opacity="0.75">W</text>
      <text x={CX + RX} y={PAD - 8} fontSize={small} fill="currentColor" opacity="0.75" textAnchor="end">O</text>
      <text x={CX} y={PAD - 8} fontSize={small} fill="currentColor" opacity="0.75" textAnchor="middle">Blick von Süden · Norden hinten</text>
      {rows.map((row, i) => {
        const moving = row.ws !== null && row.wd !== null, blowing = moving && row.ws! >= CALM, tone = moving ? `rgb(${speedRgb(row.ws!).join(',')})` : 'currentColor';
        return <g key={row.key} data-wind-level={row.key}>
          {i > 0 ? <line x1={CX - RX} x2={CX + RX} y1={PAD + i * ROW} y2={PAD + i * ROW} stroke="currentColor" strokeOpacity="0.14" strokeDasharray="3 5" /> : null}
          <line x1={CX - RX - 8} x2={CX - RX} y1={cy(i)} y2={cy(i)} stroke={tone} strokeWidth="3" strokeLinecap="round" />
          <text x="4" y={cy(i) - 2} fontSize={big} fontWeight="600" fill="currentColor">{row.title}</text>
          <text x="4" y={cy(i) + 14} fontSize={small} fill="currentColor" opacity="0.7">{row.height}</text>
          {blowing ? <g transform={`translate(${CX + RX + gap + 8},${cy(i)}) rotate(${row.wd! + 180})`} stroke={tone} fill={tone} strokeWidth="2.4" strokeLinecap="round"><title>{`Der Wind weht nach ${compass(row.wd! + 180)}`}</title><line y1="10" y2="-6" /><path d="M0 -12 L5 -4 L-5 -4 Z" stroke="none" /></g> : <circle cx={CX + RX + gap + 8} cy={cy(i)} r="3" fill="none" stroke="currentColor" strokeOpacity="0.5" />}
          <text x={tx} y={cy(i) - 2} fontSize={big} fontWeight="600" fill="currentColor">{!moving ? 'kein Wert' : !blowing ? 'windstill' : `${Math.round(row.ws!)} km/h`}</text>
          {blowing ? <text x={tx} y={cy(i) + 14} fontSize={small} fill="currentColor" opacity="0.7">{`aus ${compass(row.wd!)} (${Math.round(row.wd!)}°)`}</text> : null}
        </g>;
      })}
    </svg>
    <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />
  </div></Zoom>;
}
