import type { AirHour, AirLevel } from './atmosphere';

/** Parcel theory on a model column. Pressure in hPa, temperature in °C, height in m, wind in m/s. */
const RD = 287.04, CP = 1005.7, G = 9.80665, EPS = 0.622, LV = 2.501e6, KAPPA = RD / CP, K0 = 273.15;
export const satVapour = (t: number) => 6.112 * Math.exp(17.67 * t / (t + 243.5));
/** Mixing ratio in kg/kg from vapour pressure and pressure (hPa). */
export const mixingRatio = (e: number, p: number) => EPS * e / Math.max(1e-6, p - e);
const virtual = (tk: number, r: number) => tk * (1 + r / EPS) / (1 + r);
const vapourOf = (l: AirLevel) => l.rh / 100 * satVapour(l.t);

/** Model column from the ground upwards: 2 m/10 m values first, then the pressure levels above the ground. */
export function airProfile(hour: AirHour): AirLevel[] {
  const s = hour.surface; if (!s) return hour.levels;
  const rh = Math.max(1, Math.min(100, 100 * satVapour(s.td) / satVapour(s.t)));
  return [{ p: s.p, z: s.z, t: s.t, rh, ws: s.ws, wd: s.wd }, ...hour.levels.filter(l => l.p < s.p - 1 && l.z > s.z)];
}

/** Temperature (°C) along a pseudo-adiabat from (t, from) to pressure `to`, hPa. */
export function moistAdiabat(t: number, from: number, to: number): number {
  const rate = (tk: number, p: number) => { const rs = mixingRatio(satVapour(tk - K0), p); return (RD * tk + LV * rs) / (CP + LV * LV * rs * EPS / (RD * tk * tk)) / p; };
  let tk = t + K0, p = from; const dir = to < from ? -1 : 1;
  while (p !== to) {
    const dp = dir * Math.min(2, Math.abs(to - p)), half = tk + rate(tk, p) * dp / 2;
    tk += rate(half, p + dp / 2) * dp; p += dp;
  }
  return tk - K0;
}
export const dryAdiabat = (t: number, from: number, to: number) => (t + K0) * (to / from) ** KAPPA - K0;

function envAt(profile: AirLevel[], p: number): { t: number; e: number } | null {
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!, b = profile[i]!;
    if (p <= a.p && p >= b.p) {
      const f = a.p === b.p ? 0 : Math.log(a.p / p) / Math.log(a.p / b.p);
      return { t: a.t + (b.t - a.t) * f, e: vapourOf(a) + (vapourOf(b) - vapourOf(a)) * f };
    }
  }
  return null;
}

/** Height above sea level of a pressure inside the column, m. */
export function heightAtPressure(profile: AirLevel[], p: number): number | null {
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!, b = profile[i]!;
    if (p <= a.p && p >= b.p) return a.p === b.p ? a.z : a.z + (b.z - a.z) * Math.log(a.p / p) / Math.log(a.p / b.p);
  }
  return null;
}

/** Pressure (hPa) of a height above sea level inside the column; the inverse of `heightAtPressure`. */
export function pressureAtHeight(profile: AirLevel[], z: number): number | null {
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!, b = profile[i]!;
    if (z >= a.z && z <= b.z) return a.z === b.z ? a.p : a.p * Math.exp(Math.log(b.p / a.p) * (z - a.z) / (b.z - a.z));
  }
  return null;
}

export type ParcelPoint = { p: number; t: number; env: number; buoyancy: number };
export type Parcel = {
  /** J/kg; cin is negative or 0, null without a level of free convection. */
  cape: number; cin: number | null;
  lcl: number; lfc: number | null; el: number | null;
  /** Environment minus parcel at 500 hPa, K. */
  lifted: number | null;
  path: ParcelPoint[];
};
export type ParcelStart = { p: number; t: number; td: number };

export function surfaceParcel(profile: AirLevel[]): ParcelStart | null {
  const l = profile[0]; if (!l) return null;
  const e = vapourOf(l), g = Math.log(e / 6.112);
  return { p: l.p, t: l.t, td: 243.5 * g / (17.67 - g) };
}
/** Mean of the lowest `depth` hPa (potential temperature and mixing ratio), lifted from the ground. */
export function mixedParcel(profile: AirLevel[], depth = 50): ParcelStart | null {
  const base = profile[0]; if (!base) return null;
  let theta = 0, r = 0, n = 0;
  for (let p = base.p; p >= base.p - depth; p -= 5) {
    const env = envAt(profile, p); if (!env) break;
    theta += (env.t + K0) * (1000 / p) ** KAPPA; r += mixingRatio(env.e, p); n++;
  }
  if (!n) return null;
  const t = theta / n * (base.p / 1000) ** KAPPA - K0, rm = r / n, e = rm * base.p / (EPS + rm), g = Math.log(e / 6.112);
  return { p: base.p, t, td: Math.min(t, 243.5 * g / (17.67 - g)) };
}

