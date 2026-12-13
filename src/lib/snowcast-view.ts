/** Reine Darstellungslogik des SnowCast (Überblendung, Glättung, Farben, Zusammenfassung). Getestet in snowcast-view.test.ts. */
import { analyseColumn, crossingFromTop, haversineKm, interpAt, wetBulb, type ColumnAnalysis, type LatLon, type Level, type Sample } from "./snowcast";
import { DISPLAY_SCALE, FZRA_SCALE, SLEET_SCALE, SNOW_SCALE } from "./radar-palette";
import type { Column, SectionHour } from "./snowcast-data";

const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
const lerpN = (a: number | null, b: number | null, f: number) => (a == null ? b : b == null ? a : lerp(a, b, f));

/** Windrichtung über den kürzeren Bogen überblenden (350° → 10° läuft über Nord). */
export function lerpAngle(a: number, b: number, f: number): number {
  const d = ((b - a + 540) % 360) - 180;
  return (a + d * f + 360) % 360;
}

/** Zwischenzustand zweier Modellstunden, nur für den weichen Übergang der Anzeige. */
export function blendHour(a: SectionHour, b: SectionHour, f: number): SectionHour {
  if (f <= 0) return a;
  if (f >= 1) return b;
  if (a.columns.length !== b.columns.length) return f < 0.5 ? a : b;
  return {
    time: f < 0.5 ? a.time : b.time,
    columns: a.columns.map((ca, i): Column => {
      const cb = b.columns[i]!;
      const levels: Level[] = ca.levels.length === cb.levels.length
        ? ca.levels.map((la, k) => { const lb = cb.levels[k]!; return { z: lerp(la.z, lb.z, f), t: lerp(la.t, lb.t, f), rh: lerp(la.rh, lb.rh, f), ws: lerp(la.ws, lb.ws, f), wd: lerpAngle(la.wd, lb.wd, f) }; })
        : (f < 0.5 ? ca.levels : cb.levels);
      return { ...ca, t2: lerpN(ca.t2, cb.t2, f), rh2: lerpN(ca.rh2, cb.rh2, f), precip: lerpN(ca.precip, cb.precip, f), snow: lerpN(ca.snow, cb.snow, f), levels };
    }),
  };
}

/** Zeit an einem Anzeigeindex, auch im verkürzten ersten Intervall von Jetzt zur nächsten Modellstunde. */
export function sectionTimeAt(hours: SectionHour[], pos: number): number | null {
  if (!hours.length) return null;
  const p = Math.max(0, Math.min(hours.length - 1, pos)), i = Math.floor(p);
  const a = new Date(hours[i]!.time).getTime(), b = new Date((hours[i + 1] ?? hours[i]!).time).getTime();
  return lerp(a, b, p - i);
}

/** Nur Jetzt und zukünftige Stunden; die vergangene Modellstunde dient allein zur Interpolation. */
export function forecastFromNow(hours: SectionHour[], now: number): SectionHour[] {
  const next = hours.findIndex((h) => new Date(h.time).getTime() >= now);
  if (next < 0) return [];
  const b = hours[next]!;
  if (new Date(b.time).getTime() === now || next === 0) return hours.slice(next);
  const a = hours[next - 1]!, t0 = new Date(a.time).getTime(), t1 = new Date(b.time).getTime();
  return [{ ...blendHour(a, b, (now - t0) / (t1 - t0)), time: new Date(now).toISOString() }, ...hours.slice(next)];
}

