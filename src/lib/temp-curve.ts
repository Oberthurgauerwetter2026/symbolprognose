/** Pure geometry for the local forecast's temperature curves and daylight arc. */

export type CurvePoint = { x: number; y: number };
export type CurveDomain = { lo: number; hi: number };
export type CurveSegment = { from: CurvePoint; c1: CurvePoint; c2: CurvePoint; to: CurvePoint };

const finite = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** Value range of all series, widened to `minSpan` around its centre so small differences are not exaggerated. */
export function curveDomain(series: readonly (readonly (number | null | undefined)[])[], minSpan: number): CurveDomain | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const values of series) for (const v of values) if (finite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (lo > hi) return null;
  const missing = minSpan - (hi - lo);
  return missing > 0 ? { lo: lo - missing / 2, hi: hi + missing / 2 } : { lo, hi };
}

/** 0 at the top (warmest) to 1 at the bottom (coldest). */
export function curveY(value: number, domain: CurveDomain): number {
  return (domain.hi - value) / (domain.hi - domain.lo);
}

/** Position of the 0 °C line, only when freezing lies strictly inside the shown range. */
export function zeroLineY(domain: CurveDomain | null): number | null {
  return domain && domain.lo < 0 && domain.hi > 0 ? curveY(0, domain) : null;
}

/** Consecutive known values; a missing value ends the line instead of being bridged. */
export function curveRuns(values: readonly (number | null | undefined)[]): { start: number; values: number[] }[] {
  const runs: { start: number; values: number[] }[] = [];
  let current: { start: number; values: number[] } | null = null;
  values.forEach((v, i) => {
    if (!finite(v)) { current = null; return; }
    if (!current) { current = { start: i, values: [] }; runs.push(current); }
    current.values.push(v);
  });
  return runs;
}

/** Monotone cubic (Fritsch–Carlson): smooth, but never beyond the two values it connects. */
export function monotoneSegments(points: readonly CurvePoint[]): CurveSegment[] {
  const n = points.length;
  if (n < 2) return [];
  const h: number[] = [];
  const s: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    h.push(b.x - a.x);
    s.push((b.y - a.y) / (b.x - a.x));
  }
  const m: number[] = [];
  for (let i = 0; i < n; i++) {
    const before = s[i - 1];
    const after = s[i];
    if (before === undefined) m.push(after ?? 0);
    else if (after === undefined) m.push(before);
    else if (before * after <= 0) m.push(0);
    else {
      const h0 = h[i - 1]!;
      const h1 = h[i]!;
      m.push((3 * (h0 + h1)) / ((2 * h1 + h0) / before + (h1 + 2 * h0) / after));
    }
  }
  return s.map((_, i) => {
    const from = points[i]!;
    const to = points[i + 1]!;
    const third = h[i]! / 3;
    return {
      from,
      c1: { x: from.x + third, y: from.y + m[i]! * third },
      c2: { x: to.x - third, y: to.y - m[i + 1]! * third },
      to,
    };
  });
}

const n2 = (v: number) => Number(v.toFixed(2));

/** SVG path of connected segments; `move` false continues an open path (area outlines). */
export function segmentsPath(segments: readonly CurveSegment[], move = true): string {
  const first = segments[0];
  if (!first) return "";
  const head = move ? `M${n2(first.from.x)} ${n2(first.from.y)}` : "";
  return head + segments.map((g) => `C${n2(g.c1.x)} ${n2(g.c1.y)} ${n2(g.c2.x)} ${n2(g.c2.y)} ${n2(g.to.x)} ${n2(g.to.y)}`).join("");
}

/** Minutes between sunrise and sunset, from the forecast's own times. */
export function daylightMinutes(sunriseIso: string | undefined, sunsetIso: string | undefined): number | null {
  if (!sunriseIso || !sunsetIso) return null;
  const rise = new Date(sunriseIso).getTime();
  const set = new Date(sunsetIso).getTime();
  if (!Number.isFinite(rise) || !Number.isFinite(set) || set <= rise) return null;
  return Math.round((set - rise) / 60_000);
}

export function formatDaylight(minutes: number): string {
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

/** Share of the daylight already passed (0–1), or null outside daylight. */
export function daylightProgress(sunriseIso: string | undefined, sunsetIso: string | undefined, nowMs: number): number | null {
  const total = daylightMinutes(sunriseIso, sunsetIso);
  if (total == null || !sunriseIso) return null;
  const passed = (nowMs - new Date(sunriseIso).getTime()) / 60_000;
  return passed < 0 || passed > total ? null : passed / total;
}
