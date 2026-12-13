/** Gleicht die ersten Stunden des SnowCast mit aktuellen Stationsmessungen ab (rein, getestet). */
import { haversineKm, interpAt, type Level } from "./snowcast";
import type { Column, SectionHour } from "./snowcast-data";

export type ObservedStation = { lat: number; lon: number; altitude: number; humidity: number; t: number; temperature?: number | null };
/** Wie viele Stationen einfliessen, Messzeit und Ende des Einflusses. */
export type ObservedInfo = { count: number; at: number; until: number };

const MIN = 60_000;
/** Messungen älter als 45 min sagen nichts mehr über «Jetzt». */
export const OBS_MAX_AGE_MS = 45 * MIN;
/** Die gemessene Abweichung klingt über drei Stunden ab, danach gilt das Modell allein. */
export const OBS_FADE_MS = 180 * MIN;
const D_KM = 25, H_M = 350, W_HALF = 0.35, W_MIN = 0.02, MAX_DT = 8, LAPSE = 0.0065, BELOW_M = 250;

type Residual = { z: number; w: number; dT: number; dRh: number };
const lerp = (a: number, b: number, f: number) => a + (b - a) * f;

/** Modellwert einer Säule auf der Stationshöhe; null ausserhalb der gerechneten Höhen. */
function modelAt(c: Column, z: number, key: "t" | "rh"): number | null {
  const first = c.levels[0];
  return first ? interpAt(c.levels, Math.max(z, first.z), key) : null;
}

/**
 * Korrigiert Temperatur und Feuchte der Modellsäulen um die gemessene Abweichung naher Stationen
 * (waagrecht ~25 km, senkrecht ~350 m gewichtet). Volle Wirkung zur Messzeit, danach linear
 * abklingend; ohne frische, plausible Messung in der Nähe bleibt das Modell unverändert.
 */
export function applyObserved(hours: SectionHour[], stations: ObservedStation[], now: number): { hours: SectionHour[]; info: ObservedInfo | null } {
  const none = { hours, info: null };
  const fresh = stations.filter((s) => typeof s.temperature === "number" && Number.isFinite(s.temperature) && Number.isFinite(s.humidity) && Number.isFinite(s.altitude) && now - s.t <= OBS_MAX_AGE_MS && s.t - now <= 5 * MIN);
  if (!hours.length || !fresh.length) return none;
  const at = Math.max(...fresh.map((s) => s.t));
  const times = hours.map((h) => new Date(h.time).getTime());
  // Modellzustand zur Messzeit: zwischen den beiden Modellstunden um die Messung
  let i0 = 0; while (i0 < times.length - 1 && times[i0 + 1]! <= at) i0++;
  const t0 = times[i0]!, t1 = times[i0 + 1];
  if (at < t0 - 90 * MIN || (t1 === undefined && at > t0 + 90 * MIN)) return none;
  const f = t1 === undefined ? 0 : Math.max(0, Math.min(1, (at - t0) / (t1 - t0)));
  const a = hours[i0]!, b = hours[i0 + 1] ?? a;
  const used = new Set<ObservedStation>();
  const residuals: Residual[][] = a.columns.map((ca, ci) => {
    const cb = b.columns[ci] ?? ca, out: Residual[] = [];
    for (const s of fresh) {
      const w = Math.exp(-((haversineKm(s, ca.sample) / D_KM) ** 2));
      if (w < W_MIN || ca.ground - s.altitude > BELOW_M) continue;
      const z = Math.max(s.altitude, ca.ground);
      const ta = modelAt(ca, z, "t"), tb = modelAt(cb, z, "t"), ra = modelAt(ca, z, "rh"), rb = modelAt(cb, z, "rh");
      if (ta == null || tb == null || ra == null || rb == null) continue;
      // Station tiefer als der Säulenboden: Messung mit Standardgradient auf den Boden gebracht
      const dT = s.temperature! - LAPSE * (z - s.altitude) - lerp(ta, tb, f);
      if (Math.abs(dT) > MAX_DT) continue; // defekter Fühler oder ganz andere Luftmasse
      out.push({ z, w, dT, dRh: s.humidity - lerp(ra, rb, f) });
      used.add(s);
    }
    return out;
  });
  if (!used.size) return none;
  const fix = (res: Residual[], z: number) => {
    let W = 0, dT = 0, dRh = 0;
    for (const r of res) { const w = r.w * Math.exp(-(((z - r.z) / H_M) ** 2)); W += w; dT += w * r.dT; dRh += w * r.dRh; }
    if (W < 1e-4) return null;
    const s = W / (W + W_HALF);
    return { dT: (dT / W) * s, dRh: (dRh / W) * s };
  };
  const out = hours.map((h, hi) => {
    const k = times[hi]! <= at ? 1 : Math.max(0, 1 - (times[hi]! - at) / OBS_FADE_MS);
    if (k <= 0) return h;
    return { ...h, columns: h.columns.map((c, ci) => {
      const res = residuals[ci]; if (!res?.length) return c;
      const levels: Level[] = c.levels.map((l) => { const d = fix(res, l.z); return d ? { ...l, t: l.t + k * d.dT, rh: Math.max(1, Math.min(100, l.rh + k * d.dRh)) } : l; });
      const g = fix(res, c.ground);
      return { ...c, levels, t2: c.t2 != null && g ? c.t2 + k * g.dT : c.t2, rh2: c.rh2 != null && g ? Math.max(1, Math.min(100, c.rh2 + k * g.dRh)) : c.rh2 };
    }) };
  });
  return { hours: out, info: { count: used.size, at, until: at + OBS_FADE_MS } };
}
