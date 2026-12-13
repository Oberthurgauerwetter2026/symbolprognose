/** Reine Rechenlogik für den Vertikalschnitt (SnowCast). Getestet in snowcast.test.ts. */

export type LatLon = { lat: number; lon: number; name?: string; /** Reiner Wegpunkt (z. B. ein Gipfel): Modellsäule ja, Ortsangabe nein. */ via?: boolean };

// Named waypoints follow the valley corridor, not the direct hill-crossing chord.
const THURTAL_WEST: LatLon[] = [
  { lat: 47.5569, lon: 8.8988, name: "Frauenfeld" },
  { lat: 47.5785, lon: 8.9438, name: "Felben" },
  { lat: 47.6013, lon: 9.0031, name: "Müllheim" },
  { lat: 47.5894, lon: 9.0688, name: "Märstetten" },
  { lat: 47.5667, lon: 9.1067, name: "Weinfelden" },
];
const ERLEN: LatLon = { lat: 47.5505, lon: 9.2255, name: "Erlen" };
const OBERTHURGAU: LatLon[] = [ERLEN, { lat: 47.5469, lon: 9.2956, name: "Amriswil" }, { lat: 47.5656, lon: 9.3789, name: "Romanshorn" }];
const THURTAL: LatLon[] = [...THURTAL_WEST, { lat: 47.5505, lon: 9.1497, name: "Bürglen" }, ...OBERTHURGAU];
// The regional preset deliberately climbs the Ottenberg summit after Weinfelden (user choice); the summit is a waypoint, not a place label.
const THURTAL_OTTENBERG: LatLon[] = [...THURTAL_WEST, { lat: 47.5826, lon: 9.1377, name: "Ottenberg", via: true }, ...OBERTHURGAU];

export const PRESET_ROUTES: { id: string; label: string; points: LatLon[] }[] = [
  { id: "fwr", label: "Thurtal: Frauenfeld – Ottenberg – Romanshorn", points: THURTAL_OTTENBERG },
  { id: "see", label: "Bodensee: Stein am Rhein – Rorschach", points: [
    { lat: 47.6592, lon: 8.8594, name: "Stein am Rhein" },
    { lat: 47.6666, lon: 8.9825, name: "Steckborn" },
    { lat: 47.6458, lon: 9.1781, name: "Kreuzlingen" },
    { lat: 47.5656, lon: 9.3789, name: "Romanshorn" },
    { lat: 47.5167, lon: 9.4333, name: "Arbon" },
    { lat: 47.4778, lon: 9.4903, name: "Rorschach" }] },
  { id: "schweiz", label: "Mittelland: Genf – Romanshorn", points: [
    { lat: 46.2044, lon: 6.1432, name: "Genf" },
    { lat: 46.9480, lon: 7.4474, name: "Bern" },
    { lat: 47.3769, lon: 8.5417, name: "Zürich" },
    { lat: 47.4997, lon: 8.7241, name: "Winterthur" }, ...THURTAL] },
  { id: "tessin", label: "Alpen: Lugano – Bodensee", points: [
    { lat: 46.0037, lon: 8.9511, name: "Lugano" },
    { lat: 46.1950, lon: 9.0222, name: "Bellinzona" },
    { lat: 46.4630, lon: 9.1910, name: "San Bernardino" },
    { lat: 46.8499, lon: 9.5329, name: "Chur" },
    { lat: 47.0450, lon: 9.4420, name: "Sargans" },
    { lat: 47.3777, lon: 9.5395, name: "Altstätten" },
    { lat: 47.4778, lon: 9.4903, name: "Rorschach" },
    { lat: 47.5167, lon: 9.4333, name: "Arbon" },
    { lat: 47.5656, lon: 9.3789, name: "Romanshorn" }] },
  { id: "alpstein", label: "Alpstein: Säntis – Romanshorn", points: [
    { lat: 47.2494, lon: 9.3433, name: "Säntis" },
    { lat: 47.3860, lon: 9.2790, name: "Herisau" },
    { lat: 47.4245, lon: 9.3767, name: "St. Gallen" },
    { lat: 47.5656, lon: 9.3789, name: "Romanshorn" }] },
];

