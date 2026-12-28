/** Pure helpers for the detailed charts of the atmosphere analysis: contour lines, values by height, inversions. */
export type Segment = [number, number, number, number];
type Grid = (number | null)[][];

/** Marching squares over grid[column][row]; segments are in fractional grid coordinates (column, row). Cells with a missing corner are skipped. */
export function contourSegments(grid: Grid, level: number): Segment[] {
  const out: Segment[] = [];
  for (let i = 0; i + 1 < grid.length; i++) {
    const a = grid[i]!, b = grid[i + 1]!;
    for (let j = 0; j + 1 < Math.min(a.length, b.length); j++) {
      const v0 = a[j], v1 = b[j], v2 = b[j + 1], v3 = a[j + 1];
      if (v0 == null || v1 == null || v2 == null || v3 == null) continue;
      const u0 = v0 >= level, u1 = v1 >= level, u2 = v2 >= level, u3 = v3 >= level;
      if (u0 === u1 && u1 === u2 && u2 === u3) continue;
      const f = (p: number, q: number) => (level - p) / (q - p);
      const e0: [number, number] = [i + f(v0, v1), j], e1: [number, number] = [i + 1, j + f(v1, v2)], e2: [number, number] = [i + f(v3, v2), j + 1], e3: [number, number] = [i, j + f(v0, v3)];
      const join = (p: [number, number], q: [number, number]) => { out.push([p[0], p[1], q[0], q[1]]); };
      if (u0 !== u1 && u1 !== u2 && u2 !== u3) {
        // saddle: the cell centre decides which corners stay connected
        if (((v0 + v1 + v2 + v3) / 4 >= level) === u0) { join(e0, e1); join(e2, e3); } else { join(e3, e0); join(e1, e2); }
        continue;
      }
      const cuts: [number, number][] = [];
      if (u0 !== u1) cuts.push(e0);
      if (u1 !== u2) cuts.push(e1);
      if (u2 !== u3) cuts.push(e2);
      if (u3 !== u0) cuts.push(e3);
      if (cuts.length === 2) join(cuts[0]!, cuts[1]!);
    }
  }
  return out;
}

/** Centre of the band of width `step` that holds `v`, so a colour field steps exactly on the contour lines drawn at multiples of `step`. */
export const bandValue = (v: number, step: number) => (Math.floor(v / step) + 0.5) * step;
/** Colour of the band of width `step` that holds `v`, computed once per band; `max` caps the value so a full 100 % stays in the last band. */
export function bandTone<C>(rgb: (v: number) => C, step: number, max = Infinity): (v: number) => C {
  const cache = new Map<number, C>();
  return v => { const k = Math.floor(Math.min(max, v) / step); let c = cache.get(k); if (c === undefined) { c = rgb((k + 0.5) * step); cache.set(k, c); } return c; };
}
/** Bilinear value of grid[column][row] at fractional coordinates; null outside the grid or beside a missing corner. */
export function fieldAt(grid: Grid, col: number, row: number): number | null {
  const i = Math.min(grid.length - 2, Math.max(0, Math.floor(col))), a = grid[i], b = grid[i + 1];
  if (!a || !b || col < 0 || col > grid.length - 1 || row < 0) return null;
  const j = Math.min(Math.min(a.length, b.length) - 2, Math.max(0, Math.floor(row)));
  const v0 = a[j], v1 = b[j], v2 = b[j + 1], v3 = a[j + 1];
  if (v0 == null || v1 == null || v2 == null || v3 == null || row > j + 1) return null;
  const fx = col - i, fy = row - j;
  return (v0 + (v1 - v0) * fx) * (1 - fy) + (v3 + (v2 - v3) * fx) * fy;
}
/** Smoothstep-blended bilinear sample so humidity and cloud bands form organic transitions without hard grid corners. */
export function smoothFieldAt(grid: Grid, col: number, row: number): number | null {
  const i = Math.min(grid.length - 2, Math.max(0, Math.floor(col))), a = grid[i], b = grid[i + 1];
  if (!a || !b || col < 0 || col > grid.length - 1 || row < 0) return null;
  const j = Math.min(Math.min(a.length, b.length) - 2, Math.max(0, Math.floor(row)));
  const v0 = a[j], v1 = b[j], v2 = b[j + 1], v3 = a[j + 1];
  if (v0 == null || v1 == null || v2 == null || v3 == null || row > j + 1) return null;
  const tx = col - i, ty = row - j, fx = tx * tx * (3 - 2 * tx), fy = ty * ty * (3 - 2 * ty);
  return (v0 + (v1 - v0) * fx) * (1 - fy) + (v3 + (v2 - v3) * fx) * fy;
}