export function liftParcel(profile: AirLevel[], start: ParcelStart | null, step = 5): Parcel | null {
  const top = profile.at(-1); if (!start || !top || profile.length < 3) return null;
  const tk = start.t + K0, dk = Math.min(start.td, start.t) + K0;
  const tl = 1 / (1 / (dk - 56) + Math.log(tk / dk) / 800) + 56;
  const lcl = Math.min(start.p, start.p * (tl / tk) ** (1 / KAPPA));
  const r0 = mixingRatio(satVapour(dk - K0), start.p);
  const path: ParcelPoint[] = [];
  let wet = tl - K0, wetP = lcl;
  for (let p = start.p; p >= top.p - 1e-6; p = Math.max(top.p, p - step)) {
    const env = envAt(profile, p); if (!env) break;
    let t: number, r: number;
    if (p >= lcl) { t = dryAdiabat(start.t, start.p, p); r = r0; }
    else { wet = moistAdiabat(wet, wetP, p); wetP = p; t = wet; r = mixingRatio(satVapour(t), p); }
    path.push({ p, t, env: env.t, buoyancy: virtual(t + K0, r) - virtual(env.t + K0, mixingRatio(env.e, p)) });
    if (p === top.p) break;
  }
  const area = (from: number, to: number, sign: 1 | -1) => {
    let sum = 0;
    for (let i = Math.max(1, from); i <= to; i++) {
      const a = path[i - 1]!, b = path[i]!, mean = (a.buoyancy + b.buoyancy) / 2;
      if (mean * sign > 0) sum += RD * mean * Math.log(a.p / b.p);
    }
    return sum;
  };
  let elIndex = -1;
  path.forEach((x, i) => { if (x.buoyancy > 0 && x.p <= lcl + step) elIndex = i; });
  const lfcIndex = path.findIndex(x => x.buoyancy > 0 && x.p <= lcl + 1e-6);
  const at500 = path.find(x => Math.abs(x.p - 500) < step / 2 + 1e-6), lifted = at500 ? at500.env - at500.t : null;
  if (elIndex < 0 || lfcIndex < 0 || elIndex <= lfcIndex) return { cape: 0, cin: null, lcl, lfc: null, el: null, lifted, path };
  const cape = area(lfcIndex + 1, elIndex, 1);
  // A buoyant layer thinner than one step is no free convection.
  if (cape < 1) return { cape: 0, cin: null, lcl, lfc: null, el: null, lifted, path };
  return { cape, cin: area(1, lfcIndex, -1), lcl, lfc: path[lfcIndex]!.p, el: path[elIndex]!.p, lifted, path };
}

/** Precipitable water of the column in mm; only up to the highest model level given. */
export function precipitableWater(profile: AirLevel[]): number | null {
  if (profile.length < 2) return null;
  let sum = 0;
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!, b = profile[i]!, q = (l: AirLevel) => { const r = mixingRatio(vapourOf(l), l.p); return r / (1 + r); };
    sum += (q(a) + q(b)) / 2 * (a.p - b.p) * 100 / G;
  }
  return sum;
}

export type Wind = { u: number; v: number };
/** Meteorological direction (from) and km/h to eastward/northward m/s. */
export function windVector(kmh: number, from: number): Wind {
  const s = kmh / 3.6, a = from * Math.PI / 180;
  return { u: -s * Math.sin(a) + 0, v: -s * Math.cos(a) + 0 };
}
/** Wind at a height above sea level, linear in height; null outside the column or without wind. */
export function windAtHeight(profile: AirLevel[], z: number): Wind | null {
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!, b = profile[i]!;
    if (z >= a.z && z <= b.z) {
      if (a.ws === null || a.wd === null || b.ws === null || b.wd === null) return null;
      const f = b.z === a.z ? 0 : (z - a.z) / (b.z - a.z), wa = windVector(a.ws, a.wd), wb = windVector(b.ws, b.wd);
      return { u: wa.u + (wb.u - wa.u) * f, v: wa.v + (wb.v - wa.v) * f };
    }
  }
  return null;
}
/** Magnitude of the wind difference between the ground and `depth` metres above it, m/s. */
export function bulkShear(profile: AirLevel[], depth: number): number | null {
  const ground = profile[0]; if (!ground) return null;
  const a = windAtHeight(profile, ground.z), b = windAtHeight(profile, ground.z + depth);
  return a && b ? Math.hypot(b.u - a.u, b.v - a.v) : null;
}
function meanWind(profile: AirLevel[], from: number, to: number): Wind | null {
  let u = 0, v = 0, n = 0;
  for (let z = from; z <= to + 1e-6; z += 250) { const w = windAtHeight(profile, z); if (!w) return null; u += w.u; v += w.v; n++; }
  return n ? { u: u / n, v: v / n } : null;
}
/** Bunkers right-moving storm motion: 0–6 km mean wind plus 7.5 m/s to the right of the 0–6 km shear. */
export function stormMotion(profile: AirLevel[]): Wind | null {
  const ground = profile[0]; if (!ground) return null;
  const z = ground.z, mean = meanWind(profile, z, z + 6000), low = meanWind(profile, z, z + 500), high = meanWind(profile, z + 5500, z + 6000);
  if (!mean || !low || !high) return null;
  const su = high.u - low.u, sv = high.v - low.v, len = Math.hypot(su, sv);
  return len < 0.01 ? mean : { u: mean.u + 7.5 * sv / len, v: mean.v - 7.5 * su / len };
}
/** Storm-relative helicity from the ground to `depth` metres above it, m²/s²; positive for veering winds. */
export function helicity(profile: AirLevel[], depth: number, storm: Wind | null = stormMotion(profile)): number | null {
  const ground = profile[0]; if (!ground || !storm) return null;
  let sum = 0, prev = windAtHeight(profile, ground.z); if (!prev) return null;
  for (let z = 100; z <= depth + 1e-6; z += 100) {
    const next = windAtHeight(profile, ground.z + z); if (!next) return null;
    sum += (next.u - storm.u) * (prev.v - storm.v) - (prev.u - storm.u) * (next.v - storm.v);
    prev = next;
  }
  return sum + 0;
}
