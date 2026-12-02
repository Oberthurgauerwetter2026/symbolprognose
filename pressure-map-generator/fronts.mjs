// Objective front analysis for the Europe pressure map.
//
// Method (Hewson 1998): fronts sit on the warm edge of a baroclinic zone,
// where the thermal front parameter TFP = -∇|∇θe| · ĝ (ĝ = unit gradient of
// the 850 hPa equivalent potential temperature) has its maximum along ĝ.
// The type follows from the 850 hPa wind across the front (cold air advancing
// = cold front, warm air advancing = warm front, neither = stationary); a
// narrow warm tongue near a low marks an occlusion.
//
// Everything here is pure (no I/O) so it can be tested with synthetic fields.

import { contours as d3contours } from "d3-contour";

const KM_PER_DEG = 111.195;

export const FRONT_DEFAULTS = {
  smoothPasses: 4,      // binomial passes on θe before differentiating
  tfpMin: 0.3,          // K / (100 km)², core threshold
  gradMin: 2.0,         // K / 100 km, core threshold
  loose: 0.45,          // continuation thresholds = loose × core thresholds
  minKm: 500,           // shortest front that is drawn
  minPartKm: 350,
  hookKm: 140,          // end pieces that bend away by more than hookDeg are cut
  hookDeg: 55,
  turnDeg: 80,          // a bend this sharp within 2 × hookKm splits the line
  maxSinuosity: 1.45,   // path length / straight distance; curls are no fronts
  duplicateKm: 260,     // a weaker line this close to a stronger one is dropped       // shortest stretch of one type within a front
  normalWind: 1.5,      // m/s across the front below which it is stationary
  maxElevation: 1100,   // m; 850 hPa is underground above this
  maxPressure: 1028,    // hPa; moisture boundaries inside a strong high are no fronts
  occlusionDrop: 2.5,   // K the warm side must fall off again within 600 km
  occlusionPressure: 1006, // hPa; occlusions only near a low
  upscale: 4,
  maxFronts: 14,
};

/** Equivalent potential temperature (K) at 850 hPa, Bolton (1980). */
export function thetaE850(tC, rhPct) {
  const P = 850;
  const T = tC + 273.15;
  const rh = Math.max(1, Math.min(100, rhPct));
  const es = 6.112 * Math.exp((17.67 * tC) / (tC + 243.5));
  const e = (rh / 100) * es;
  const r = (0.622 * e) / (P - e);
  const lnE = Math.log(e / 6.112);
  const tdK = (243.5 * lnE) / (17.67 - lnE) + 273.15;
  const tl = 1 / (1 / (tdK - 56) + Math.log(T / tdK) / 800) + 56;
  const theta = T * Math.pow(1000 / P, 0.2854 * (1 - 0.28 * r));
  return theta * Math.exp((3.376 / tl - 0.00254) * r * 1000 * (1 + 0.81 * r));
}

function blur(values, cols, rows, passes) {
  let cur = values;
  for (let p = 0; p < passes; p++) {
    const tmp = new Float64Array(cur.length);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const l = cur[r * cols + Math.max(0, c - 1)], m = cur[r * cols + c], rt = cur[r * cols + Math.min(cols - 1, c + 1)];
      tmp[r * cols + c] = 0.25 * l + 0.5 * m + 0.25 * rt;
    }
    const out = new Float64Array(cur.length);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const u = tmp[Math.max(0, r - 1) * cols + c], m = tmp[r * cols + c], d = tmp[Math.min(rows - 1, r + 1) * cols + c];
      out[r * cols + c] = 0.25 * u + 0.5 * m + 0.25 * d;
    }
    cur = out;
  }
  return cur;
}