export function haversineKm(a: LatLon, b: LatLon): number {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export type Sample = LatLon & { km: number };

/** Gleichmässige Stützpunkte entlang der Polylinie (inkl. Endpunkte). */
export function sampleRoute(points: LatLon[], stepKm = 3, maxSamples = 40): Sample[] {
  if (points.length < 2) return points.map((p) => ({ ...p, km: 0 }));
  const segs: number[] = [];
  for (let i = 1; i < points.length; i++) segs.push(haversineKm(points[i - 1]!, points[i]!));
  const total = segs.reduce((a, b) => a + b, 0);
  const n = Math.max(2, Math.min(maxSamples, Math.round(total / stepKm) + 1));
  const out: Sample[] = [];
  for (let k = 0; k < n; k++) {
    const d = (total * k) / (n - 1);
    let acc = 0, i = 0;
    while (i < segs.length - 1 && acc + segs[i]! < d) { acc += segs[i]!; i++; }
    const f = segs[i]! > 0 ? Math.min(1, (d - acc) / segs[i]!) : 0;
    const a = points[i]!, b = points[i + 1]!;
    out.push({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, km: d });
  }
  return out;
}

/** Abstand der Modellsäulen: dicht genug für die Zeichnung, sparsam bei den Abfragen (jeder Punkt zählt bei Open-Meteo einzeln). */
export function columnStepKm(points: LatLon[]): number {
  return points.length > 3 || haversineKm(points[0]!, points.at(-1)!) > 100 ? 8 : 6;
}

/**
 * Stützpunkte für die Modellsäulen: jeder Ort der Strecke ist selbst ein Stützpunkt,
 * dazwischen liegen die Punkte je Abschnitt gleichmässig mit höchstens rund `stepKm` Abstand.
 */
export function sampleStops(points: LatLon[], stepKm = 6, maxSamples = 40): Sample[] {
  if (points.length < 2 || points.length > maxSamples) return sampleRoute(points, stepKm, maxSamples);
  const segs: number[] = [];
  for (let i = 1; i < points.length; i++) segs.push(haversineKm(points[i - 1]!, points[i]!));
  let step = Math.max(0.1, stepKm), parts = segs.map((d) => Math.max(1, Math.round(d / step)));
  while (parts.reduce((a, b) => a + b, 1) > maxSamples) { step *= 1.25; parts = segs.map((d) => Math.max(1, Math.round(d / step))); }
  const out: Sample[] = [{ lat: points[0]!.lat, lon: points[0]!.lon, km: 0 }];
  let acc = 0;
  segs.forEach((d, i) => {
    const a = points[i]!, b = points[i + 1]!, n = parts[i]!;
    for (let k = 1; k <= n; k++) { const f = k / n; out.push({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, km: acc + d * f }); }
    acc += d;
  });
  return out;
}

/** Feuchtkugeltemperatur nach Stull (2011), T in °C, RH in %. */
export function wetBulb(t: number, rh: number): number {
  const r = Math.max(1, Math.min(100, rh));
  return t * Math.atan(0.151977 * Math.sqrt(r + 8.313659)) + Math.atan(t + r) - Math.atan(r - 1.676331)
    + 0.00391838 * r ** 1.5 * Math.atan(0.023101 * r) - 4.686035;
}

/** Ein Profilpunkt: Höhe (m ü. M.) und Wert. */
export type Level = { z: number; t: number; rh: number; ws: number; wd: number };

/** Lineare Interpolation eines Feldes im (aufsteigend sortierten) Profil. */
export function interpAt(levels: Level[], z: number, key: "t" | "rh"): number | null {
  if (!levels.length) return null;
  const first = levels[0]!, last = levels[levels.length - 1]!;
  if (z < first.z || z > last.z) return null;
  for (let i = 1; i < levels.length; i++) {
    const a = levels[i - 1]!, b = levels[i]!;
    if (z <= b.z) { const f = b.z === a.z ? 0 : (z - a.z) / (b.z - a.z); return a[key] + (b[key] - a[key]) * f; }
  }
  return last[key];
}

/**
 * Höchste Höhe, auf der die Grösse `f(level)` von oben kommend den Schwellwert überschreitet.
 * Damit zählt bei Inversionen die oberste Warmschicht (dort schmilzt der Schnee).
 * null = überall unter dem Schwellwert (Schnee bis zum Boden), -Infinity nie gebraucht.
 */
export function crossingFromTop(levels: Level[], f: (l: Level) => number, thr: number): number | null {
  for (let i = levels.length - 1; i > 0; i--) {
    const hi = levels[i]!, lo = levels[i - 1]!;
    const vh = f(hi), vl = f(lo);
    if (vh < thr && vl >= thr) return lo.z + ((thr - vl) / (vh - vl)) * (hi.z - lo.z);
    if (vh >= thr) return hi.z; // schon oben warm
  }
  return null;
}

export type ColumnAnalysis = {
  freezing: number | null; // Nullgradgrenze
  wetBulbZero: number | null; // Feuchtkugel-Nullgradgrenze
  snowLine: number | null; // geschätzte Schneefallgrenze
  snowLow: number | null; snowHigh: number | null; // Unsicherheitsband
  inversion: boolean; // Warmschicht über kälterer Luft
};

/**
 * Schneefallgrenze ≈ Höhe der Feuchtkugeltemperatur +1 °C (dort ist fallender Schnee
 * zum grössten Teil geschmolzen), Band zwischen Tw 0 °C und +1.5 °C. Liegt die ganze
 * Säule darunter, schneit es bis zum Boden (Geländehöhe).
 */
export function analyseColumn(levels: Level[], ground: number): ColumnAnalysis {
  const above = levels.filter((l) => l.z >= ground - 1);
  const tw = (l: Level) => wetBulb(l.t, l.rh);
  const clamp = (z: number | null) => (z === null ? ground : Math.max(ground, z));
  const freezing = crossingFromTop(above, (l) => l.t, 0);
  const wbz = crossingFromTop(above, tw, 0);
  const s1 = crossingFromTop(above, tw, 1);
  const s15 = crossingFromTop(above, tw, 1.5);
  let inversion = false;
  for (let i = 1; i < above.length; i++) if (above[i]!.t > above[i - 1]!.t + 0.3 && above[i]!.t > 0) inversion = true;
  return {
    freezing: clamp(freezing), wetBulbZero: clamp(wbz), snowLine: clamp(s1),
    snowLow: clamp(s15), snowHigh: clamp(wbz), inversion,
  };
}

export const PRESSURE_LEVELS = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400, 300] as const;
