// Drawing of the fronts on the Europe pressure map (SVG only).
// The analysis itself lives in front_analysis.py (Hewson 1998, Sansom & Catto
// 2024) and hands over GeoJSON; `side` = 1 puts the symbols to the left of the
// line direction (east/north frame), -1 to the right. For stationary fronts
// `side` is the warm side (triangles); semicircles go to the other one.

/** GeoJSON from front_analysis.py -> [{ type, side, points: [[lon, lat], …] }] */
export function frontsFromGeoJson(geo) {
  const ok = new Set(["cold", "warm", "occluded", "stationary"]);
  return (geo?.features ?? [])
    .filter((f) => f?.geometry?.type === "LineString" && ok.has(f.properties?.type) && f.geometry.coordinates.length >= 2)
    .map((f) => ({ type: f.properties.type, side: f.properties.side === -1 ? -1 : 1, points: f.geometry.coordinates }));
}

// ── SVG ────────────────────────────────────────────────────────────────────
export const FRONT_COLORS = { cold: "#0b63ce", warm: "#d41414", occluded: "#9a22ad" };
const LINE_W = 4;
const TRI_W = 17, TRI_H = 12.5, ARC_R = 8;
const SPACING = 46;

function chaikinOpen(pts, iterations) {
  let cur = pts;
  for (let it = 0; it < iterations; it++) {
    const out = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i], b = cur[i + 1];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    out.push(cur[cur.length - 1]);
    cur = out;
  }
  return cur;
}
function thin(pts, tol) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const q = out[out.length - 1];
    if (Math.hypot(pts[i][0] - q[0], pts[i][1] - q[1]) >= tol) out.push(pts[i]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}
const f1 = (v) => v.toFixed(1);
function polyPath(pts) {
  return pts.map((p, i) => (i ? "L" : "M") + f1(p[0]) + "," + f1(p[1])).join("");
}
function triangle(p, t, nrm, color) {
  const a = [p[0] - (t[0] * TRI_W) / 2, p[1] - (t[1] * TRI_W) / 2];
  const b = [p[0] + (t[0] * TRI_W) / 2, p[1] + (t[1] * TRI_W) / 2];
  const c = [p[0] + nrm[0] * TRI_H, p[1] + nrm[1] * TRI_H];
  return `<path d="M${f1(a[0])},${f1(a[1])}L${f1(c[0])},${f1(c[1])}L${f1(b[0])},${f1(b[1])}Z" fill="${color}" />`;
}
function semicircle(p, t, nrm, color) {
  const a = [p[0] - t[0] * ARC_R, p[1] - t[1] * ARC_R];
  const b = [p[0] + t[0] * ARC_R, p[1] + t[1] * ARC_R];
  // Sweep so the bulge faces along nrm.
  const sweep = t[0] * nrm[1] - t[1] * nrm[0] > 0 ? 0 : 1;
  return `<path d="M${f1(a[0])},${f1(a[1])}A${ARC_R},${ARC_R} 0 0 ${sweep} ${f1(b[0])},${f1(b[1])}Z" fill="${color}" />`;
}

/** Draws one front along pixel points; `side` as returned by detectFronts. */
export function frontSvg(type, side, pixelPts) {
  const pts = thin(chaikinOpen(thin(pixelPts, 5), 3), 1.5);
  if (pts.length < 2) return "";
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1];
  const at = (s) => {
    let i = 1;
    while (i < pts.length - 1 && cum[i] < s) i++;
    const a = pts[i - 1], b = pts[i], len = Math.max(1e-6, cum[i] - cum[i - 1]);
    const f = Math.max(0, Math.min(1, (s - cum[i - 1]) / len));
    // Tangent over a wider base keeps symbols steady on bends.
    const p0 = pts[Math.max(0, i - 3)], p1 = pts[Math.min(pts.length - 1, i + 2)];
    const tl = Math.max(1e-6, Math.hypot(p1[0] - p0[0], p1[1] - p0[1]));
    const t = [(p1[0] - p0[0]) / tl, (p1[1] - p0[1]) / tl];
    return { p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], t };
  };
  // Geographic "left" becomes (ty, -tx) on screen because y points down.
  const normal = (t, s) => [s * t[1], -s * t[0]];
  const slice = (from, to) => {
    const out = [at(from).p];
    for (let i = 0; i < pts.length; i++) if (cum[i] > from && cum[i] < to) out.push(pts[i]);
    out.push(at(to).p);
    return out;
  };
  const line = (d, color) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${LINE_W}" stroke-linejoin="round" stroke-linecap="round" />`;
  const parts = [];
  const symbols = [];

  if (type === "stationary") {
    const count = Math.max(2, Math.round(total / SPACING));
    const seg = total / count;
    for (let k = 0; k < count; k++) {
      const cold = k % 2 === 0;
      parts.push(line(polyPath(slice(k * seg, (k + 1) * seg)), cold ? FRONT_COLORS.cold : FRONT_COLORS.warm));
      const { p, t } = at((k + 0.5) * seg);
      symbols.push(cold ? triangle(p, t, normal(t, side), FRONT_COLORS.cold) : semicircle(p, t, normal(t, -side), FRONT_COLORS.warm));
    }
  } else {
    const color = FRONT_COLORS[type];
    parts.push(line(polyPath(pts), color));
    if (type === "occluded") {
      const GROUP = 64, HALF = 11;
      const count = Math.max(1, Math.round(total / GROUP));
      for (let k = 0; k < count; k++) {
        const s = ((k + 0.5) * total) / count;
        const a = at(Math.max(0, s - HALF)), b = at(Math.min(total, s + HALF));
        symbols.push(triangle(a.p, a.t, normal(a.t, side), color), semicircle(b.p, b.t, normal(b.t, side), color));
      }
    } else {
      const count = Math.max(1, Math.round(total / SPACING));
      for (let k = 0; k < count; k++) {
        const { p, t } = at(((k + 0.5) * total) / count);
        symbols.push(type === "cold" ? triangle(p, t, normal(t, side), color) : semicircle(p, t, normal(t, side), color));
      }
    }
  }
  return `<g>${parts.join("")}${symbols.join("")}</g>`;
}

export function frontsSvg(fronts, project) {
  return fronts.map((f) => frontSvg(f.type, f.side, f.points.map(([lon, lat]) => project(lon, lat)))).join("\n    ");
}

/** Legend sample: a straight piece of the given front type, `width` px long. */
export function frontLegendSample(type, x, y, width) {
  return frontSvg(type, 1, [[x, y], [x + width / 3, y], [x + (2 * width) / 3, y], [x + width, y]]);
}
