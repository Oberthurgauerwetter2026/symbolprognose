/** IST-Zustand am Ort: Radar entscheidet über Niederschlag, die Sonnenscheinmessung über die Bewölkung, das Modell füllt nur Lücken. */
import type { PointOutlook, PrecipPhase } from './point-nowcast';
import { distanceKm } from './weather-overview';
import { FOG_ENGINE_ENABLED, FOG_LABELS, fogKindOfWmo, mchFogKind, type FogKind } from './fog-engine';
import { mchMeaning } from './mch-codes';

export type NowKind = 'clear' | 'mostly-clear' | 'partly-cloudy' | 'cloudy' | FogKind | 'rain' | 'sleet' | 'snow' | 'freezing-rain' | 'thunder';
/** `derived`: aus Stationsmessungen abgeleitet (Nebel/Hochnebel), keine direkte Beobachtung. */
export type NowCondition = { kind: NowKind; source: 'radar' | 'station' | 'webcam' | 'derived' | 'lightning' } | { kind: 'model'; source: 'model' };
export interface SunStation { id: string; name: string; lat: number; lon: number; altitude: number; minutes: number; humidity: number | null; t: number; radiation?: { watts: number; t: number } }

export const NOW_LABELS: Record<NowKind, string> = {
  clear: 'Klar', 'mostly-clear': 'Heiter', 'partly-cloudy': 'Wechselnd bewölkt', cloudy: 'Bewölkt', ...FOG_LABELS,
  rain: 'Regen', sleet: 'Schneeregen', snow: 'Schnee', 'freezing-rain': 'Gefrierender Regen', thunder: 'Gewitter',
};

const MINUTE = 60_000;

/** Text zum MeteoSchweiz-Symbol der Lokalprognose: Symbol und Beschriftung stammen so aus demselben Code. */
export function mchSymbolLabel(mchCode: number | null | undefined): string | null {
  if (typeof mchCode !== 'number' || !Number.isFinite(mchCode) || mchCode < 1) return null;
  const code = mchCode >= 100 ? mchCode - 100 : mchCode;
  if (code === 1) return 'Klar';
  if (code === 2 || code === 26) return 'Heiter';
  const fog = mchFogKind(code);
  if (fog) return FOG_ENGINE_ENABLED ? FOG_LABELS[fog] : fog === 'stratus' ? 'Wechselnd bewölkt' : 'Bewölkt';
  if (code === 3 || code === 4) return 'Wechselnd bewölkt';
  const meaning = mchMeaning(code);
  if (meaning?.thunder) return 'Gewitter';
  if (meaning?.precip === 'rain') return meaning.light ? 'Leichter Regen' : 'Regen';
  if (meaning?.precip === 'snow') return 'Schnee';
  if (meaning?.precip === 'sleet') return 'Schneeregen';
  return 'Bewölkt';
}

/** Was das Radar jetzt am Punkt misst; ohne verlässlichen Ausblick keine Aussage. */
export function radarPhaseNow(outlook: PointOutlook | null): PrecipPhase | null {
  if (!outlook) return null;
  if (outlook.phase === 'dry') return 'dry';
  return outlook.trend !== undefined || outlook.minutes === 0 ? outlook.phase : 'dry';
}

/** Nächste Tiefland-Station mit frischer Sonnenscheinmessung; Bergstationen stehen über dem Nebel. */
export function nearestSunStation(stations: SunStation[], lat: number, lon: number, now: number): SunStation | null {
  return stations
    .filter(s => Number.isFinite(s.minutes) && s.altitude <= 900 && now - s.t >= 0 && now - s.t <= 30 * MINUTE)
    .map(station => ({ station, distance: distanceKm(lat, lon, station) }))
    .filter(entry => entry.distance <= 25)
    .sort((a, b) => a.distance - b.distance)[0]?.station ?? null;
}

