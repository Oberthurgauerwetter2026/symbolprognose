import { localPlaceName, nominatimPlaceName, nominatimReverseUrl } from './place-name';

export interface HomeLocation {
  name: string;
  lat: number;
  lon: number;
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
export const HOME_POSITION_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  maximumAge: 10 * 60 * 1000,
  timeout: 6000,
};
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
    return { name: value.name, lat: value.lat, lon: value.lon };
  } catch { return null; }
}

export function saveHomeLocation(storage: Pick<Storage, 'setItem'>, place: HomeLocation, now: number) {
  try { storage.setItem(HOME_LOCATION_KEY, JSON.stringify({ ...place, savedAt: now })); }
  catch { /* Private browsing / full storage must never block weather. */ }
}

/** Call only after hydration. Reusing a name never reuses the old coordinates. */
export function previousPlaceName(previous: HomeLocation | null, lat: number, lon: number): string {
  return previous && Math.abs(previous.lat - lat) < 0.001 && Math.abs(previous.lon - lon) < 0.001
    ? previous.name : 'Aktueller Standort';
}

/** Listed Oberthurgau places answer without a request; otherwise one bounded OpenStreetMap lookup. */
export async function resolveHomePlaceName(lat: number, lon: number): Promise<string | null> {
  const local = localPlaceName(lat, lon);
  if (local) return local;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(nominatimReverseUrl(lat, lon), { signal: controller.signal });
    if (!response.ok) return null;
    return nominatimPlaceName(await response.json(), lat, lon);
  } catch { return null; }
  finally { clearTimeout(timeout); }
}
