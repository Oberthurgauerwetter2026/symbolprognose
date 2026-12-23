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