/** Sonnenhöhe in Grad über dem Horizont (Näherung, auf etwa ein halbes Grad genau). */
export function sunElevation(lat: number, lon: number, now: number): number {
  const rad = Math.PI / 180;
  const days = now / 86_400_000 - 10957.5;
  const mean = (357.529 + 0.98560028 * days) * rad;
  const ecliptic = (280.459 + 0.98564736 * days) * rad + (1.915 * Math.sin(mean) + 0.02 * Math.sin(2 * mean)) * rad;
  const obliquity = (23.439 - 0.00000036 * days) * rad;
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(ecliptic));
  const ascension = Math.atan2(Math.cos(obliquity) * Math.sin(ecliptic), Math.cos(ecliptic));
  const sidereal = (280.46061837 + 360.98564736629 * days + lon) * rad;
  const hourAngle = sidereal - ascension;
  return Math.asin(Math.sin(lat * rad) * Math.sin(declination) + Math.cos(lat * rad) * Math.cos(declination) * Math.cos(hourAngle)) / rad;
}

/** Haurwitz clear-sky horizontal irradiance (W/m²); near-horizon results are not evidence. */
export function clearSkyRadiation(elevation: number): number {
  if (!Number.isFinite(elevation) || elevation < 2) return 0;
  const sine = Math.sin(elevation * Math.PI / 180);
  return 1098 * sine * Math.exp(-0.059 / sine);
}

/** Weak radiation never proves sunshine. Low sun needs agreement of two nearby lowland stations. */
export function radiationOvercast(stations: SunStation[], lat: number, lon: number, now: number): boolean {
  const candidates = stations.filter(s => s.altitude <= 900 && distanceKm(lat, lon, s) <= 15)
    .map(s => {
      const r = s.radiation;
      if (!r || !Number.isFinite(r.watts) || r.watts < 0 || now - r.t < 0 || now - r.t > 20 * MINUTE
        || Math.abs(s.t - r.t) > 5 * MINUTE || !Number.isFinite(s.minutes)) return null;
      // Both measurements are means over the preceding ten minutes, not instantaneous values.
      const elevation = sunElevation(s.lat, s.lon, r.t - 5 * MINUTE);
      const clear = clearSkyRadiation(elevation);
      if (clear < 15) return null;
      return { id: s.id, lowSun: elevation < 10, overcast: s.minutes === 0 && r.watts / clear <= 0.45 };
    }).filter(s => s !== null);
  // A sunny nearby station contradicts a regional low-sun/cloud claim.
  if (candidates.some(s => !s.overcast)) return false;
  const unique = new Map(candidates.map(s => [s.id, s]));
  return [...unique.values()].some(s => !s.lowSun) || unique.size >= 2;
}

const isWet = (code: number) => (code >= 51 && code <= 67) || (code >= 71 && code <= 86) || code >= 95;

/**
 * Messung vor Modell: Niederschlag nur aus dem Radar, Sonne/Wolken aus der 10-Minuten-Sonnenscheindauer.
 * Bei tiefer Sonne beweist fehlender Sonnenschein keine Wolken; nachts bleibt die Bewölkung beim Modell.
 */
export function observedCondition(input: { modelCode: number | null; radarNow: PrecipPhase | null; sun: Pick<SunStation, 'minutes' | 'humidity'> | null; elevation: number; aloft?: boolean; radiationOvercast?: boolean; webcam?: 'sunny' | 'clear' | 'fog' | null; fog?: FogKind | null; lightning?: boolean }): NowCondition | null {
  const { modelCode, radarNow, sun, elevation } = input;
  if (radarNow && radarNow !== 'dry') {
    // Niederschlag nur in der Höhe: darunter ist es bedeckt, am Boden fällt (noch) nichts.
    if (input.aloft && radarNow !== 'freezing-rain') return { kind: 'cloudy', source: 'radar' };
    // Geortete Blitze gehen dem Modell vor: auch wenn das Gewitter-Gate den Modellcode zum Schauer zurückgestuft hat.
    if (input.lightning && (radarNow === 'rain' || radarNow === 'sleet')) return { kind: 'thunder', source: 'lightning' };
    return { kind: radarNow === 'rain' && modelCode !== null && modelCode >= 95 ? 'thunder' : radarNow, source: 'radar' };
  }
  const modelWet = modelCode !== null && isWet(modelCode);
  // Ohne Radar lässt sich ein vom Modell gemeldeter Niederschlag nicht widerlegen.
  if (radarNow === null && modelWet) return { kind: 'model', source: 'model' };
  if (elevation >= 5 && input.webcam) {
    return { kind: input.webcam === 'fog' ? 'fog' : input.webcam === 'sunny' ? 'clear' : 'mostly-clear', source: 'webcam' };
  }
  // Aus Stationen abgeleiteter Nebel/Hochnebel: nie gegen gemessenen Sonnenschein, nachts die einzige Messaussage.
  const fog = input.fog ?? null;
  if (sun && elevation > 0) {
    if (sun.minutes >= 8) return { kind: modelCode === 0 ? 'clear' : 'mostly-clear', source: 'station' };
    if (fog === 'fog-sun') return { kind: fog, source: 'derived' };
    if (sun.minutes >= 3) return { kind: 'partly-cloudy', source: 'station' };
    if (fog) return { kind: fog, source: 'derived' };
    if (input.radiationOvercast) return { kind: 'cloudy', source: 'station' };
    if (elevation >= 10) {
      const model = fogKindOfWmo(modelCode);
      const foggy = (sun.humidity !== null && sun.humidity >= 97) || model === 'fog' || model === 'freezing-fog';
      return { kind: foggy ? 'fog' : model === 'stratus' ? 'stratus' : 'cloudy', source: 'station' };
    }
  } else if (fog && fog !== 'fog-sun') return { kind: fog, source: 'derived' };
  if (radarNow === 'dry' && modelWet) return { kind: 'cloudy', source: 'radar' };
  return modelCode === null ? null : { kind: 'model', source: 'model' };
}