/** Leicht geglätteter Linienzug (Catmull-Rom als Bézier); `lead` = "M" für neue Linie, "L" zum Anhängen. */
export function smoothPath(pts: [number, number][], lead: "M" | "L" = "M"): string {
  if (!pts.length) return "";
  const f = (n: number) => n.toFixed(1);
  let d = `${lead}${f(pts[0]![0])},${f(pts[0]![1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!, p1 = pts[i]!, p2 = pts[i + 1]!, p3 = pts[i + 2] ?? p2;
    const k = 1 / 6;
    d += ` C${f(p1[0] + (p2[0] - p0[0]) * k)},${f(p1[1] + (p2[1] - p0[1]) * k)} ${f(p2[0] - (p3[0] - p1[0]) * k)},${f(p2[1] - (p3[1] - p1[1]) * k)} ${f(p2[0])},${f(p2[1])}`;
  }
  return d;
}

/** Gedämpfte Temperaturskala auf Mitternachtsblau: kalt Indigo/Eisblau, um 0 °C Eisgrau, warm Sand/Terrakotta. */
const TEMP_STOPS: [number, [number, number, number]][] = [
  [-25, [30, 24, 74]], [-15, [34, 52, 112]], [-8, [44, 84, 142]], [-3, [70, 120, 166]], [0, [112, 156, 184]],
  [3, [150, 158, 150]], [8, [176, 140, 98]], [15, [176, 106, 76]], [25, [158, 74, 74]],
];
export function tempRgb(t: number): [number, number, number] {
  const first = TEMP_STOPS[0]!, last = TEMP_STOPS[TEMP_STOPS.length - 1]!;
  if (t <= first[0]) return first[1];
  if (t >= last[0]) return last[1];
  for (let i = 1; i < TEMP_STOPS.length; i++) {
    const [tb, cb] = TEMP_STOPS[i]!, [ta, ca] = TEMP_STOPS[i - 1]!;
    if (t <= tb) { const f = (t - ta) / (tb - ta); return [Math.round(lerp(ca[0], cb[0], f)), Math.round(lerp(ca[1], cb[1], f)), Math.round(lerp(ca[2], cb[2], f))]; }
  }
  return last[1];
}

/**
 * Helle Fassung der Temperaturskala für die Windpixel: gleiche Farbfolge wie tempRgb, aber auf Nachtblau lesbar –
 * extreme Höhenkälte leuchtet eisweiss statt ins Dunkle abzutauchen.
 */
const WIND_STOPS: [number, [number, number, number]][] = [
  [-25, [226, 240, 255]], [-15, [170, 214, 255]], [-8, [120, 188, 246]], [-3, [118, 206, 232]], [0, [150, 222, 220]],
  [3, [214, 220, 180]], [8, [240, 200, 120]], [15, [244, 158, 96]], [25, [238, 112, 96]],
];
export function windRgb(t: number): [number, number, number] {
  const first = WIND_STOPS[0]!, last = WIND_STOPS[WIND_STOPS.length - 1]!;
  if (t <= first[0]) return first[1];
  if (t >= last[0]) return last[1];
  for (let i = 1; i < WIND_STOPS.length; i++) {
    const [tb, cb] = WIND_STOPS[i]!, [ta, ca] = WIND_STOPS[i - 1]!;
    if (t <= tb) { const f = (t - ta) / (tb - ta); return [Math.round(lerp(ca[0], cb[0], f)), Math.round(lerp(ca[1], cb[1], f)), Math.round(lerp(ca[2], cb[2], f))]; }
  }
  return last[1];
}

/** Feste Farben des Diagramms (literal, damit der Bildexport sie behält). */
export const SC = {
  ink: "#122d4d", ice: "#bfe3f7", iceSoft: "#8fc4e6", teal: "#5fd4c8", white: "#f4faff", muted: "#9db4cf", drop: "#bee6fa",
  terrainTop: "#34373d", terrainBottom: "#14161a", terrainEdge: "#c9ced6",
} as const;

export type Phase = "freezing" | "snow" | "sleet" | "rain";
export const PHASE_ORDER = ["freezing", "snow", "sleet", "rain"] as const;
export const PHASE_LABEL: Record<Phase, string> = { freezing: "Gefrierender Regen", snow: "Schnee", sleet: "Schneeregen", rain: "Regen" };
export const WET_MM = 0.1;
/** Screen-space density depends on intensity, never the number of wet columns. */
export function precipParticleCount(mm: number | null, width: number): number {
  if (mm == null || !Number.isFinite(mm) || mm < WET_MM || width <= 0) return 0;
  return Math.max(1, Math.round(width / 24 * (1 + 3 * Math.log1p(Math.min(mm, 40)))));
}
/** Horizontal component along the section, not vertical velocity or temperature tendency. */
export function sectionWind(ws: number, wd: number, bearing: number): number {
  return ws * Math.cos((wd + 180 - bearing) * Math.PI / 180);
}
/** Windteilchen: px je Sekunde pro km/h und Obergrenze, damit Sturm nicht über das Bild schiesst. */
const FLOW_PX = 2.2, FLOW_MAX = 120, FLOW_LIFT_M = 900;
/**
 * Bildschirmschritt eines Windteilchens. Waagrecht der Wind entlang der Strecke; senkrecht nur das
 * Mitführen über das Gelände (slope = Bildschirmneigung, klingt mit der Höhe über Grund ab) –
 * keine gerechnete Vertikalgeschwindigkeit.
 */
export function flowStep(along: number, slope: number, above: number, dt: number): { dx: number; dy: number } {
  if (!Number.isFinite(along) || !Number.isFinite(dt) || above < 0) return { dx: 0, dy: 0 };
  const dx = Math.max(-FLOW_MAX, Math.min(FLOW_MAX, along * FLOW_PX)) * dt;
  return { dx, dy: dx * Math.max(-1.2, Math.min(1.2, slope || 0)) * Math.exp(-above / FLOW_LIFT_M) || 0 };
}
/** Glatteisregen zeigt die App nur bis 800 m ü. M. (wie im Radar). */
const FREEZING_MAX_M = 800;

/** Niederschlagsart am Boden einer Säule; Regen auf Frost am Boden (Warmschicht darüber) ist gefrierender Regen. */
export function groundPhase(a: ColumnAnalysis, ground: number, t2: number | null = null): Phase {
  if ((a.snowLine ?? Infinity) <= ground + 30) return "snow";
  if ((a.snowLow ?? Infinity) <= ground + 30) return "sleet";
  return t2 != null && t2 <= 0 && ground <= FREEZING_MAX_M ? "freezing" : "rain";
}

/** Phasenfarben exakt aus der Radar-Palette, nach Intensität gestuft. */
export function phaseRgb(phase: Phase, mm: number): [number, number, number] {
  const scale = phase === "snow" ? SNOW_SCALE : phase === "sleet" ? SLEET_SCALE : phase === "freezing" ? FZRA_SCALE : DISPLAY_SCALE;
  let rgb = scale[0]!.rgb;
  for (const s of scale) if (mm >= s.mmh) rgb = s.rgb;
  return rgb;
}
export const phaseCss = (phase: Phase, mm: number, alpha = 1) => { const [r, g, b] = phaseRgb(phase, mm); return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`; };
/** Trockene Streckenabschnitte: ruhiges Grau. */
export const DRY_COLOR = "#aebbcb";