/** Gradient per km; gx towards east, gy towards north. Row 0 is the north edge. */
function gradient(f, cols, rows, north, step) {
  const gx = new Float64Array(f.length), gy = new Float64Array(f.length);
  const dy = step * KM_PER_DEG;
  for (let r = 0; r < rows; r++) {
    const lat = north - r * step;
    const dx = step * KM_PER_DEG * Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    for (let c = 0; c < cols; c++) {
      const c0 = Math.max(0, c - 1), c1 = Math.min(cols - 1, c + 1);
      const r0 = Math.max(0, r - 1), r1 = Math.min(rows - 1, r + 1);
      gx[r * cols + c] = (f[r * cols + c1] - f[r * cols + c0]) / ((c1 - c0) * dx);
      gy[r * cols + c] = (f[r0 * cols + c] - f[r1 * cols + c]) / ((r1 - r0) * dy);
    }
  }
  return { gx, gy };
}

function bilinear(values, cols, rows) {
  return (x, y) => {
    const cx = Math.max(0, Math.min(cols - 1, x)), cy = Math.max(0, Math.min(rows - 1, y));
    const c0 = Math.min(cols - 2, Math.floor(cx)), r0 = Math.min(rows - 2, Math.floor(cy));
    const tx = cx - c0, ty = cy - r0;
    const a = values[r0 * cols + c0], b = values[r0 * cols + c0 + 1];
    const c = values[(r0 + 1) * cols + c0], d = values[(r0 + 1) * cols + c0 + 1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  };
}

function cubic(p0, p1, p2, p3, t) {
  const a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3;
  const b = p0 - 2.5 * p1 + 2 * p2 - 0.5 * p3;
  const c = -0.5 * p0 + 0.5 * p2;
  return ((a * t + b) * t + c) * t + p1;
}
function upsample(values, cols, rows, factor) {
  const oc = (cols - 1) * factor + 1, or = (rows - 1) * factor + 1;
  const at = (r, c) => values[Math.max(0, Math.min(rows - 1, r)) * cols + Math.max(0, Math.min(cols - 1, c))];
  const out = new Float64Array(oc * or);
  for (let r = 0; r < or; r++) {
    const sy = r / factor, r1 = Math.floor(sy), ty = sy - r1;
    for (let c = 0; c < oc; c++) {
      const sx = c / factor, c1 = Math.floor(sx), tx = sx - c1;
      const col = [];
      for (let k = -1; k <= 2; k++) col.push(cubic(at(r1 + k, c1 - 1), at(r1 + k, c1), at(r1 + k, c1 + 1), at(r1 + k, c1 + 2), tx));
      out[r * oc + c] = cubic(col[0], col[1], col[2], col[3], ty);
    }
  }
  return { values: out, cols: oc, rows: or };
}

function kmBetween(a, b) {
  const lat = ((a[1] + b[1]) / 2) * (Math.PI / 180);
  return Math.hypot((b[0] - a[0]) * Math.cos(lat), b[1] - a[1]) * KM_PER_DEG;
}

/** Runs shorter than minKm take the type of their longer neighbour. */
export function mergeShortRuns(types, cumKm, minKm) {
  const out = types.slice();
  for (let guard = 0; guard < 200; guard++) {
    const runs = [];
    for (let i = 0; i < out.length; ) {
      let j = i;
      while (j + 1 < out.length && out[j + 1] === out[i]) j++;
      runs.push({ from: i, to: j, type: out[i], km: cumKm[Math.min(out.length - 1, j + 1)] - cumKm[i] });
      i = j + 1;
    }
    if (runs.length < 2) break;
    let k = -1;
    for (let i = 0; i < runs.length; i++) if (runs[i].km < minKm && (k < 0 || runs[i].km < runs[k].km)) k = i;
    if (k < 0) break;
    const prev = runs[k - 1], next = runs[k + 1];
    const into = !prev ? next : !next ? prev : prev.km >= next.km ? prev : next;
    for (let i = runs[k].from; i <= runs[k].to; i++) out[i] = into.type;
  }
  return out;
}

/**
 * @param input { t850, rh850, u850, v850 (m/s, east/north), pressure?, elevation?, cols, rows, west, north, step }
 * @returns [{ type: "cold"|"warm"|"occluded"|"stationary", side: 1|-1, points: [[lon, lat], …], strength }]
 *   side = 1: the symbols sit to the left of the line direction (east/north frame), -1: to the right.
 *   For stationary fronts `side` is the warm side (triangles); semicircles go to the other one.
 */
export function detectFronts(input, options = {}) {
  const o = { ...FRONT_DEFAULTS, ...options };
  const { t850, rh850, u850, v850, pressure, elevation, cols, rows, west, north, step } = input;
  const n = cols * rows;
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i++) raw[i] = thetaE850(t850[i], rh850[i]);
  const theta = blur(raw, cols, rows, o.smoothPasses);
  const { gx, gy } = gradient(theta, cols, rows, north, step);
  const g = new Float64Array(n);
  for (let i = 0; i < n; i++) g[i] = Math.hypot(gx[i], gy[i]);
  const gg = gradient(g, cols, rows, north, step);
  let tfp = new Float64Array(n);
  for (let i = 0; i < n; i++) tfp[i] = -(gg.gx[i] * gx[i] + gg.gy[i] * gy[i]) / Math.max(g[i], 1e-9);
  tfp = blur(tfp, cols, rows, 1);
  const gt = gradient(tfp, cols, rows, north, step);
  const loc = new Float64Array(n);
  for (let i = 0; i < n; i++) loc[i] = (gt.gx[i] * gx[i] + gt.gy[i] * gy[i]) / Math.max(g[i], 1e-9);

  const sTfp = bilinear(tfp, cols, rows), sG = bilinear(g, cols, rows);
  const sGx = bilinear(gx, cols, rows), sGy = bilinear(gy, cols, rows);
  const sU = bilinear(u850, cols, rows), sV = bilinear(v850, cols, rows);
  const sTheta = bilinear(theta, cols, rows);
  const sP = pressure ? bilinear(pressure, cols, rows) : null;
  const sElev = elevation ? bilinear(elevation, cols, rows) : null;

  const fine = upsample(loc, cols, rows, o.upscale);
  const polys = d3contours().size([fine.cols, fine.rows]).thresholds([0])(fine.values);
  const EDGE = 1.0;
  const level = (x, y) => {
    if (x < EDGE || y < EDGE || x > cols - 1 - EDGE || y > rows - 1 - EDGE) return 0;
    const t = sTfp(x, y) * 1e4, gr = sG(x, y) * 100;
    if (t < o.tfpMin * o.loose || gr < o.gradMin * o.loose) return 0;
    const high = sElev ? sElev(x, y) > o.maxElevation : false;
    const calm = sP ? sP(x, y) > o.maxPressure : false;
    return t >= o.tfpMin && gr >= o.gradMin && !high && !calm ? 2 : 1;
  };

  const fronts = [];
  for (const poly of polys) for (const multi of poly.coordinates) for (const ring of multi) {
    const pts = ring.map(([fx, fy]) => [(fx - 0.5) / o.upscale, (fy - 0.5) / o.upscale]);
    const lv = pts.map(([x, y]) => level(x, y));
    // Start the walk at a rejected point so runs never wrap around the ring.
    const start = lv.indexOf(0);
    const order = start < 0 ? pts.map((_, i) => i) : pts.map((_, i) => (start + i) % pts.length);
    let run = [];
    const flush = () => {
      if (run.length >= 4 && run.some((i) => lv[i] === 2)) fronts.push(...buildFront(run.map((i) => pts[i])));
      run = [];
    };
    for (const i of order) { if (lv[i] > 0) run.push(i); else flush(); }
    flush();
  }

  function buildFront(gridPts) {
    // Light smoothing removes the stair pattern of the contouring grid.
    const sm = gridPts.map((_, i) => {
      let sx = 0, sy = 0, c = 0;
      for (let k = -3; k <= 3; k++) { const p = gridPts[i + k]; if (p) { sx += p[0]; sy += p[1]; c++; } }
      return [sx / c, sy / c];
    });
    const toGeo = ([x, y]) => [west + x * step, north - y * step];
    return splitAtTurns(sm.map(toGeo), o).flatMap(([a, b]) => buildPiece(sm.slice(a, b + 1)));
  }

  function buildPiece(sm) {
    const keep = trimHooks(sm.map(([x, y]) => [west + x * step, north - y * step]), o);
    if (!keep) return [];
    sm.splice(keep.to + 1); sm.splice(0, keep.from);
    const geo = sm.map(([x, y]) => [west + x * step, north - y * step]);
    const cum = [0];
    for (let i = 1; i < geo.length; i++) cum.push(cum[i - 1] + kmBetween(geo[i - 1], geo[i]));
    const total = cum[cum.length - 1];
    if (total < o.minKm || total / Math.max(1, kmBetween(geo[0], geo[geo.length - 1])) > o.maxSinuosity) return [];

    // Per point: wind across the front (positive = cold air advancing) and occlusion signature.
    const cross = [], occl = [], warmLeft = [];
    let strength = 0;
    for (let i = 0; i < sm.length; i++) {
      const [x, y] = sm[i];
      const gxi = sGx(x, y), gyi = sGy(x, y), gi = Math.max(Math.hypot(gxi, gyi), 1e-9);
      const ex = gxi / gi, ey = gyi / gi;
      cross.push(sU(x, y) * ex + sV(x, y) * ey);
      const lat = north - y * step;
      const dxKm = step * KM_PER_DEG * Math.max(0.2, Math.cos((lat * Math.PI) / 180)), dyKm = step * KM_PER_DEG;
      const at = (km) => sTheta(x + (km * ex) / dxKm, y - (km * ey) / dyKm);
      const tongue = Math.max(at(150), at(300)) - at(600) > o.occlusionDrop;
      occl.push(tongue && (!sP || sP(x, y) < o.occlusionPressure));
      const a = geo[Math.max(0, i - 1)], b = geo[Math.min(geo.length - 1, i + 1)];
      const tx = (b[0] - a[0]) * Math.cos((lat * Math.PI) / 180), ty = b[1] - a[1];
      warmLeft.push(-ty * ex + tx * ey);
      strength += sTfp(x, y) * 1e4;
    }
    const win = 6;
    const crossSm = cross.map((_, i) => {
      let s = 0, c = 0;
      for (let k = -win; k <= win; k++) if (cross[i + k] !== undefined) { s += cross[i + k]; c++; }
      return s / c;
    });
    const types = mergeShortRuns(
      crossSm.map((v, i) => (occl[i] ? "occluded" : v > o.normalWind ? "cold" : v < -o.normalWind ? "warm" : "stationary")),
      cum, o.minPartKm,
    );
    const out = [];
    for (let i = 0; i < types.length; ) {
      let j = i;
      while (j + 1 < types.length && types[j + 1] === types[i]) j++;
      const to = Math.min(types.length - 1, j + 1); // share the joint with the next part
      let wl = 0, cr = 0;
      for (let k = i; k <= j; k++) { wl += warmLeft[k]; cr += crossSm[k]; }
      const warm = wl >= 0 ? 1 : -1;
      const type = types[i];
      const side = type === "warm" ? -warm : type === "occluded" ? (cr >= 0 ? warm : -warm) : warm;
      out.push({ type, side, points: geo.slice(i, to + 1) });
      i = j + 1;
    }
    return [{ parts: out, geo, strength: (strength / types.length) * total }];
  }

  // Strongest first; a weaker line running alongside a kept one is a duplicate.
  fronts.sort((a, b) => b.strength - a.strength);
  const kept = [];
  for (const f of fronts) {
    const near = (p) => kept.some((k) => k.geo.some((q) => kmBetween(p, q) < o.duplicateKm));
    const close = f.geo.filter(near).length;
    if (close > 0.4 * f.geo.length) continue;
    kept.push(f);
    if (kept.length >= o.maxFronts) break;
  }
  return kept.flatMap((f) => f.parts.map((p) => ({ ...p, strength: f.strength })));
}

