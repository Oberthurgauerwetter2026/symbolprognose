import { useEffect, useState } from 'react';
import { contourSegments, fieldAt } from '@/lib/atmosphere-contours';

const minus = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v)}`;
type Field = { xs: number[]; ys: number[]; grid: (number | null)[][] };
/** Contour lines of a time-height field with labels; `xs`/`ys` are the pixel positions of the grid columns and rows. Lines every `step`, or only at `levels`; `bold` lines (default: zero) are drawn strong in `boldTone`, `halo` gives thin lines a light core on a dark edge for fields with dark and bright colours. */
export function IsoLines({ xs, ys, grid, step, labelStep, size, levels, bold = v => v === 0, boldTone = '#f8fafc', halo = false, suffix = '', nudge = 0 }: Field & { step: number; labelStep: number; size: number; levels?: number[]; bold?: (v: number) => boolean; boldTone?: string; halo?: boolean; suffix?: string; nudge?: number }) {
  const flat = grid.flat().filter((v): v is number => v !== null);
  if (!flat.length || xs.length < 2 || ys.length < 2) return null;
  const lo = Math.ceil(Math.min(...flat) / step), hi = Math.floor(Math.max(...flat) / step);
  const at = (pos: number[], f: number) => { const i = Math.max(0, Math.min(pos.length - 2, Math.floor(f))); return pos[i]! + (pos[i + 1]! - pos[i]!) * (f - i); };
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
        : halo ? <><path d={d} fill="none" stroke="#0f172a" strokeWidth={labelled ? 2.6 : 2} strokeLinecap="round" opacity="0.5" /><path d={d} fill="none" stroke="#f8fafc" strokeWidth={labelled ? 1.1 : 0.7} strokeLinecap="round" opacity={labelled ? 0.95 : 0.7} /></>
        : <path d={d} fill="none" stroke="#0f172a" strokeWidth={labelled ? 1.1 : 0.7} opacity={labelled ? 0.7 : 0.4} />}
      {labels.map(([lx, ly], i) => <text key={i} x={lx} y={ly + size * 0.35} textAnchor="middle" fontSize={size} fontWeight="600" fill="white" stroke="#0f172a" strokeWidth={size * 0.28} paintOrder="stroke">{`${minus(Math.round(v * 10) / 10)}${suffix}`}</text>)}
    </g>;
  })}</g>;
}

/** Fractional grid index of every pixel between the first and last grid position (rising or falling). */
const indices = (pos: number[], count: number) => {
  const a = pos[0]!, b = pos.at(-1)!, out = new Float32Array(count);
  for (let n = 0, i = 0; n < count; n++) {
    const at = a + (b - a) * (n + 0.5) / count;
    while (i < pos.length - 2 && (b > a ? pos[i + 1]! < at : pos[i + 1]! > at)) i++;
    out[n] = i + (at - pos[i]!) / (pos[i + 1]! - pos[i]!);
  }
  return out;
};
/** Colour field of a time-height grid as one sharp bitmap: every pixel takes the bilinear grid value, so banded tones end exactly on the contour lines. */
export function FieldImage({ xs, ys, grid, tone, opacity = 1 }: Field & { tone: (v: number) => readonly [number, number, number]; opacity?: number }) {
  const [href, setHref] = useState<string | null>(null);
  const x0 = xs[0] ?? 0, x1 = xs.at(-1) ?? 0, ya = ys[0] ?? 0, yb = ys.at(-1) ?? 0, top = Math.min(ya, yb), width = x1 - x0, height = Math.abs(yb - ya);
  useEffect(() => {
    if (xs.length < 2 || ys.length < 2 || width <= 0 || height <= 0) { setHref(null); return; }
    const w = Math.round(width * 2), h = Math.round(height * 2), cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    const img = ctx.createImageData(w, h), cols = indices(xs, w), rows = indices(ya < yb ? ys : [...ys].reverse(), h), last = ys.length - 1;
    for (let py = 0; py < h; py++) {
      const fr = ya < yb ? rows[py]! : last - rows[py]!;
      for (let px = 0; px < w; px++) {
        const v = fieldAt(grid, cols[px]!, fr); if (v === null) continue;
        const c = tone(v), o = (py * w + px) * 4;
        img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    setHref(cv.toDataURL());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the grid identity covers positions and tone
  }, [grid]);
  return href ? <image data-testid="air-field" href={href} x={x0} y={top} width={width} height={height} preserveAspectRatio="none" opacity={opacity} /> : null;
}