export type HourPreview = {
  snowMin: number | null; snowMax: number | null; freezeMin: number | null; precipMax: number;
  /** Arten am Boden, nur an nassen Stützpunkten. */
  phases: Phase[];
  /** Jeder Stützpunkt läge im Schnee (auch ohne Niederschlag). */
  allToGround: boolean;
};

export function hourPreview(hour: SectionHour, an: ColumnAnalysis[] = hour.columns.map((c) => analyseColumn(c.levels, c.ground))): HourPreview {
  const snow = an.map((a) => a.snowLine).filter((v): v is number => v != null);
  const fr = an.map((a) => a.freezing).filter((v): v is number => v != null);
  const phases = new Set<Phase>();
  let precipMax = 0, toGround = 0;
  hour.columns.forEach((c, i) => {
    const a = an[i]; if (!a) return;
    const ph = groundPhase(a, c.ground, c.t2);
    if (ph === "snow") toGround++;
    const p = c.precip ?? 0; if (p > precipMax) precipMax = p;
    if (p >= WET_MM) phases.add(ph);
  });
  return {
    snowMin: snow.length ? Math.min(...snow) : null, snowMax: snow.length ? Math.max(...snow) : null,
    freezeMin: fr.length ? Math.min(...fr) : null, precipMax, phases: PHASE_ORDER.filter((p) => phases.has(p)),
    allToGround: hour.columns.length > 0 && toGround === hour.columns.length,
  };
}

export const fmtM = (m: number) => `${Math.round(m / 50) * 50}`.replace(/\B(?=(\d{3})+(?!\d))/g, "'");