/** Schweizer Landeskoordinaten (LV95) in Breite/Länge, Näherungsformel von swisstopo (Metergenauigkeit). */
export function lv95ToWgs84(east: number, north: number): { lat: number; lon: number } {
  const y = (east - 2_600_000) / 1_000_000, x = (north - 1_200_000) / 1_000_000;
  const lon = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y * y * y;
  const lat = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.014 * x * x * x;
  return { lat: lat * 100 / 36, lon: lon * 100 / 36 };
}

interface MchFeature { id?: unknown; geometry?: { coordinates?: unknown }; properties?: { station_name?: unknown; value?: unknown; reference_ts?: unknown; altitude?: unknown } }
/** Stationen der Ostschweiz aus den MeteoSchweiz-Messwertkarten; Feuchte nur vom selben Messzeitraum. */
export function parseSunStations(sunshine: unknown, humidity: unknown, radiation?: unknown): SunStation[] {
  const features = (doc: unknown): MchFeature[] => {
    const list = (doc as { features?: unknown } | null)?.features;
    return Array.isArray(list) ? list as MchFeature[] : [];
  };
  const moist = new Map<string, { value: number; t: number }>();
  for (const f of features(humidity)) {
    const value = f.properties?.value, t = Date.parse(String(f.properties?.reference_ts));
    if (typeof f.id === 'string' && typeof value === 'number' && Number.isFinite(value) && Number.isFinite(t)) moist.set(f.id, { value, t });
  }
  const irradiance = new Map<string, { watts: number; t: number }>();
  for (const f of features(radiation)) {
    const watts = f.properties?.value, t = Date.parse(String(f.properties?.reference_ts));
    if (typeof f.id === 'string' && typeof watts === 'number' && Number.isFinite(watts) && watts >= 0 && Number.isFinite(t)) irradiance.set(f.id, { watts, t });
  }
  const out: SunStation[] = [];
  for (const f of features(sunshine)) {
    const coords = f.geometry?.coordinates, value = f.properties?.value, t = Date.parse(String(f.properties?.reference_ts));
    if (typeof f.id !== 'string' || !Array.isArray(coords) || typeof value !== 'number' || !Number.isFinite(value) || !Number.isFinite(t)) continue;
    const east = Number(coords[0]), north = Number(coords[1]);
    if (!(east >= 2_690_000 && east <= 2_775_000 && north >= 1_225_000 && north <= 1_295_000)) continue;
    const altitude = Number(f.properties?.altitude);
    const wet = moist.get(f.id);
    const measuredRadiation = irradiance.get(f.id);
    out.push({ id: f.id, name: typeof f.properties?.station_name === 'string' ? f.properties.station_name : f.id, ...lv95ToWgs84(east, north),
      altitude: Number.isFinite(altitude) ? altitude : Infinity, minutes: value, humidity: wet && Math.abs(wet.t - t) <= 20 * MINUTE ? wet.value : null, t,
      ...(measuredRadiation ? { radiation: measuredRadiation } : {}) });
  }
  return out;
}
