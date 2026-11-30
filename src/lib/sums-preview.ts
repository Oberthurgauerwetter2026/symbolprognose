import { blendStations } from './station-blend';
import type { PastSums } from './precip-past.functions';

/**
 * Daten des Kachel-Standbilds «Regen & Schnee»: dieselbe Fläche, die die
 * Summenkarte beim Öffnen zeigt (gefallener Regen der letzten 12 h), auf den
 * Kachelausschnitt zugeschnitten – die Startseite lädt nicht alle Zeitfenster.
 */
export const SUMS_PREVIEW_HOURS = 12;

export interface SumsSurface { gridLat: number[]; gridLon: number[]; values: number[] }
export interface LatLonBox { minLat: number; maxLat: number; minLon: number; maxLon: number }

/** Radar-Analyse mit eigenen Stationen nachgeeicht; fehlen mehr als 25 % der Stunden, die Modellfläche. */
export function pastRainSurface(data: Pick<PastSums, 'gridLat' | 'gridLon' | 'rain' | 'radar' | 'stations'>, hours: number): SumsSurface {
  const radar = data.radar, field = radar?.rain[hours];
  if (radar && field && (radar.missingHours[hours] ?? 0) <= hours * 0.25) {
    const own = data.stations.flatMap(s => {
      const value = s.rain[hours];
      return s.source === 'own' && value != null ? [{ lat: s.lat, lon: s.lon, value }] : [];
    });
    return { gridLat: radar.gridLat, gridLon: radar.gridLon, values: blendStations(field, radar.gridLat, radar.gridLon, own) };
  }
  return { gridLat: data.gridLat, gridLon: data.gridLon, values: data.rain[hours] ?? [] };
}

/** Schneidet ein zeilenweise (Breite × Länge) gespeichertes Feld auf einen Ausschnitt samt Randzellen zu. */
export function cropGrid(surface: SumsSurface, box: LatLonBox, margin = 3): SumsSurface {
  const { gridLat, gridLon, values } = surface;
  const nLon = gridLon.length;
  if (values.length !== gridLat.length * nLon) return { gridLat: [], gridLon: [], values: [] };
  const range = (axis: number[], min: number, max: number): [number, number] | null => {
    let first = -1, last = -1;
    for (let i = 0; i < axis.length; i++) if (axis[i]! >= min && axis[i]! <= max) { if (first < 0) first = i; last = i; }
    return first < 0 ? null : [Math.max(0, first - margin), Math.min(axis.length - 1, last + margin)];
  };
  const lat = range(gridLat, box.minLat, box.maxLat), lon = range(gridLon, box.minLon, box.maxLon);
  if (!lat || !lon) return { gridLat: [], gridLon: [], values: [] };
  const out: number[] = [];
  for (let i = lat[0]; i <= lat[1]; i++) for (let j = lon[0]; j <= lon[1]; j++) out.push(values[i * nLon + j]!);
  return { gridLat: gridLat.slice(lat[0], lat[1] + 1), gridLon: gridLon.slice(lon[0], lon[1] + 1), values: out };
}
