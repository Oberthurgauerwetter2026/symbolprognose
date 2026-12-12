/** Reine Darstellungslogik des SnowCast (Überblendung, Glättung, Farben, Zusammenfassung). Getestet in snowcast-view.test.ts. */
import { analyseColumn, interpAt, type ColumnAnalysis, type Level } from "./snowcast";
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

/** Feste Farben des Diagramms (literal, damit der Bildexport sie behält). */
export const SC = {
  ink: "#0b1a30", ice: "#bfe3f7", iceSoft: "#8fc4e6", teal: "#5fd4c8", white: "#f4faff", muted: "#9db4cf", drop: "#bee6fa",
  terrainTop: "#3a4f6b", terrainBottom: "#101d33", terrainEdge: "#8ea6c4",
} as const;

export type Phase = "snow" | "sleet" | "rain";
export const WET_MM = 0.1;

/** Niederschlagsart am Boden einer Säule. */
export function groundPhase(a: ColumnAnalysis, ground: number): Phase {
  if ((a.snowLine ?? Infinity) <= ground + 30) return "snow";
  if ((a.snowLow ?? Infinity) <= ground + 30) return "sleet";
  return "rain";
}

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
    if (groundPhase(a, c.ground) === "snow") toGround++;
    const p = c.precip ?? 0; if (p > precipMax) precipMax = p;
    if (p >= WET_MM) phases.add(groundPhase(a, c.ground));
  });
  return {
    snowMin: snow.length ? Math.min(...snow) : null, snowMax: snow.length ? Math.max(...snow) : null,
    freezeMin: fr.length ? Math.min(...fr) : null, precipMax, phases: (["snow", "sleet", "rain"] as const).filter((p) => phases.has(p)),
    allToGround: hour.columns.length > 0 && toGround === hour.columns.length,
  };
}

export const fmtM = (m: number) => `${Math.round(m / 50) * 50}`.replace(/\B(?=(\d{3})+(?!\d))/g, "'");

export type SummaryIcon = "dry" | "snow" | "sleet" | "rain" | "mixed";
/** Ein Satz zur Lage entlang der Strecke, mit passendem Zeichen. */
export function sectionSummary(p: HourPreview): { icon: SummaryIcon; title: string; detail: string } {
  const line = p.snowMin == null ? null : p.snowMax != null && fmtM(p.snowMax) !== fmtM(p.snowMin) ? `${fmtM(p.snowMin)} bis ${fmtM(p.snowMax)} m` : `rund ${fmtM(p.snowMin)} m`;
  if (!p.phases.length) return {
    icon: "dry", title: "Trocken entlang der Strecke",
    detail: p.allToGround ? "Fiele Niederschlag, schneite es bis in tiefe Lagen." : line ? `Fiele Niederschlag, läge die Schneefallgrenze bei ${line}.` : "Keine Angabe zur Schneefallgrenze.",
  };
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
  t: number | null; rh: number | null; ws: number | null; wd: number | null;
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
  return {
    km, z: zz, lat: lerp(a.sample.lat, b.sample.lat, f), lon: lerp(a.sample.lon, b.sample.lon, f), ground,
    t: lerpN(at(a, "t"), at(b, "t"), f), rh: lerpN(at(a, "rh"), at(b, "rh"), f), ws: wind?.ws ?? null, wd: wind?.wd ?? null,
    snowLine: nearAn?.snowLine ?? null, freezing: nearAn?.freezing ?? null, precip: near.precip ?? 0,
  };
}

/** Stabile Pseudozufallszahl 0..1 (Teilchen dürfen beim Neuzeichnen nicht springen). */
export function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}
