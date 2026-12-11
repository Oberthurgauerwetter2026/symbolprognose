/**
 * Klimamonitor, Karte: Farbskala der Abweichungen und rechnerische Verteilung der Stationswerte über die Region.
 * Rein und getestet. Die Fläche ist eine Schätzung zwischen den Stationen (inverse Distanzgewichtung), keine Messung;
 * unter REGION_MIN_STATIONS Werten gibt es keine Fläche.
 */
import { REGION_MIN_STATIONS } from './climate-region';

export interface ClimateScale { /** Klassengrenzen aufsteigend; colors hat eine Farbe mehr. */ bounds: number[]; colors: [number, number, number][] }

/** Temperaturabweichung in °C, von kalt nach warm. */
export const TEMP_SCALE: ClimateScale = {
  bounds: [-7, -6, -5, -4, -3, -2, -1.5, -1, -0.5, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 7],
  colors: [[7, 30, 70], [7, 47, 107], [8, 82, 156], [33, 113, 181], [66, 146, 199], [90, 160, 205], [120, 191, 214], [170, 220, 230], [219, 245, 255], [255, 255, 255],
    [255, 224, 224], [252, 187, 170], [252, 146, 114], [251, 106, 74], [240, 60, 43], [204, 24, 30], [166, 15, 20], [120, 10, 15], [95, 0, 0]],
};
/** Niederschlag in Prozent des Bezugs, von trocken nach nass. */
export const RAIN_SCALE: ClimateScale = {
  bounds: [15, 35, 50, 65, 80, 95, 105, 120, 140, 180, 220, 300],
  colors: [[182, 106, 40], [205, 133, 63], [225, 165, 100], [245, 205, 132], [245, 224, 158], [255, 245, 186], [255, 255, 255],
    [205, 255, 205], [153, 244, 178], [83, 189, 159], [110, 170, 200], [5, 112, 176], [2, 56, 88]],
};

const rgb = (c: readonly [number, number, number]) => `rgb(${c[0]},${c[1]},${c[2]})`;
const classOf = (s: ClimateScale, v: number) => { let i = 0; while (i < s.bounds.length && v >= (s.bounds[i] ?? Infinity)) i++; return i; };
/** Farbe der Klasse, in die der Wert fällt (Legende, Stationspunkte). */
export function classColor(s: ClimateScale, v: number): string { return rgb(s.colors[classOf(s, v)] ?? [128, 128, 128]); }

/** Mitte jeder Klasse; die beiden offenen Randklassen sitzen eine halbe Nachbarbreite ausserhalb. */
function centres(s: ClimateScale): number[] {
  const b = s.bounds, n = b.length, first = b[0] ?? 0, last = b[n - 1] ?? 0;
  return s.colors.map((_, i) => i === 0 ? first - ((b[1] ?? first) - first) / 2 : i === n ? last + (last - (b[n - 2] ?? last)) / 2 : ((b[i - 1] ?? 0) + (b[i] ?? 0)) / 2);
}
/** Stufenlose Farbe für die Fläche: zwischen den Klassenmitten gemischt, damit kleine Unterschiede sichtbar bleiben. */
export function smoothColor(s: ClimateScale, v: number): [number, number, number] {
  const c = centres(s), last = s.colors.length - 1;
  let i = 0;
  while (i < last && v > (c[i + 1] ?? Infinity)) i++;
  const a = s.colors[i] ?? [128, 128, 128], b = s.colors[Math.min(last, i + 1)] ?? a, lo = c[i] ?? 0, hi = c[i + 1] ?? lo;
  const t = hi > lo ? Math.min(1, Math.max(0, (v - lo) / (hi - lo))) : 0;
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
}

export interface FieldPoint { lat: number; lon: number; value: number }
const KM_LAT = 110.57, KM_LON = 111.32 * Math.cos(47.55 * Math.PI / 180), CORE_KM = 1.5;

/**
 * Geschätzter Wert an einem Ort: inverse Distanzgewichtung (Quadrat) aller Stationen, mit kleinem Kernradius,
 * damit eine Station keinen Nadelstich erzeugt. Liegt immer zwischen kleinstem und grösstem Stationswert.
 */
export function fieldValue(points: FieldPoint[], lat: number, lon: number): number | null {
  if (points.length < REGION_MIN_STATIONS) return null;
  let sum = 0, weight = 0;
  for (const p of points) {
    const dx = (p.lon - lon) * KM_LON, dy = (p.lat - lat) * KM_LAT, w = 1 / (dx * dx + dy * dy + CORE_KM * CORE_KM);
    sum += w * p.value; weight += w;
  }
  return sum / weight;
}