export type SummaryIcon = "dry" | "snow" | "sleet" | "rain" | "mixed" | "freezing";
/** Ein Satz zur Lage entlang der Strecke, mit passendem Zeichen. */
export function sectionSummary(p: HourPreview): { icon: SummaryIcon; title: string; detail: string } {
  const line = p.snowMin == null ? null : p.snowMax != null && fmtM(p.snowMax) !== fmtM(p.snowMin) ? `${fmtM(p.snowMin)} bis ${fmtM(p.snowMax)} m` : `rund ${fmtM(p.snowMin)} m`;
  if (!p.phases.length) return {
    icon: "dry", title: "Trocken entlang der Strecke",
    detail: p.allToGround ? "Fiele Niederschlag, schneite es bis in tiefe Lagen." : line ? `Fiele Niederschlag, läge die Schneefallgrenze bei ${line}.` : "Keine Angabe zur Schneefallgrenze.",
  };
  if (p.phases.includes("freezing")) return { icon: "freezing", title: "Gefrierender Regen möglich", detail: `Regen fällt auf gefrorenen Boden, es kann glatt werden. Schneefallgrenze ${line ?? "–"}.` };
  const only = p.phases.length === 1 ? p.phases[0]! : null;
  if (only === "snow") return { icon: "snow", title: "Schneefall bis in tiefe Lagen", detail: p.allToGround ? "Auf der ganzen Strecke fällt Schnee bis zum Boden." : `Wo es schneit, reicht der Schnee bis zum Boden; Schneefallgrenze ${line ?? "–"}.` };
  if (only === "rain") return { icon: "rain", title: "Regen entlang der Strecke", detail: `Schnee erst oberhalb von ${line ?? "–"}.` };
  if (only === "sleet") return { icon: "sleet", title: "Schneeregen in tiefen Lagen", detail: `Schneefallgrenze knapp über dem Boden, ${line ?? "–"}.` };
  return { icon: "mixed", title: p.phases.includes("snow") ? "Schnee und Regen je nach Höhe" : "Regen und Schneeregen", detail: `Schneefallgrenze ${line ?? "–"}.` };
}

const DIRS = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"] as const;
export const dirName = (d: number) => DIRS[Math.round((((d % 360) + 360) % 360) / 45) % 8]!;

export type Probe = {
  km: number; z: number | null; lat: number; lon: number; ground: number;
  t: number | null; rh: number | null; tw: number | null; ws: number | null; wd: number | null;
  snowLine: number | null; freezing: number | null; precip: number;
};
/** Werte an einer Stelle des Schnitts (Strecken-km, Höhe); ohne Höhe gelten die Bodenwerte. */
export function probeAt(hour: SectionHour, an: ColumnAnalysis[], km: number, z: number | null): Probe | null {
  const cols = hour.columns; if (!cols.length) return null;
  let i = 0; while (i < cols.length - 2 && cols[i + 1]!.sample.km < km) i++;
  const a = cols[i]!, b = cols[Math.min(i + 1, cols.length - 1)]!;
  const f = b.sample.km > a.sample.km ? Math.max(0, Math.min(1, (km - a.sample.km) / (b.sample.km - a.sample.km))) : 0;
  const near = f < 0.5 ? a : b, nearAn = an[f < 0.5 ? i : Math.min(i + 1, cols.length - 1)];
  const ground = lerp(a.ground, b.ground, f);
  const zz = z == null ? null : Math.max(z, ground);
  const at = (c: Column, key: "t" | "rh") => (zz == null ? (key === "t" ? c.t2 : c.rh2) ?? c.levels[0]?.[key] ?? null : interpAt(c.levels, Math.max(zz, c.levels[0]?.z ?? zz), key));
  let wind: Level | null = null;
  for (const l of near.levels) if (!wind || Math.abs(l.z - (zz ?? ground)) < Math.abs(wind.z - (zz ?? ground))) wind = l;
  const tv = lerpN(at(a, "t"), at(b, "t"), f), rhv = lerpN(at(a, "rh"), at(b, "rh"), f);
  return {
    km, z: zz, lat: lerp(a.sample.lat, b.sample.lat, f), lon: lerp(a.sample.lon, b.sample.lon, f), ground,
    t: tv, rh: rhv, tw: tv != null && rhv != null ? wetBulb(tv, rhv) : null, ws: wind?.ws ?? null, wd: wind?.wd ?? null,
    snowLine: nearAn?.snowLine ?? null, freezing: nearAn?.freezing ?? null, precip: near.precip ?? 0,
  };
}

/** Stabile Pseudozufallszahl 0..1 (Teilchen dürfen beim Neuzeichnen nicht springen). */
export function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Monotone kubische Kurve (Fritsch–Carlson): läuft durch alle Stützpunkte und schwingt dazwischen nie über,
 * damit Grenzlinien zwischen zwei Modellsäulen keine Höhen zeigen, die keine der beiden Säulen rechnet.
 */
