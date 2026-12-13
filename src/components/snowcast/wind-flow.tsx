import { useEffect, useRef } from "react";
import { flowStep, hash01, tempRgb } from "@/lib/snowcast-view";

/** Raster über die Grafikfläche: Zeile 0 = Oberkante, Spalte 0 = Streckenanfang. */
export type FlowField = {
  nx: number; ny: number;
  /** Wind entlang der Strecke in km/h (+ = nach rechts); NaN ohne Daten. */
  along: Float32Array;
  /** Lokale Lufttemperatur in °C, unabhängig von der Schneefallgrenze; NaN ohne Daten. */
  temperature: Float32Array;
  /** Geländeoberkante je Spalte in px ab Oberkante und ihre geglättete Neigung (px/px). */
  groundY: Float32Array; slope: Float32Array;
  /** Höhenmeter je Bildschirm-px. */
  mPerPx: number;
};

const TRAIL = 26, TICK = 0.04, CALM = 1.5;
// Schweif von hinten nach vorn: Abstand zum Kopf, Deckkraft, Strichstärke
const BANDS = [[18, 99, 0.05, 0.65], [10, 18, 0.1, 0.75], [5, 10, 0.2, 0.9], [0, 5, 0.36, 1.05]] as const;
type Particle = { x: number; y: number; u: number; temperature: number; age: number; max: number; dying: boolean; acc: number; hx: number[]; hy: number[] };

export function sampleFlow(f: FlowField, x: number, y: number, w: number, h: number) {
  const gx = Math.max(0, Math.min(1, x / w)) * (f.nx - 1), gy = Math.max(0, Math.min(1, y / h)) * (f.ny - 1);
  const i0 = Math.floor(gx), i1 = Math.min(f.nx - 1, i0 + 1), j0 = Math.floor(gy), j1 = Math.min(f.ny - 1, j0 + 1), fx = gx - i0, fy = gy - j0;
  const interpolate = (values: Float32Array) => {
    const v = (i: number, j: number) => values[j * f.nx + i] ?? NaN;
    const mix = (a: number, b: number, t: number) => t === 0 ? a : t === 1 ? b : a + (b - a) * t;
    return mix(mix(v(i0, j0), v(i1, j0), fx), mix(v(i0, j1), v(i1, j1), fx), fy);
  };
  const g0 = f.groundY[i0] ?? h, g1 = f.groundY[i1] ?? h, s0 = f.slope[i0] ?? 0, s1 = f.slope[i1] ?? 0;
  return { along: interpolate(f.along), ground: g0 + (g1 - g0) * fx, slope: s0 + (s1 - s0) * fx, temperature: interpolate(f.temperature) };
}

/**
 * Windteilchen wie auf der Windkarte: Sie behalten ihren Ort und folgen jedem Bild dem aktuellen Feld,
 * damit ein Zeitwechsel sie nur umlenkt und nie zurückspringen lässt.
 */
export function WindFlow({ field, left, top, width, height }: { field: FlowField; left: number; top: number; width: number; height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null), live = useRef(field), still = useRef<(() => void) | null>(null);
  live.current = field;
  useEffect(() => {
    const cv = canvas.current; if (!cv || width <= 0 || height <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(width * dpr); cv.height = Math.round(height * dpr);
    const ctx = cv.getContext("2d"); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.lineCap = "round"; ctx.lineJoin = "round";
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const count = Math.max(25, Math.min(220, Math.round((width * height) / 1900)));
    let seed = 1;
    const rnd = () => (reduced ? hash01(seed++ * 7 + 3) : Math.random());
    const spawn = (p: Particle) => {
      p.hx.length = 0; p.hy.length = 0; p.dying = false; p.age = 0; p.acc = 0; p.max = 4 + rnd() * 4;
      for (let k = 0; k < 4; k++) {
        p.x = rnd() * width; p.y = rnd() * height;
        const s = sampleFlow(live.current, p.x, p.y, width, height);
        if (p.y < s.ground - 6 && Number.isFinite(s.along)) { p.u = s.along; p.temperature = s.temperature; return; }
      }
      p.u = 0; p.dying = true;
    };
    const particles = Array.from({ length: count }, () => { const p: Particle = { x: 0, y: 0, u: 0, temperature: NaN, age: 0, max: 0, dying: false, acc: 0, hx: [], hy: [] }; spawn(p); return p; });
    const advance = (dt: number) => {
      const f = live.current, turn = 1 - Math.exp(-dt * 6);
      for (const p of particles) {
        if (!p.dying) {
          const s = sampleFlow(f, p.x, p.y, width, height);
          p.age += dt;
          if (!Number.isFinite(s.along) || p.y >= s.ground - 2 || p.x < 0 || p.x > width || p.y < 0 || p.age > p.max) p.dying = true;
          else {
            p.u += (s.along - p.u) * turn;
            p.temperature = Number.isFinite(p.temperature) && Number.isFinite(s.temperature) ? p.temperature + (s.temperature - p.temperature) * turn : s.temperature;
            if (Math.abs(p.u) < CALM && p.age > 0.4) p.dying = true;
            const { dx, dy } = flowStep(p.u, s.slope, (s.ground - p.y) * f.mPerPx, dt);
            p.x += dx; p.y += dy;
          }
        }
        p.acc += dt;
        if (p.acc < TICK) continue;
        p.acc = 0;
        if (p.dying) { p.hx.shift(); p.hy.shift(); if (!p.hx.length && !reduced) spawn(p); }
        else { p.hx.push(p.x); p.hy.push(p.y); if (p.hx.length > TRAIL) { p.hx.shift(); p.hy.shift(); } }
      }
    };
    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        if (!Number.isFinite(p.temperature)) continue;
        const tone = tempRgb(p.temperature).join(",");
        for (const [d0, d1, alpha, lw] of BANDS) {
          const m = p.hx.length + (p.dying ? 0 : 1), from = m - 1 - d0, to = Math.max(0, m - 1 - d1);
          if (m < 2 || from <= to) continue;
          ctx.beginPath();
          for (let j = from; j >= to; j--) {
            const px = j < p.hx.length ? p.hx[j]! : p.x, py = j < p.hy.length ? p.hy[j]! : p.y;
            if (j === from) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.strokeStyle = `rgba(${tone},${alpha})`; ctx.lineWidth = lw; ctx.stroke();
        }
      }
    };
    if (reduced) {
      // Standbild: kurze feste Stromlinien, die nur dem Zeitwechsel folgen
      still.current = () => { seed = 1; for (const p of particles) spawn(p); for (let k = 0; k < TRAIL; k++) advance(TICK); draw(); };
      still.current();
      return () => { still.current = null; };
    }
    let raf = 0, prev = performance.now();
    const tick = (now: number) => {
      advance(Math.min(0.05, Math.max(0, (now - prev) / 1000))); prev = now;
      draw();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [width, height]);
  useEffect(() => { still.current?.(); }, [field]);
  return <canvas ref={canvas} data-testid="snowcast-wind" className="pointer-events-none absolute" style={{ left, top, width, height }} aria-hidden />;
}
