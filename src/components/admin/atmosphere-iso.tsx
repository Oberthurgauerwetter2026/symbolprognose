import { contourSegments } from '@/lib/atmosphere-contours';

const minus = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v)}`;
/** Contour lines of a time-height field with labels; `xs`/`ys` are the pixel positions of the grid columns and rows. The zero line is drawn bold. */
export function IsoLines({ xs, ys, grid, step, labelStep, size }: { xs: number[]; ys: number[]; grid: (number | null)[][]; step: number; labelStep: number; size: number }) {
  const flat = grid.flat().filter((v): v is number => v !== null);
  if (!flat.length || xs.length < 2 || ys.length < 2) return null;
  const lo = Math.ceil(Math.min(...flat) / step), hi = Math.floor(Math.max(...flat) / step);
  const at = (pos: number[], f: number) => { const i = Math.max(0, Math.min(pos.length - 2, Math.floor(f))); return pos[i]! + (pos[i + 1]! - pos[i]!) * (f - i); };
  const x0 = xs[0]!, width = xs.at(-1)! - x0, every = Math.max(1, Math.round(labelStep / step));
  return <g data-testid="air-isolines">{Array.from({ length: Math.max(0, hi - lo + 1) }, (_, k) => {
    const n = lo + k, v = n * step, segs = contourSegments(grid, v).map(([a, b, c, d]) => [at(xs, a), at(ys, b), at(xs, c), at(ys, d)] as const);
    if (!segs.length) return null;
    const d = segs.map(s => `M${s[0].toFixed(1)},${s[1].toFixed(1)}L${s[2].toFixed(1)},${s[3].toFixed(1)}`).join('');
    const labels = n % every === 0 ? [0.2, 0.5, 0.8].flatMap(f => {
      const tx = x0 + width * (f + ((((n / every) % 3) + 3) % 3 - 1) * 0.06);
      return segs.filter(s => Math.min(s[0], s[2]) <= tx && tx < Math.max(s[0], s[2])).map(s => [tx, s[1] + (s[3] - s[1]) * (tx - s[0]) / (s[2] - s[0])] as const);
    }) : [];
    return <g key={n} data-iso={v}>
      {n === 0 ? <><path d={d} fill="none" stroke="#0f172a" strokeWidth="4" strokeLinecap="round" opacity="0.55" /><path d={d} fill="none" stroke="#f8fafc" strokeWidth="2.2" strokeLinecap="round" /></> : <path d={d} fill="none" stroke="#0f172a" strokeWidth={n % every === 0 ? 1.1 : 0.7} opacity={n % every === 0 ? 0.7 : 0.4} />}
      {labels.map(([lx, ly], i) => <text key={i} x={lx} y={ly + size * 0.35} textAnchor="middle" fontSize={size} fontWeight="600" fill="white" stroke="#0f172a" strokeWidth={size * 0.28} paintOrder="stroke">{minus(Math.round(v * 10) / 10)}</text>)}
    </g>;
  })}</g>;
}
