import { useId, useMemo } from 'react';
import { airTempRgb, humidityRgb, speedRgb, thetaRgb } from '@/lib/atmosphere';
import { cloudEdges, shadeClouds, thinAtHeight, type EdgeLine } from '@/lib/atmosphere-cloud';
import { bandTone, contourSegments, fieldAt, smoothFieldAt } from '@/lib/atmosphere-contours';
import type { FogLayer } from '@/lib/atmosphere-contours';

/** Fine colour steps for temperature/θe/wind, and a smooth continuous ramp for humidity. */
export const TEMP_TONE = bandTone(airTempRgb, 1), THETA_TONE = bandTone(thetaRgb, 3), WIND_TONE = bandTone(speedRgb, 5), HUM_TONE = (v: number) => humidityRgb(Math.max(0, Math.min(100, v)));
/** Thin diagonal hatching where the value is below `limit` (chart units). */
export const hatchTone = (limit: number) => (v: number, x: number, y: number) => v < limit && (x + y) % 7 < 1.1 ? HATCH : null;
const HATCH = [15, 23, 42, 125] as const;
const lerp = (pos: number[], f: number) => { const i = Math.max(0, Math.min(pos.length - 2, Math.floor(f))); return pos[i]! + (pos[i + 1]! - pos[i]!) * (f - i); };