export type HeightLevel = { z: number; t: number; rh: number; cc?: number | null };
export type FogLayer = { base: number; top: number; ground: boolean; openTop: boolean };
/** Model estimate, not visibility: near-saturation (95 % RH), or 90 % RH with >=30 % model cloud. Keep original levels and interpolate threshold crossings; an inversion alone is not fog. */
export function lowFogLayers(profile: HeightLevel[], ceiling = 2500): FogLayer[] | null {
  const levels = profile.filter(l => l.z <= ceiling || l === profile.find(p => p.z > ceiling));
  if (levels.length < 2 || levels.some(l => !Number.isFinite(l.z) || !Number.isFinite(l.rh) || !Number.isFinite(l.t))) return null;
  const ground = levels[0]!.z;
  if (ground >= ceiling) return [];
  const score = (l: HeightLevel) => Math.max(l.rh - 95, Math.min(l.rh - 90, (l.cc ?? 0) - 30));
  const out: FogLayer[] = [];
  let base: number | null = score(levels[0]!) >= 0 ? ground : null;
  const close = (top: number, openTop: boolean) => { if (base !== null && top - base >= 50) out.push({ base, top, ground: base === ground, openTop }); base = null; };
  for (let i = 1; i < levels.length; i++) {
    const a = levels[i - 1]!, b = levels[i]!;
    if (b.z <= a.z) return null;
    const sa = score(a), sb = score(b), cross = sa === sb ? a.z : a.z + (b.z - a.z) * -sa / (sb - sa);
    if (sa < 0 && sb >= 0 && cross < ceiling) base = cross;
    if (sa >= 0 && sb < 0) close(Math.min(cross, ceiling), cross > ceiling);
    if (b.z >= ceiling) { close(ceiling, true); return out; }
  }
  close(levels.at(-1)!.z, true);
  return out;
}
const fogMetres = (z: number) => Math.round(z / 10) * 10;
export function fogLayerText(l: FogLayer): string {
  return l.ground ? `Bodennebel bis ${l.openTop ? 'mindestens ' : ''}${fogMetres(l.top)} m ü. M.` : `Hochnebel ${fogMetres(l.base)}–${l.openTop ? '≥' : ''}${fogMetres(l.top)} m ü. M.`;
}
export function fogSummary(layers: FogLayer[] | null): string {
  return layers === null ? 'Nebelgrenze nicht bestimmbar' : layers.length ? layers.map(fogLayerText).join(' · ') : 'kein Nebel im Modell';
}
/** Temperature, humidity and cloud cover at a height, linear between the two neighbouring levels; null outside the profile. */
export function atHeight(profile: HeightLevel[], z: number): { t: number; rh: number; cc: number | null } | null {
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!, b = profile[i]!;
    if (z < a.z || z > b.z || b.z <= a.z) continue;
    const f = (z - a.z) / (b.z - a.z), ca = a.cc ?? null, cb = b.cc ?? null;
    return { t: a.t + (b.t - a.t) * f, rh: a.rh + (b.rh - a.rh) * f, cc: ca !== null && cb !== null ? ca + (cb - ca) * f : ca ?? cb };
  }
  return null;
}

export type InversionLayer = { base: number; top: number; dT: number };
/** Layers in which the temperature rises with height; neighbouring rising layers are one inversion. Rises below `minDT` in total are ignored. */
export function lowInversions(profile: { z: number; t: number }[], minDT = 0.3): InversionLayer[] {
  const out: InversionLayer[] = [];
  let open: InversionLayer | null = null;
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!, b = profile[i]!;
    if (b.t > a.t) { if (open) { open.top = b.z; open.dT += b.t - a.t; } else open = { base: a.z, top: b.z, dT: b.t - a.t }; continue; }
    if (open && open.dT >= minDT) out.push(open);
    open = null;
  }
  if (open && open.dT >= minDT) out.push(open);
  return out;
}

