import { useEffect, useMemo, useRef, useState } from 'react';
import { compass, speedRgb, type AirLevel } from '@/lib/atmosphere';
import { hash01 } from '@/lib/snowcast-view';

const CALM = 2, TRAIL = 18, TICK = 0.03;
/** Wide and phone geometry in drawing units; the phone one keeps the labels readable. */
const WIDE = { W: 960, ROW: 64, PAD: 34, CX: 430, RX: 250, RY: 21, each: 30, gap: 34, big: 15, small: 12 }, NARROW = { W: 470, ROW: 60, PAD: 30, CX: 222, RX: 112, RY: 15, each: 16, gap: 12, big: 14, small: 11 };
const WANTED = [925, 850, 700, 600, 500, 400, 300, 200];
type Row = { key: string; title: string; height: string; ws: number | null; wd: number | null };
type Particle = { e: number; n: number; age: number; max: number; acc: number; he: number[]; hn: number[] };

/** Highest level first: ground wind (when the column has one) and the main pressure levels above it. */
export function windRows(profile: AirLevel[], hasSurface: boolean): Row[] {
  const rows: Row[] = [];
  profile.forEach((l, i) => {
    if (i === 0 && hasSurface) rows.push({ key: 'boden', title: 'Boden', height: '10 m über Grund', ws: l.ws, wd: l.wd });
    else if (WANTED.includes(l.p)) rows.push({ key: String(l.p), title: `${l.p} hPa`, height: `${Math.round(l.z / 10) * 10} m ü. M.`, ws: l.ws, wd: l.wd });
  });
  return rows.reverse();
}

/**
 * Each level is a flat disc seen from the south: north at the back, east to the right. Particles cross it in the
 * true wind direction at a pace proportional to the wind speed; a new time only steers them.
 */
