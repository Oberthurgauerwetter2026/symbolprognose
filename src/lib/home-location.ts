import { distanceMeters, resolvePlace, type ResolvedPlace } from './place-name';

export interface HomeLocation {
  name: string;
  lat: number;
  lon: number;
  /** Unsicherheitsradius der Messung in Metern; fehlt bei gesuchten Orten und älteren Speicherständen. */
  accuracy?: number;
  /** Zeitpunkt der Messung. */
  fixedAt?: number;
}

/** A searched place is temporary and must never replace the last device position. */
export class HomeLocationSelection {
  device: HomeLocation | null = null;
  searched: HomeLocation | null = null;

  get value(): HomeLocation | null { return this.searched ?? this.device; }
  get manual(): boolean { return this.searched !== null; }
  choose(place: HomeLocation): HomeLocation { this.searched = place; return place; }
  reset(): HomeLocation | null { this.searched = null; return this.device; }
}

export const HOME_LOCATION_KEY = 'owt-home-location-v1';
const CACHE_LIFETIME = 7 * 24 * 60 * 60 * 1000;

export function readHomeLocation(storage: Pick<Storage, 'getItem'>, now: number): HomeLocation | null {
  try {
    const raw = storage.getItem(HOME_LOCATION_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (typeof value.name !== 'string' || !value.name.trim() ||
      !Number.isFinite(value.lat) || Math.abs(value.lat) > 90 ||
      !Number.isFinite(value.lon) || Math.abs(value.lon) > 180 ||
      !Number.isFinite(value.savedAt) || value.savedAt > now || now - value.savedAt > CACHE_LIFETIME) return null;
    const place: HomeLocation = { name: value.name, lat: value.lat, lon: value.lon };
    if (Number.isFinite(value.accuracy) && value.accuracy >= 0) place.accuracy = value.accuracy;
    if (Number.isFinite(value.fixedAt) && value.fixedAt <= now) place.fixedAt = value.fixedAt;
    return place;
  } catch { return null; }
}

export function saveHomeLocation(storage: Pick<Storage, 'setItem'>, place: HomeLocation, now: number) {
  try { storage.setItem(HOME_LOCATION_KEY, JSON.stringify({ ...place, savedAt: now })); }
  catch { /* Private browsing / full storage must never block weather. */ }
}

/** Beyond this distance the previous name says nothing about the new position. */
const SAME_AREA_M = 1000;

/** Name shown while the lookup runs: the previous name nearby, never for a position somewhere else. */
export function previousPlaceName(previous: HomeLocation | null, lat: number, lon: number): string {
  return previous && distanceMeters(previous.lat, previous.lon, lat, lon) < SAME_AREA_M ? previous.name : 'Aktueller Standort';
}

/** Official Swiss names first, then listed places and OpenStreetMap; bounded so the position never waits. */
export async function resolveHomePlace(lat: number, lon: number): Promise<ResolvedPlace | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try { return await resolvePlace(lat, lon, controller.signal); }
  catch { return null; }
  finally { clearTimeout(timeout); }
}

export async function resolveHomePlaceName(lat: number, lon: number): Promise<string | null> {
  return (await resolveHomePlace(lat, lon))?.name ?? null;
}