/** Extra columns between the model columns: a monotone cubic Hermite curve (Fritsch–Carlson) in real distance coordinates `pos` (uniform index spacing when omitted), passing through every model value without overshoot or kinks at uneven route spacing. Missing values stay missing. */
export function refineColumns(grid: Grid, factor: number, pos?: number[]): Grid {
  if (factor <= 1 || grid.length < 2) return grid;
  const x = (i: number) => pos?.[i] ?? i;
  const tangent = (i: number, j: number): number => {
    const v = grid[i]![j]!;
    const hasL = i > 0 && grid[i - 1]![j] != null && x(i) > x(i - 1);
    const hasR = i + 1 < grid.length && grid[i + 1]![j] != null && x(i + 1) > x(i);
    if (!hasL && !hasR) return 0;
    const hL = hasL ? x(i) - x(i - 1) : 0, dL = hasL ? (v - grid[i - 1]![j]!) / hL : 0;
    const hR = hasR ? x(i + 1) - x(i) : 0, dR = hasR ? (grid[i + 1]![j]! - v) / hR : 0;
    if (!hasL) return dR;
    if (!hasR) return dL;
    if (dL * dR <= 0) return 0;
    const w1 = 2 * hR + hL, w2 = hR + 2 * hL;
    return (w1 + w2) / (w1 / dL + w2 / dR);
  };
  const out: Grid = [];
  for (let i = 0; i + 1 < grid.length; i++) {
    const p1 = grid[i]!, p2 = grid[i + 1]!, h = x(i + 1) - x(i);
    for (let k = 0; k < factor; k++) {
      const t = k / factor;
      const t2 = t * t, t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
      out.push(p1.map((b, j) => {
        const c = p2[j];
        if (k === 0 || b == null) return b ?? null;
        if (c == null) return null;
        if (h <= 0) return b + (c - b) * t;
        const v = h00 * b + h10 * h * tangent(i, j) + h01 * c + h11 * h * tangent(i + 1, j);
        return Math.min(Math.max(b, c), Math.max(Math.min(b, c), v));
      }));
    }
  }
  out.push([...grid.at(-1)!]);
  return out;
}
/** Pixel positions of the columns `refineColumns` adds, evenly between their two model columns. */
export function refinePositions(xs: number[], factor: number): number[] {
  if (factor <= 1 || xs.length < 2) return xs;
  const out: number[] = [];
  for (let i = 0; i + 1 < xs.length; i++) for (let k = 0; k < factor; k++) out.push(xs[i]! + (xs[i + 1]! - xs[i]!) * k / factor);
  out.push(xs.at(-1)!);
  return out;
}
/** Strength 0..1 per row of temps[column][row] (rows rising in height) inside a layer warming with height: 1 from `minDT` in total, fading below it so a weakening inversion thins out instead of ending at a wall. */
export function inversionMask(temps: Grid, minDT = 0.3): number[][] {
  return temps.map(col => {
    const mask = new Array<number>(col.length).fill(0);
    let from = -1, dT = 0;
    const close = (to: number) => { if (from >= 0) { const v = Math.min(1, dT / minDT); for (let j = from; j <= to; j++) mask[j] = v; } from = -1; dT = 0; };
    for (let j = 1; j < col.length; j++) {
      const a = col[j - 1], b = col[j];
      if (a != null && b != null && b > a) { if (from < 0) from = j - 1; dT += b - a; } else close(j - 1);
    }
    close(col.length - 1);
    return mask;
  });
}
/** Distance-weighted mean of each column with its neighbours along the route (`pos` in km, Gaussian of width `sigma`): columns standing much closer than `sigma` merge into one soft band, columns further apart keep their own values. Missing values stay missing. */
export function blendClose(grid: Grid, pos: number[], sigma: number): Grid {
  if (sigma <= 0) return grid;
  return grid.map((col, i) => col.map((v, j) => {
    if (v == null) return null;
    let sum = 0, weight = 0;
    for (let k = 0; k < grid.length; k++) {
      const d = (pos[k]! - pos[i]!) / sigma; if (Math.abs(d) > 3) continue;
      const o = grid[k]![j]; if (o == null) continue;
      const w = Math.exp(-0.5 * d * d); sum += o * w; weight += w;
    }
    return sum / weight;
  }));
}