export function monotonePath(pts: [number, number][], lead: "M" | "L" = "M"): string {
  const n = pts.length; if (!n) return "";
  const f = (v: number) => v.toFixed(1);
  let d = `${lead}${f(pts[0]![0])},${f(pts[0]![1])}`;
  if (n === 1) return d;
  const dx: number[] = [], s: number[] = [];
  for (let i = 0; i < n - 1; i++) { const h = pts[i + 1]![0] - pts[i]![0]; dx.push(h); s.push(h ? (pts[i + 1]![1] - pts[i]![1]) / h : 0); }
  const m: number[] = [s[0]!];
  for (let i = 1; i < n - 1; i++) { const a = s[i - 1]!, b = s[i]!; m.push(a * b <= 0 ? 0 : (2 * a * b) / (a + b)); }
  m.push(s[n - 2]!);
  for (let i = 0; i < n - 1; i++) {
    const [x1, y1] = pts[i]!, [x2, y2] = pts[i + 1]!, h = dx[i]! / 3;
    d += ` C${f(x1 + h)},${f(y1 + m[i]! * h)} ${f(x2 - h)},${f(y2 - m[i + 1]! * h)} ${f(x2)},${f(y2)}`;
  }
  return d;
}

export const AXIS_TOPS = [1500, 2000, 2500, 3000, 4000] as const;
/** Kleinste Achsenhöhe, die Gelände und höchste Schneefallgrenze der ganzen Prognose mit Reserve zeigt. */
export function autoTop(maxGround: number, maxSnowLine: number | null): number {
  const need = Math.max(maxGround + 450, (maxSnowLine ?? 0) + 300);
  return AXIS_TOPS.find((t) => t >= need) ?? 4000;
}
/** Zuschaltbare hohe Achse für Höhenströmung und Gegenstromlagen; nie Teil der Automatik. */
export const HIGH_TOP = 5000;
/** Höhenmarken der Standardansicht: alle 500 m, über 4'000 m nur noch die Tausender. */
export function simpleTicks(top: number): number[] {
  const step = top > 4000 ? 1000 : 500, out: number[] = [];
  for (let z = step; z <= top; z += step) out.push(z);
  return out;
}
export function axisTicks(top: number): number[] {
  const step = top <= 1500 ? 250 : top <= 3000 ? 500 : 1000, out: number[] = [];
  for (let z = step; z <= top; z += step) out.push(z);
  return out;
}

export type Inversion = { base: number; top: number; dT: number; /** Beginnt am Boden: Kaltluftsee. */ groundBased: boolean };
/** Schichten, in denen die Temperatur mit der Höhe zunimmt. */
export function inversionLayers(levels: Level[], ground: number, minDT = 0.5): Inversion[] {
  const a = levels.filter((l) => l.z >= ground - 1), out: Inversion[] = [];
  let start = -1;
  for (let i = 1; i <= a.length; i++) {
    const rising = i < a.length && a[i]!.t > a[i - 1]!.t + 0.1;
    if (rising && start < 0) start = i - 1;
    if (!rising && start >= 0) {
      const b = a[start]!, t = a[i - 1]!;
      if (t.t - b.t >= minDT) out.push({ base: b.z, top: t.z, dT: t.t - b.t, groundBased: b.z <= ground + 60 });
      start = -1;
    }
  }
  return out;
}

/** Schneeanteil am Boden aus der Feuchtkugeltemperatur: 100 % bei 0 °C, 50 % bei 1 °C, 0 % ab 2 °C; in 5er-Schritten. */
export function snowChance(tw: number): number {
  return Math.round(Math.max(0, Math.min(1, (2 - tw) / 2)) * 20) * 5;
}

/** Schneefallgrenze allein nach der Lufttemperatur (+1 °C), also ohne Verdunstungskühlung. */
export function dryLine(levels: Level[], ground: number): number {
  const z = crossingFromTop(levels.filter((l) => l.z >= ground - 1), (l) => l.t, 1);
  return z === null ? ground : Math.max(ground, z);
}