const minus = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v)}`;
type Field = { xs: number[]; ys: number[]; grid: (number | null)[][] };
/** Contour lines of a time-height field with labels; `xs`/`ys` are the pixel positions of the grid columns and rows. Lines every `step`, or only at `levels`; `bold` lines (default: zero) are drawn strong in `boldTone`, `halo` gives thin lines a light core on a dark edge for fields with dark and bright colours. */
export function IsoLines({ xs, ys, grid, step, labelStep, size, levels, bold = v => v === 0, boldTone = '#f8fafc', halo = false, suffix = '', nudge = 0, dash }: Field & { dash?: string; step: number; labelStep: number; size: number; levels?: number[]; bold?: (v: number) => boolean; boldTone?: string; halo?: boolean; suffix?: string; nudge?: number }) {
  const flat = grid.flat().filter((v): v is number => v !== null);
  if (!flat.length || xs.length < 2 || ys.length < 2) return null;
  const lo = Math.ceil(Math.min(...flat) / step), hi = Math.floor(Math.max(...flat) / step);
  const at = lerp;
  const x0 = xs[0]!, width = xs.at(-1)! - x0, every = Math.max(1, Math.round(labelStep / step));
  const lines = levels ? levels.map((v, k) => ({ v, labelled: true, shift: k + nudge })) : Array.from({ length: Math.max(0, hi - lo + 1) }, (_, k) => ({ v: (lo + k) * step, labelled: (lo + k) % every === 0, shift: (lo + k) / every }));
  return <g data-testid="air-isolines">{lines.map(({ v, labelled, shift }) => {
    const segs = contourSegments(grid, v).map(([a, b, c, d]) => [at(xs, a), at(ys, b), at(xs, c), at(ys, d)] as const);
    if (!segs.length) return null;
    const d = segs.map(s => `M${s[0].toFixed(1)},${s[1].toFixed(1)}L${s[2].toFixed(1)},${s[3].toFixed(1)}`).join('');
    const labels = labelled ? [0.2, 0.5, 0.8].flatMap(f => {
      const tx = x0 + width * (f + (((shift % 3) + 3) % 3 - 1) * 0.06);
      return segs.filter(s => Math.min(s[0], s[2]) <= tx && tx < Math.max(s[0], s[2])).map(s => [tx, s[1] + (s[3] - s[1]) * (tx - s[0]) / (s[2] - s[0])] as const);
    }) : [];
    return <g key={v} data-iso={v}>
      {bold(v) ? <><path d={d} fill="none" stroke="#0f172a" strokeWidth="4" strokeLinecap="round" opacity="0.55" /><path d={d} fill="none" stroke={boldTone} strokeWidth="2.2" strokeLinecap="round" /></>
        : halo ? <><path d={d} fill="none" stroke="#0f172a" strokeWidth={labelled ? 2.6 : 2} strokeLinecap="round" strokeDasharray={dash} opacity="0.5" /><path d={d} fill="none" stroke="#f8fafc" strokeWidth={labelled ? 1.1 : 0.7} strokeLinecap="round" strokeDasharray={dash} opacity={labelled ? 0.95 : 0.7} /></>
        : <path d={d} fill="none" stroke="#0f172a" strokeWidth={labelled ? 1.1 : 0.7} opacity={labelled ? 0.7 : 0.4} />}
      {labels.map(([lx, ly], i) => <text key={i} x={lx} y={ly + size * 0.35} textAnchor="middle" fontSize={size} fontWeight="600" fill="white" stroke="#0f172a" strokeWidth={size * 0.28} paintOrder="stroke">{`${minus(Math.round(v * 10) / 10)}${suffix}`}</text>)}
    </g>;
  })}</g>;
}

/** Fractional grid index of every pixel across [from, to] inside `pos` (rising or falling). */
const indices = (pos: number[], count: number, from = pos[0]!, to = pos.at(-1)!) => {
  const rising = pos.at(-1)! >= pos[0]!, out = new Float32Array(count);
  for (let n = 0, i = 0; n < count; n++) {
    const at = from + (to - from) * (n + 0.5) / count;
    while (i < pos.length - 2 && (rising ? pos[i + 1]! < at : pos[i + 1]! > at)) i++;
    out[n] = i + (at - pos[i]!) / (pos[i + 1]! - pos[i]!);
  }
  return out;
};
type Tone = (v: number, x: number, y: number) => readonly number[] | null;
/** Colour field of a grid as one sharp bitmap: drawn during render so the field moves in the same frame as its lines. `clipX` restricts rendering to the visible zoomed window; `smooth` softens transitions for humidity/clouds. */
export function FieldImage({ xs, ys, grid, tone, opacity = 1, scale = 2, clipX, smooth = false }: Field & { tone: Tone; opacity?: number; /** Bitmap pixels per chart unit. */ scale?: number; clipX?: [number, number]; smooth?: boolean }) {
  const gx0 = xs[0] ?? 0, gx1 = xs.at(-1) ?? 0, x0 = clipX ? Math.max(gx0, clipX[0]) : gx0, x1 = clipX ? Math.min(gx1, clipX[1]) : gx1;
  const ya = ys[0] ?? 0, yb = ys.at(-1) ?? 0, top = Math.min(ya, yb), width = x1 - x0, height = Math.abs(yb - ya);
  const href = useMemo(() => {
    if (typeof document === 'undefined' || xs.length < 2 || ys.length < 2 || width <= 0 || height <= 0) return null;
    const budget = scale <= 0.8 ? 180000 : 1000000;
    const sampling = Math.min(scale, Math.sqrt(budget / (width * height)));
    const w = Math.round(width * sampling), h = Math.round(height * sampling), cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d'); if (!ctx) return null;
    const img = ctx.createImageData(w, h), cols = indices(xs, w, x0, x1), rows = indices(ya < yb ? ys : [...ys].reverse(), h), last = ys.length - 1;
    const sample = smooth ? smoothFieldAt : fieldAt;
    for (let py = 0; py < h; py++) {
      const fr = ya < yb ? rows[py]! : last - rows[py]!;
      for (let px = 0; px < w; px++) {
        const v = sample(grid, cols[px]!, fr); if (v === null) continue;
        const c = tone(v, px / sampling, py / sampling); if (!c) continue;
        const o = (py * w + px) * 4;
        img.data[o] = c[0]!; img.data[o + 1] = c[1]!; img.data[o + 2] = c[2]!; img.data[o + 3] = c[3] ?? 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return cv.toDataURL();
  }, [grid, xs, ys, tone, scale, x0, x1, width, height, ya, yb, smooth]);
  return href ? <image data-testid="air-field" href={href} x={x0} y={top} width={width} height={height} preserveAspectRatio="none" opacity={opacity} /> : null;
}

/**
 * Model cloud as lit, translucent bodies (see `shadeClouds`): opacity follows cover, light from the upper left gives depth,
 * and tops and bases at 4/8 are drawn as lines. `zs` is the height in m of every grid row, rows rising.
 */
export function CloudLayer({ xs, ys, grid, zs, scale = 1.5, clipX }: Field & { zs: number[]; scale?: number; clipX?: [number, number] }) {
  const gx0 = xs[0] ?? 0, gx1 = xs.at(-1) ?? 0, x0 = clipX ? Math.max(gx0, clipX[0]) : gx0, x1 = clipX ? Math.min(gx1, clipX[1]) : gx1;
  const ya = ys[0] ?? 0, yb = ys.at(-1) ?? 0, top = Math.min(ya, yb), width = x1 - x0, height = Math.abs(yb - ya);
  const href = useMemo(() => {
    if (typeof document === 'undefined' || xs.length < 2 || ys.length < 2 || width <= 0 || height <= 0) return null;
    // Cloud edges stay crisp even in the small overview tiles.
    const sampling = Math.min(Math.max(1, scale), Math.sqrt(1000000 / (width * height)));
    const w = Math.round(width * sampling), h = Math.round(height * sampling), cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d'); if (!ctx) return null;
    const cols = indices(xs, w, x0, x1), rows = indices(ya < yb ? ys : [...ys].reverse(), h), last = ys.length - 1;
    const cover = new Float32Array(w * h).fill(Number.NaN), thin = new Float32Array(h);
    for (let py = 0; py < h; py++) {
      const fr = ya < yb ? rows[py]! : last - rows[py]!;
      thin[py] = thinAtHeight(lerp(zs, fr));
      for (let px = 0; px < w; px++) { const v = fieldAt(grid, cols[px]!, fr); if (v !== null) cover[py * w + px] = v; }
    }
    ctx.putImageData(new ImageData(shadeClouds(cover, thin, w, h, 0.14 * h), w, h), 0, 0);
    return cv.toDataURL();
  }, [grid, zs, xs, ys, scale, x0, x1, width, height, ya, yb]);
  const edges = useMemo(() => cloudEdges(grid, xs, ys), [grid, xs, ys]);
  const path = (lines: EdgeLine[]) => lines.map(([a, b, c, d]) => `M${a.toFixed(1)},${b.toFixed(1)}L${c.toFixed(1)},${d.toFixed(1)}`).join('');
  return <g data-testid="air-cloud-field">
    {href ? <image data-testid="air-cloud-volume" href={href} x={x0} y={top} width={width} height={height} preserveAspectRatio="none" /> : null}
    {([['top', edges.top, '#ffffff'], ['base', edges.base, '#a5c8f5']] as const).map(([kind, lines, stroke]) => lines.length ? <g key={kind} data-cloud-edge={kind} fill="none" strokeLinecap="round">
      <title>{kind === 'top' ? 'Wolkenobergrenze (4/8)' : 'Wolkenuntergrenze (4/8)'}</title>
      <path d={path(lines)} stroke="#0f172a" strokeWidth="3.4" opacity="0.55" />
      <path d={path(lines)} stroke={stroke} strokeWidth="1.5" />
    </g> : null)}
  </g>;
}

/** Separate model cloud base/top. Gaps stay gaps; no closed top is drawn when the profile ends wet. */
export function FogBounds({ xs, layers, y }: { xs: number[]; layers: (FogLayer[] | null)[]; y: (z: number) => number }) {
  return <g data-testid="air-fog-bounds" pointerEvents="none">{layers.flatMap((column, i) => (column ?? []).flatMap((l, k) => {
    const next = layers[i + 1]?.[k], joined = next && Math.max(l.base, next.base) <= Math.min(l.top, next.top);
    return (['base', 'top'] as const).map(edge => {
      if (edge === 'top' && l.openTop) return null;
      const xx = xs[i]!, yy = y(l[edge]), stroke = edge === 'base' ? '#67e8f9' : '#ffffff';
      const d = joined && !(edge === 'top' && next.openTop) ? `M${xx},${yy}L${xs[i + 1]},${y(next[edge])}` : `M${xx - 2},${yy}L${xx + 2},${yy}`;
      return <g key={`${i}-${k}-${edge}`} data-fog-edge={edge}><title>{edge === 'base' ? 'Nebeluntergrenze' : 'Nebelobergrenze'} · Modellabschätzung</title><path d={d} fill="none" stroke="#0f172a" strokeWidth="4" opacity="0.7" /><path d={d} fill="none" stroke={stroke} strokeWidth="2" strokeDasharray={edge === 'base' ? '5 3' : '9 3'} strokeLinecap="round" /></g>;
    });
  }))}</g>;
}

const INV_TONE = (v: number): readonly number[] | null => { if (v <= 0.6) return null; const t = Math.min(1, (v - 0.6) / 0.4); return [255, 255, 255, Math.round(255 * t * t * (3 - 2 * t))]; };
/** Hatched inversion layers as one continuous band: `grid` is the strength from `inversionMask`, drawn as a soft mask over crisp hatching instead of one box per column. */
export function InversionBand({ xs, ys, grid, scale, clipX }: Field & { scale?: number; clipX?: [number, number] }) {
  const id = useId();
  if (xs.length < 2 || ys.length < 2 || !grid.some(col => col.some(v => v))) return null;
  const x0 = Math.max(xs[0]!, clipX?.[0] ?? -Infinity), x1 = Math.min(xs.at(-1)!, clipX?.[1] ?? Infinity), top = Math.min(ys[0]!, ys.at(-1)!), height = Math.abs(ys.at(-1)! - ys[0]!);
  if (x1 <= x0 || height <= 0) return null;
  return <g data-low-inversion>
    <defs>
      <pattern id={`${id}-hatch`} width="10" height="10" patternUnits="userSpaceOnUse"><path d="M-1 11L11 -1M-1 1L1 -1M9 11L11 9" stroke="#fde047" strokeWidth="1.2" /></pattern>
      <mask id={`${id}-mask`} maskUnits="userSpaceOnUse" x={x0} y={top} width={x1 - x0} height={height}><FieldImage xs={xs} ys={ys} grid={grid} tone={INV_TONE} {...(scale ? { scale } : {})} {...(clipX ? { clipX } : {})} /></mask>
    </defs>
    <rect x={x0} y={top} width={x1 - x0} height={height} fill={`url(#${id}-hatch)`} mask={`url(#${id}-mask)`} />
  </g>;
}