/** Index ranges between hairpin turns: a line that doubles back is two fronts, not one. */
export function splitAtTurns(geo, o = FRONT_DEFAULTS) {
  const cum = [0];
  for (let i = 1; i < geo.length; i++) cum.push(cum[i - 1] + kmBetween(geo[i - 1], geo[i]));
  const bearing = (a, b) => Math.atan2(b[1] - a[1], (b[0] - a[0]) * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180));
  const turn = geo.map((_, i) => {
    let a = i, b = i;
    while (a > 0 && cum[i] - cum[a] < o.hookKm) a--;
    while (b < geo.length - 1 && cum[b] - cum[i] < o.hookKm) b++;
    if (cum[i] - cum[a] < o.hookKm || cum[b] - cum[i] < o.hookKm) return false;
    let diff = Math.abs(bearing(geo[a], geo[i]) - bearing(geo[i], geo[b]));
    if (diff > Math.PI) diff = 2 * Math.PI - diff;
    return diff * (180 / Math.PI) > o.turnDeg;
  });
  const ranges = [];
  for (let i = 0; i < geo.length; ) {
    if (turn[i]) { i++; continue; }
    let j = i;
    while (j + 1 < geo.length && !turn[j + 1]) j++;
    ranges.push([i, j]);
    i = j + 1;
  }
  return ranges;
}