export type Drop = { from: number; to: number; col: number; drop: number };
/** Stärkstes Absinken der Schneefallgrenze an einer Stelle innerhalb von `window` Stunden (lines[Stunde][Säule]). */
export function strongestDrop(lines: (number | null)[][], window = 3, minDrop = 200): Drop | null {
  let best: Drop | null = null;
  for (let h = 0; h + window < lines.length; h++) {
    const a = lines[h]!, b = lines[h + window]!;
    for (let i = 0; i < a.length; i++) {
      const za = a[i], zb = b[i]; if (za == null || zb == null) continue;
      const d = za - zb;
      if (d >= minDrop && (!best || d > best.drop)) best = { from: h, to: h + window, col: i, drop: d };
    }
  }
  return best;
}

/**
 * Ortsangaben unter dem Profil: möglichst mittig unter dem Ort, nie über den Rand und nie ineinander.
 * Reicht der Platz nicht, fällt die am engsten stehende Zwischenstation weg (null); Start und Ziel bleiben immer.
 */
export function fitLabels(centers: number[], widths: number[], min: number, max: number, gap = 8): (number | null)[] {
  const out: (number | null)[] = centers.map(() => null);
  let keep = centers.map((_, i) => i);
  while (keep.length) {
    const w = keep.map((i) => widths[i] ?? 0), c = keep.map((i) => centers[i] ?? 0);
    const x = c.map((v, k) => Math.max(min, Math.min(max - w[k]!, v - w[k]! / 2)));
    for (let k = 1; k < x.length; k++) x[k] = Math.max(x[k]!, x[k - 1]! + w[k - 1]! + gap);
    const last = x.length - 1;
    if (x[last]! + w[last]! > max) {
      x[last] = max - w[last]!;
      for (let k = last - 1; k >= 0; k--) x[k] = Math.min(x[k]!, x[k + 1]! - w[k]! - gap);
    }
    if (x[0]! >= min - 0.5 || keep.length <= 2) {
      x[0] = Math.max(min, x[0]!);
      keep.forEach((i, k) => { out[i] = x[k]!; });
      return out;
    }
    let drop = 1, best = Infinity;
    for (let k = 1; k < last; k++) { const d = Math.min(c[k]! - c[k - 1]!, c[k + 1]! - c[k]!); if (d < best) { best = d; drop = k; } }
    keep = keep.filter((_, k) => k !== drop);
  }
  return out;
}

export function kmStep(total: number): number {
  return total <= 30 ? 5 : total <= 80 ? 10 : total <= 200 ? 25 : 50;
}

/** Punkt auf dem Linienzug nach `km` Wegstrecke. */
export function pointAtKm(points: LatLon[], km: number): [number, number] {
  let acc = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, len = haversineKm(a, b);
    if (km <= acc + len || i === points.length - 1) { const f = len > 0 ? Math.max(0, Math.min(1, (km - acc) / len)) : 0; return [a.lat + (b.lat - a.lat) * f, a.lon + (b.lon - a.lon) * f]; }
    acc += len;
  }
  const p = points[0]; return p ? [p.lat, p.lon] : [0, 0];
}

/**
 * Teilt die Strecke in farbige Abschnitte: jede Modellsäule färbt ihr Stück bis zur Mitte zum Nachbarn,
 * gleichfarbige Nachbarn werden zusammengelegt; Wegpunkte bleiben als Ecken erhalten.
 */
export function routeSegments(points: LatLon[], samples: Sample[], colors: string[]): { positions: [number, number][]; color: string }[] {
  if (points.length < 2 || samples.length < 2) return [];
  const corners: number[] = []; let acc = 0;
  for (let i = 1; i < points.length - 1; i++) { acc += haversineKm(points[i - 1]!, points[i]!); corners.push(acc); }
  const total = samples.at(-1)!.km, out: { positions: [number, number][]; color: string }[] = [];
  let i = 0;
  while (i < samples.length) {
    const color = colors[i] ?? DRY_COLOR; let j = i;
    while (j + 1 < samples.length && (colors[j + 1] ?? DRY_COLOR) === color) j++;
    const from = i === 0 ? 0 : (samples[i - 1]!.km + samples[i]!.km) / 2, to = j === samples.length - 1 ? total : (samples[j]!.km + samples[j + 1]!.km) / 2;
    const kms = [from, ...corners.filter((k) => k > from && k < to), to];
    out.push({ color, positions: kms.map((k) => pointAtKm(points, k)) });
    i = j + 1;
  }
  return out;
}

