/** Fällt der Radar-Niederschlag bis zum Boden? Trockene Schichten darunter lassen ihn verdunsten (Fallstreifen). */
import { lv95ToWgs84 } from './current-conditions';
import type { PointSample, PrecipPhase } from './point-nowcast';
import { SCALE } from './radar-palette';
import { distanceKm } from './weather-overview';

export interface LayerStation { id: string; lat: number; lon: number; altitude: number; humidity: number; rain: number | null; /** Regensumme der letzten 30 Minuten, wo die Quelle sie führt. */ rain30?: number | null; t: number; temperature?: number | null; frostHours?: number | null }
export interface ModelLayer { altitude: number; humidity: number; temperature?: number }

const MINUTE = 60_000;
/** Ab dieser Radarstärke feuchtet der Niederschlag die Luft rasch an und erreicht den Boden. */
const STRONG_MMH = 2;
/** Schnee sublimiert leichter als Regen verdunstet. */
/** Darunter muss ein Regenmesser in der Nähe den Radarregen bestätigen. */
const WEAK_MMH = 1;
const DRY_LIMIT: Partial<Record<PrecipPhase, number>> = { snow: 75, sleet: 75, rain: 75 };

/** Niederschlagsstärke eines Radarbild-Pixels: nächste Stufe der Kodier-Farbskala. */
export function rateFromRgb(r: number, g: number, b: number): number | null {
  let best: number | null = null, bestDistance = Infinity;
  for (const step of SCALE) {
    const distance = (step.rgb[0] - r) ** 2 + (step.rgb[1] - g) ** 2 + (step.rgb[2] - b) ** 2;
    if (distance < bestDistance) { bestDistance = distance; best = step.mmh; }
  }
  return best;
}

/** Stärke des ersten Niederschlags am Ort ab jetzt; ohne Angabe keine Aussage. */
export function firstWetRate(samples: PointSample[], now: number): number | null {
  const wet = samples.filter(s => s.t >= now - 5 * MINUTE && s.phase !== null && s.phase !== 'dry').sort((a, b) => a.t - b.t)[0];
  return wet?.rate ?? null;
}

interface MchFeature { id?: unknown; geometry?: { coordinates?: unknown }; properties?: { value?: unknown; reference_ts?: unknown; altitude?: unknown } }
const features = (doc: unknown): MchFeature[] => {
  const list = (doc as { features?: unknown } | null)?.features;
  return Array.isArray(list) ? list as MchFeature[] : [];
};

/** Feuchte-Stationen der Ostschweiz mit ihrer Höhe; die 10-Minuten-Regenmenge nur vom selben Messzeitraum. */
export function parseLayerStations(humidity: unknown, rain: unknown, temperature?: unknown): LayerStation[] {
  const index = (doc: unknown) => {
    const map = new Map<string, { value: number; t: number }>();
    for (const f of features(doc)) {
      const value = f.properties?.value, t = Date.parse(String(f.properties?.reference_ts));
      if (typeof f.id === 'string' && typeof value === 'number' && Number.isFinite(value) && Number.isFinite(t)) map.set(f.id, { value, t });
    }
    return map;
  };
  const fallen = index(rain), warmth = index(temperature);
  const out: LayerStation[] = [];
  for (const f of features(humidity)) {
    const coords = f.geometry?.coordinates, value = f.properties?.value, t = Date.parse(String(f.properties?.reference_ts));
    const altitude = Number(f.properties?.altitude);
    if (typeof f.id !== 'string' || !Array.isArray(coords) || typeof value !== 'number' || !Number.isFinite(value) || !Number.isFinite(t) || !Number.isFinite(altitude)) continue;
    const east = Number(coords[0]), north = Number(coords[1]);
    if (!(east >= 2_690_000 && east <= 2_775_000 && north >= 1_225_000 && north <= 1_295_000)) continue;
    const wet = fallen.get(f.id), air = warmth.get(f.id);
    out.push({ id: f.id, ...lv95ToWgs84(east, north), altitude, humidity: value, rain: wet && Math.abs(wet.t - t) <= 20 * MINUTE ? wet.value : null, t,
      ...(temperature !== undefined ? { temperature: air && Math.abs(air.t - t) <= 20 * MINUTE ? air.value : null } : {}) });
  }
  return out;
}

