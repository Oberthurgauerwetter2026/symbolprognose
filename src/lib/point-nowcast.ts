export type PrecipPhase = 'dry' | 'rain' | 'sleet' | 'snow' | 'freezing-rain';
export type PointSample = { t: number; phase: PrecipPhase | null; rate?: number };
export type PointOutlook = { phase: PrecipPhase; minutes: number; horizon: number; trend?: 'ending' | 'continuing' };
export type PointRadarFrame = { t: number; url: string; bbox?: PointRadarData['bbox']; shifted?: boolean };
export type PointRadarData = {
  sourceT: number;
  bbox: { minLat: number; maxLat: number; minLon: number; maxLon: number };
  frames: PointRadarFrame[];
  phaseUrl?: string;
  measurementUrl?: string;
  /** Höhenwind zur Messung; begrenzt im Trocken-Rückfall die angenommene Anzugsgeschwindigkeit. */
  steeringKmh?: number;
};
const MINUTE = 60_000;
/** Älter gilt die Messung als veraltet; der Nowcast reicht 120 Min. ab Messung, die Veröffentlichung braucht bis zu 15 Min. */
export const MAX_OBSERVATION_AGE = 30 * MINUTE;

/** Native categorical PNG alpha, identical to the radar's phase codes. */
export function pointPhase(alpha: number): PrecipPhase {
  if (alpha === 0) return 'dry';
  if (Math.abs(alpha - 200) <= 3) return 'freezing-rain';
  if (Math.abs(alpha - 215) <= 3) return 'snow';
  if (Math.abs(alpha - 230) <= 3) return 'sleet';
  return 'rain';
}

/** No dry claim without uninterrupted, fresh measured/advected coverage. */
export function pointOutlook(samples: PointSample[], sourceT: number, now: number): PointOutlook | null {
  if (!Number.isFinite(sourceT) || now - sourceT > MAX_OBSERVATION_AGE || sourceT > now) return null;
  const slots = samples.filter(s => s.t >= now - 5 * MINUTE && s.t <= now + 65 * MINUTE).sort((a, b) => a.t - b.t);
  const first = slots[0];
  if (!first || first.t > now + 5 * MINUTE || first.phase === null) return null;
  if (first.phase !== 'dry' && first.t <= now) {
    let previous = first;
    let dryStart: number | null = null;
    for (const sample of slots) {
      if (sample.phase === null || sample.t - previous.t > 5 * MINUTE) break;
      previous = sample;
      if (sample.phase === 'dry') {
        dryStart ??= sample.t;
        // Confirm at least ten dry minutes, not a single transient dry pixel.
        if (sample.t - dryStart >= 10 * MINUTE && dryStart <= now + 60 * MINUTE) {
          return { phase: first.phase, minutes: Math.max(0, Math.round((dryStart - now) / MINUTE / 5) * 5), horizon: 60, trend: 'ending' };
        }
      } else {
        dryStart = null;
      }
    }
    return { phase: first.phase, minutes: 0, horizon: 60,
      ...(previous.t - now >= 30 * MINUTE && dryStart === null ? { trend: 'continuing' as const } : {}) };
  }
  let previous = first;
  for (const sample of slots) {
    if (sample.phase === null || sample.t - previous.t > 5 * MINUTE) break;
    const minutes = Math.max(0, Math.round((sample.t - now) / MINUTE / 5) * 5);
    if (sample.phase !== 'dry' && sample.t <= now + 60 * MINUTE) return { phase: sample.phase, minutes, horizon: 60 };
    previous = sample;
  }
  const covered = previous.t - now;
  if (covered >= 60 * MINUTE) return { phase: 'dry', minutes: 0, horizon: 60 };
  if (covered >= 30 * MINUTE) return { phase: 'dry', minutes: 0, horizon: 30 };
  return null;
}

/** Hide only a confirmed dry outlook on home; unavailable data is not a dry claim. */
export function showHomeRadarOutlook(outlook: PointOutlook | null): boolean {
  return outlook?.phase !== 'dry';
}