export type LineTrend = { dir: "down" | "up" | "steady"; /** Stunde der grössten Änderung. */ at: number; to: number };
/** Verlauf der Schneefallgrenze ab Stunde `from`: grösste Änderung innert `horizon` Stunden; unter `minChange` Metern gilt sie als gleichbleibend. */
export function lineTrend(lines: (number | null)[], from: number, horizon = 12, minChange = 150): LineTrend | null {
  const z0 = lines[from]; if (z0 == null) return null;
  let at = from, to = z0;
  for (let i = from + 1; i <= Math.min(lines.length - 1, from + horizon); i++) {
    const z = lines[i]; if (z == null) continue;
    if (Math.abs(z - z0) > Math.abs(to - z0)) { at = i; to = z; }
  }
  return Math.abs(to - z0) < minChange ? { dir: "steady", at: from, to: z0 } : { dir: to < z0 ? "down" : "up", at, to };
}

export type PlaceOutlook = { kind: Phase | "dry"; /** Erste Stunde, in der diese Art fällt. */ at: number | null };
const WINTRY: Phase[] = ["snow", "sleet", "freezing", "rain"];
/** Aussicht für einen Ort: die winterlichste Niederschlagsart am Boden innert `horizon` Stunden ab `from` (states[Stunde] = Art, null = trocken). */
export function placeOutlook(states: (Phase | null)[], from: number, horizon = 24): PlaceOutlook {
  const end = Math.min(states.length - 1, from + horizon);
  for (const kind of WINTRY) for (let i = Math.max(0, from); i <= end; i++) if (states[i] === kind) return { kind, at: i };
  return { kind: "dry", at: null };
}

const WEEKDAYS = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"] as const;
/** Tagesabschnitt in Alltagssprache, z. B. «Am Montagabend» oder «In der Nacht auf Dienstag» (ab 23 Uhr zählt die Nacht zum Folgetag). */
export function dayPart(d: Date): string {
  const h = d.getHours(), day = WEEKDAYS[d.getDay()]!;
  if (h >= 23) return `In der Nacht auf ${WEEKDAYS[(d.getDay() + 1) % 7]!}`;
  if (h < 5) return `In der Nacht auf ${day}`;
  return `Am ${day}${h < 9 ? "morgen" : h < 12 ? "vormittag" : h < 18 ? "nachmittag" : "abend"}`;
}

/** Lage relativ zur Schneefallgrenze: 0 = klar darunter, 0.5 = auf der Linie, 1 = klar darüber; die Übergangszone (mind. ±`soft` m) verläuft weich. */
export function zoneSide(z: number, line: number, low: number, high: number, soft = 120): number {
  const ease = (f: number) => { const c = Math.max(0, Math.min(1, f)); return c * c * (3 - 2 * c); };
  // Übergang höchstens ±3·soft breit: eine bis zum Boden reichende Mischzone darf die warme Fläche nicht verschlucken
  const a = Math.min(Math.max(low, line - 3 * soft), line - soft), b = Math.max(Math.min(high, line + 3 * soft), line + soft);
  return z <= line ? 0.5 * ease((z - a) / (line - a)) : 0.5 + 0.5 * ease((z - line) / (b - line));
}
/** Farbfläche der Standardansicht relativ zur Schneefallgrenze (nicht Lufttemperatur): darüber eisblau, darunter sand/bernstein,
 * nahe der Linie am kräftigsten; `wetness` 0 (trocken, deutlich dezenter) bis 1 (Niederschlag). Rückgabe r, g, b, Deckkraft 0–1. */
export function zoneRgba(z: number, line: number, low: number, high: number, wetness: number, span: number): [number, number, number, number] {
  const s = zoneSide(z, line, low, high), near = Math.exp(-Math.abs(z - line) / Math.max(1, span));
  const mix = (a: number, b: number, f: number) => a + (b - a) * f;
  const cold = [mix(92, 170, near), mix(146, 220, near), mix(214, 250, near)], warm = [mix(198, 248, near), mix(170, 196, near), mix(134, 116, near)];
  const alpha = (0.13 + 0.25 * Math.max(0, Math.min(1, wetness))) * (0.45 + 0.55 * near) * (0.55 + 0.45 * Math.abs(2 * s - 1));
  return [Math.round(mix(warm[0]!, cold[0]!, s)), Math.round(mix(warm[1]!, cold[1]!, s)), Math.round(mix(warm[2]!, cold[2]!, s)), alpha];
}