/** Modellfeuchte und -temperatur auf 925 und 850 hPa (rund 800 und 1500 m) der laufenden Stunde aus einer Open-Meteo-Antwort. */
export function parseModelLayers(doc: unknown, now: number): ModelLayer[] | null {
  const hourly = (doc as { hourly?: Record<string, unknown> } | null)?.hourly;
  const time = hourly?.['time'];
  if (!hourly || !Array.isArray(time)) return null;
  let index = -1;
  time.forEach((value, i) => { if (typeof value === 'number' && value * 1000 <= now && now - value * 1000 < 90 * MINUTE) index = i; });
  if (index < 0) return null;
  const layers: ModelLayer[] = [];
  for (const level of [925, 850]) {
    const altitude = (hourly[`geopotential_height_${level}hPa`] as unknown[] | undefined)?.[index];
    const humidity = (hourly[`relative_humidity_${level}hPa`] as unknown[] | undefined)?.[index];
    const temperature = (hourly[`temperature_${level}hPa`] as unknown[] | undefined)?.[index];
    if (typeof altitude === 'number' && Number.isFinite(altitude) && typeof humidity === 'number' && Number.isFinite(humidity)) layers.push({ altitude, humidity, ...(typeof temperature === 'number' && Number.isFinite(temperature) ? { temperature } : {}) });
  }
  return layers.length ? layers : null;
}

/**
 * Messung vor Modell: Stationen in der Nähe liefern die Feuchte auf ihrer Höhe, das Modell füllt nur die Höhen dazwischen.
 * Ohne Angaben, bei kräftigem Niederschlag oder wenn eine nahe Station Regen misst, gilt die Radaraussage.
 */
export function dryLayerBelow(input: { phase: PrecipPhase; rate: number | null; lat: number; lon: number; now: number; stations: LayerStation[]; model: ModelLayer[] | null }): boolean {
  const limit = DRY_LIMIT[input.phase];
  if (limit === undefined || (input.rate !== null && input.rate >= STRONG_MMH)) return false;
  const near = input.stations
    // Über 1800 m liegt die Station oft über der Wolke (Hochnebel) und sagt nichts über die Luft darunter.
    .filter(s => input.now - s.t >= 0 && input.now - s.t <= 30 * MINUTE && s.altitude <= 1800)
    .map(station => ({ station, distance: distanceKm(input.lat, input.lon, station) }))
    // Tieflandstationen gelten nur lokal, Höhenstationen stehen für die Luftschicht der ganzen Region.
    .filter(entry => entry.distance <= (entry.station.altitude >= 650 ? 45 : 20));
  if (near.some(entry => entry.station.altitude < 900 && entry.distance <= 12 && (entry.station.rain ?? 0) > 0)) return false;
  const levels: ModelLayer[] = near.map(entry => ({ altitude: entry.station.altitude, humidity: entry.station.humidity }));
  const measured = levels.map(level => level.altitude);
  for (const layer of input.model ?? []) {
    if (layer.altitude >= 600 && layer.altitude <= 1800 && measured.every(altitude => Math.abs(altitude - layer.altitude) > 250)) levels.push(layer);
  }
  return levels.some(level => level.humidity <= limit);
}

/**
 * Schwacher Radarregen über dem Ort, aber kein Regenmesser in der Nähe misst etwas: Er erreicht den Boden nicht.
 * Nur Regen (ungeheizte Messer erfassen Schnee nicht), nur bei bekannter schwacher Stärke und nur mit genügend frischen Messern;
 * sonst gilt die Radaraussage.
 */
export function rainUnconfirmed(input: { phase: PrecipPhase; rate: number | null; lat: number; lon: number; now: number; stations: LayerStation[] }): boolean {
  if (input.phase !== 'rain' || input.rate === null || input.rate >= WEAK_MMH) return false;
  const gauges = input.stations
    .filter(s => input.now - s.t >= 0 && input.now - s.t <= 30 * MINUTE && s.altitude < 900 && (s.rain30 ?? s.rain) !== null && !(typeof s.temperature === 'number' && s.temperature <= 1))
    .map(station => ({ fallen: station.rain30 ?? station.rain ?? 0, distance: distanceKm(input.lat, input.lon, station) }))
    .filter(entry => entry.distance <= 15);
  if (gauges.some(entry => entry.fallen > 0)) return false;
  return gauges.length >= 2 || gauges.some(entry => entry.distance <= 5);
}