export function WindLevels({ profile, hasSurface }: { profile: AirLevel[]; hasSurface: boolean }) {
  const rows = useMemo(() => windRows(profile, hasSurface), [profile, hasSurface]);
  const wrap = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), live = useRef(rows), still = useRef<(() => void) | null>(null);
  const [width, setWidth] = useState(0);
  live.current = rows;
  const { W, ROW, PAD, CX, RX, RY, each, gap, big, small } = width > 0 && width < 560 ? NARROW : WIDE;
  const count = rows.length, HT = PAD + count * ROW + 10, cy = (i: number) => PAD + i * ROW + ROW / 2;
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const cv = canvas.current; if (!cv || width <= 0 || !count) return;
    const k = width / W, dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(width * dpr); cv.height = Math.round(HT * k * dpr);
    const ctx = cv.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr * k, 0, 0, dpr * k, 0, 0); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let seed = 1;
    const rnd = () => (reduced ? hash01(seed++ * 7 + 3) : Math.random());
    const spawn = (p: Particle) => {
      const r = Math.sqrt(rnd()) * 0.96, a = rnd() * Math.PI * 2;
      p.e = r * Math.cos(a); p.n = r * Math.sin(a); p.age = 0; p.max = 1.2 + rnd() * 2.4; p.acc = 0; p.he.length = 0; p.hn.length = 0;
    };
    const particles = Array.from({ length: count }, () => Array.from({ length: each }, () => { const p: Particle = { e: 0, n: 0, age: 0, max: 0, acc: 0, he: [], hn: [] }; spawn(p); return p; }));
    const advance = (dt: number) => {
      particles.forEach((set, i) => {
        const row = live.current[i]; if (!row || row.ws === null || row.wd === null || row.ws < CALM) { for (const p of set) { p.he.length = 0; p.hn.length = 0; } return; }
        const a = row.wd * Math.PI / 180, pace = row.ws / 70, de = -Math.sin(a) * pace * dt, dn = -Math.cos(a) * pace * dt;
        for (const p of set) {
          p.e += de; p.n += dn; p.age += dt; p.acc += dt;
          if (p.e * p.e + p.n * p.n > 1 || p.age > p.max) { if (reduced) continue; spawn(p); continue; }
          if (p.acc < TICK) continue;
          p.acc = 0; p.he.push(p.e); p.hn.push(p.n);
          if (p.he.length > TRAIL) { p.he.shift(); p.hn.shift(); }
        }
      });
    };
    const draw = () => {
      ctx.clearRect(0, 0, W, HT);
      particles.forEach((set, i) => {
        const row = live.current[i]; if (!row || row.ws === null) return;
        const tone = speedRgb(row.ws).map(c => Math.round(c + (255 - c) * 0.35)).join(','), y0 = cy(i);
        for (const p of set) {
          const m = p.he.length; if (m < 2) continue;
          const fade = Math.min(1, p.age / 0.3, (p.max - p.age) / 0.3);
          for (const [from, to, alpha, lw] of [[0, Math.floor(m / 2), 0.3, 1.2], [Math.floor(m / 2), m - 1, 0.85, 1.9]] as const) {
            if (to <= from) continue;
            ctx.beginPath();
            for (let j = from; j <= to; j++) { const px = CX + p.he[j]! * RX, py = y0 - p.hn[j]! * RY; if (j === from) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
            ctx.strokeStyle = `rgba(${tone},${alpha * Math.max(0, fade)})`; ctx.lineWidth = lw; ctx.stroke();
          }
        }
      });
    };
    if (reduced) {
      still.current = () => { seed = 1; for (const set of particles) for (const p of set) { spawn(p); p.max = 99; } for (let n = 0; n < TRAIL; n++) advance(TICK); draw(); };
      still.current();
      return () => { still.current = null; };
    }
    let raf = 0, prev = performance.now();
    const tick = (now: number) => { advance(Math.min(0.05, Math.max(0, (now - prev) / 1000))); prev = now; draw(); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [width, count, HT, W, ROW, PAD, CX, RX, RY, each]);
  useEffect(() => { still.current?.(); }, [rows]);
  if (!count) return <p role="status" className="text-sm text-muted-foreground">Für diese Stunde fehlen Winddaten.</p>;
  return <div ref={wrap} className="relative w-full" data-testid="air-wind-levels">
    <svg role="img" aria-label="Wind auf den Höhenebenen: Stärke und Himmelsrichtung je Ebene" viewBox={`0 0 ${W} ${HT}`} className="block w-full">
      {(['N', 'S', 'W', 'O'] as const).map(d => <text key={d} fontSize={small} fill="currentColor" opacity="0.75" textAnchor="middle" x={d === 'W' ? CX - RX - 8 : d === 'O' ? CX + RX + 8 : CX} y={d === 'N' ? cy(0) - RY - 6 : d === 'S' ? cy(0) + RY + 14 : cy(0) + 4}>{d}</text>)}
      {rows.map((row, i) => {
        const moving = row.ws !== null && row.wd !== null, tone = moving ? `rgb(${speedRgb(row.ws!).join(',')})` : 'currentColor';
        return <g key={row.key} data-wind-level={row.key}>
          <ellipse cx={CX} cy={cy(i)} rx={RX} ry={RY} fill={tone} fillOpacity="0.16" stroke="currentColor" strokeOpacity="0.3" />
          <text x="4" y={cy(i) - 2} fontSize={big} fontWeight="600" fill="currentColor">{row.title}</text>
          <text x="4" y={cy(i) + 14} fontSize={small} fill="currentColor" opacity="0.7">{row.height}</text>
          <rect x={CX + RX + gap} y={cy(i) - 13} width="6" height="26" rx="2" fill={tone} />
          <text x={CX + RX + gap + 12} y={cy(i) - 2} fontSize={big} fontWeight="600" fill="currentColor">{!moving ? 'kein Wind im Modell' : row.ws! < CALM ? 'windstill' : `${Math.round(row.ws!)} km/h`}</text>
          {moving && row.ws! >= CALM ? <text x={CX + RX + gap + 12} y={cy(i) + 14} fontSize={small} fill="currentColor" opacity="0.7">{`aus ${compass(row.wd!)} (${Math.round(row.wd!)}°)`}</text> : null}
        </g>;
      })}
    </svg>
    <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />
  </div>;
}