/** `aloft`: trockene Luft unter dem Niederschlag, er erreicht den Boden nur vielleicht; gefrierender Regen wird nie abgeschwächt. `ice`: Regen auf Frost, Untergrund aber nicht sicher gefroren. */
export function pointOutlookLabel(outlook: PointOutlook | null, hint: { aloft?: boolean; drizzle?: boolean; ice?: boolean } = {}): string {
  if (!outlook) return 'Radar-Ausblick nicht verfügbar';
  if (outlook.phase === 'dry') return `Trocken in den nächsten ${outlook.horizon} Min.`;
  const names = { rain: 'Regen', sleet: 'Schneeregen', snow: 'Schnee', 'freezing-rain': 'Gefrierender Regen' };
  if (outlook.trend === 'ending') return `Trocken in ca. ${outlook.minutes} Min.`;
  if (hint.aloft && outlook.phase !== 'freezing-rain') {
    const possible = outlook.phase === 'snow' ? 'Flocken' : outlook.phase === 'rain' && hint.drizzle ? 'Niesel' : names[outlook.phase];
    return outlook.trend === undefined && outlook.minutes > 0 ? `${possible} möglich in ca. ${outlook.minutes} Min.` : `${possible} möglich`;
  }
  const ice = hint.ice && outlook.phase === 'rain' ? ' (Glatteis lokal möglich)' : '';
  if (outlook.trend === 'continuing') return `${names[outlook.phase]} hält vorerst an${ice}`;
  return (outlook.minutes === 0 ? `${names[outlook.phase]} aktuell` : `${names[outlook.phase]} in ca. ${outlook.minutes} Min.`) + ice;
}

/** Conservative distance to precipitation OR the image edge; inspect every native pixel. */
export function radarDryRadiusKm(rgba: Uint8ClampedArray, width: number, height: number, bbox: PointRadarData['bbox'], location: { lat: number; lon: number }): number | null {
  if (width < 2 || height < 2 || rgba.length !== width * height * 4 ||
    ![location.lat, location.lon, bbox.minLat, bbox.maxLat, bbox.minLon, bbox.maxLon].every(Number.isFinite) ||
    bbox.maxLat <= bbox.minLat || bbox.maxLon <= bbox.minLon ||
    location.lat <= bbox.minLat || location.lat >= bbox.maxLat || location.lon <= bbox.minLon || location.lon >= bbox.maxLon) return null;
  const latKm = 111.32;
  const lonKm = latKm * Math.cos(Math.max(Math.abs(bbox.minLat), Math.abs(bbox.maxLat)) * Math.PI / 180);
  if (lonKm <= 0) return null;
  let radius = Math.min((location.lat - bbox.minLat) * latKm, (bbox.maxLat - location.lat) * latKm,
    (location.lon - bbox.minLon) * lonKm, (bbox.maxLon - location.lon) * lonKm);
  const dx = (bbox.maxLon - bbox.minLon) * lonKm / (width - 1);
  const dy = (bbox.maxLat - bbox.minLat) * latKm / (height - 1);
  const pixelMargin = Math.hypot(dx, dy) / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = rgba[(y * width + x) * 4 + 3];
      if (alpha === undefined) return null;
      if (alpha === 0) continue;
      const east = (bbox.minLon - location.lon) * lonKm + x * dx;
      const north = (bbox.maxLat - location.lat) * latKm - y * dy;
      radius = Math.min(radius, Math.max(0, Math.hypot(east, north) - pixelMargin));
    }
  }
  return Math.max(0, radius - pixelMargin);
}

/** Angenommene Anzugsgeschwindigkeit ohne Nowcast: doppelter Höhenwind plus 15 km/h Reserve (25–100 km/h); ohne bekannten Wind 100 km/h. */
export function approachSpeedKmh(steeringKmh?: number | null): number {
  if (steeringKmh === undefined || steeringKmh === null || !Number.isFinite(steeringKmh) || steeringKmh < 0) return 100;
  return Math.min(100, Math.max(25, 2 * steeringKmh + 15));
}

/** Dry fallback only for absent nowcasts; approach speed from the steering wind (100 km/h when unknown), including observation age. */
export function regionalDryOutlook(radiusKm: number | null, sourceT: number, now: number, steeringKmh?: number | null): PointOutlook | null {
  if (radiusKm === null || !Number.isFinite(radiusKm) || !Number.isFinite(sourceT) || !Number.isFinite(now) || sourceT > now || now - sourceT > MAX_OBSERVATION_AGE) return null;
  const ageMinutes = (now - sourceT) / MINUTE;
  const speed = approachSpeedKmh(steeringKmh);
  for (const horizon of [60, 30]) {
    if (radiusKm >= (horizon + ageMinutes) * speed / 60) return { phase: 'dry', minutes: 0, horizon };
  }
  return null;
}