/** Cuts end pieces that hook away from the main line; returns the index range to keep. */
export function trimHooks(geo, o = FRONT_DEFAULTS) {
  let from = 0, to = geo.length - 1;
  const bearing = (a, b) => {
    const lat = ((a[1] + b[1]) / 2) * (Math.PI / 180);
    return Math.atan2(b[1] - a[1], (b[0] - a[0]) * Math.cos(lat));
  };
  const walk = (start, dir, km) => {
    let i = start, d = 0;
    while (i + dir >= from && i + dir <= to && d < km) { d += kmBetween(geo[i], geo[i + dir]); i += dir; }
    return d >= km ? i : -1;
  };
  for (const dir of [1, -1]) {
    for (let guard = 0; guard < 8; guard++) {
      const end = dir === 1 ? from : to;
      const mid = walk(end, dir, o.hookKm);
      const far = mid < 0 ? -1 : walk(mid, dir, 2 * o.hookKm);
      if (far < 0) return null;
      let diff = Math.abs(bearing(geo[end], geo[mid]) - bearing(geo[mid], geo[far]));
      if (diff > Math.PI) diff = 2 * Math.PI - diff;
      if (diff * (180 / Math.PI) <= o.hookDeg) break;
      if (dir === 1) from = mid; else to = mid;
    }
  }
  return to - from >= 3 ? { from, to } : null;
}

