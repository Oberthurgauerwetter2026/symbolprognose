/**
 * Echte Blitzbeobachtungen (Blitzortung.org) am Ort, rein und getestet. Sie stehen über dem modellbasierten Gewitter-Gate:
 * das Gate prüft, ob ein Gewitter plausibel wäre, die Ortung zeigt, dass eines da ist.
 * Ein einzelner Einschlag kann fehlgeortet sein; verlässlich sind erst mehrere nahe, frische Einschläge aus einem frischen Datenstand.
 */
export const LIGHTNING = { km: 15, minutes: 15, strikes: 2, staleMinutes: 20 } as const;
export interface NearbyLightning { fresh: boolean; count: number; nearestKm: number | null }

const rad = Math.PI / 180;
function km(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const s = Math.sin((bLat - aLat) * rad / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin((bLon - aLon) * rad / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
}

export function nearbyLightning(strikes: { t: string; lat: number; lon: number }[], generatedAt: string, lat: number, lon: number, now: number): NearbyLightning {
  const age = now - Date.parse(generatedAt);
  if (!Number.isFinite(age) || age > LIGHTNING.staleMinutes * 60_000) return { fresh: false, count: 0, nearestKm: null };
  let count = 0, nearest: number | null = null;
  for (const strike of strikes) {
    const ago = now - Date.parse(strike.t);
    if (!Number.isFinite(ago) || ago < -60_000 || ago > LIGHTNING.minutes * 60_000) continue;
    const distance = km(lat, lon, strike.lat, strike.lon);
    if (!Number.isFinite(distance) || distance > LIGHTNING.km) continue;
    count++;
    if (nearest === null || distance < nearest) nearest = distance;
  }
  return { fresh: true, count, nearestKm: nearest === null ? null : Math.round(nearest * 10) / 10 };
}

/** Veraltete oder fehlende Daten sind keine Aussage, also auch kein Gewitter. */
export const lightningObserved = (nearby: NearbyLightning | null | undefined): boolean =>
  Boolean(nearby && nearby.fresh && nearby.count >= LIGHTNING.strikes);

const isWet = (code: number) => (code >= 51 && code <= 67) || (code >= 71 && code <= 86);

/**
 * Hebt die laufende und die nächste Stunde auf Gewitter, wenn Blitze geortet sind und die Stunde ohnehin Niederschlag zeigt:
 * genau der Fall, in dem das Gate einen Gewittercode zum Schauer zurückgestuft hat. Trockene Stunden und spätere Stunden bleiben.
 */
export function liftObservedThunder(code: number, lead: number, observed: boolean): number {
  return observed && lead >= 0 && lead <= 1 && Number.isFinite(code) && isWet(code) ? 95 : code;
}