// ── SVG ────────────────────────────────────────────────────────────────────
export const FRONT_COLORS = { cold: "#0b63ce", warm: "#d41414", occluded: "#9a22ad" };
const LINE_W = 3;
const TRI_W = 15, TRI_H = 11, ARC_R = 7;
const SPACING = 46;
const CASING = "#ffffff";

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
  return `<path d="M${f1(a[0])},${f1(a[1])}L${f1(c[0])},${f1(c[1])}L${f1(b[0])},${f1(b[1])}Z" fill="${color}" stroke="${CASING}" stroke-width="0.9" stroke-linejoin="round" />`;
}
function semicircle(p, t, nrm, color) {
  const a = [p[0] - t[0] * ARC_R, p[1] - t[1] * ARC_R];
  const b = [p[0] + t[0] * ARC_R, p[1] + t[1] * ARC_R];
  // Sweep so the bulge faces along nrm.
  const sweep = t[0] * nrm[1] - t[1] * nrm[0] > 0 ? 0 : 1;
  return `<path d="M${f1(a[0])},${f1(a[1])}A${ARC_R},${ARC_R} 0 0 ${sweep} ${f1(b[0])},${f1(b[1])}Z" fill="${color}" stroke="${CASING}" stroke-width="0.9" stroke-linejoin="round" />`;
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
  const casing = `<path d="${polyPath(pts)}" fill="none" stroke="${CASING}" stroke-opacity="0.9" stroke-width="${LINE_W + 2}" stroke-linejoin="round" stroke-linecap="round" />`;
  const parts = [casing];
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
      const GROUP = 64, HALF = 9;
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
