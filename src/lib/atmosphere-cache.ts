import { loadAtmospherePoints, type AirModel, type AtmosphereData } from './atmosphere';
import { cachedLoad, type CacheRule, type CacheStore } from './snowcast-cache';

export const AIR_CACHE: CacheRule = { prefix: 'atmosphere-d2-v1:', freshMs: 45 * 60_000, staleMs: 6 * 3_600_000, max: 6, maxChars: 3_000_000 };
export const airCacheKey = (points: { lat: number; lon: number }[]) => points.map(p => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`).join(';');

/** Optional short-lived weather cache; an explicit refresh bypasses freshness, not the outage fallback. */
export function cachedAtmosphere(store: CacheStore | null, points: { lat: number; lon: number }[], refresh = false, model: AirModel = 'icon_d2'): Promise<AtmosphereData[]> {
  // Each model keeps its own entry; D2 keeps the plain key so already stored data stays valid.
  const key = (model === 'icon_d2' ? '' : `${model}|`) + airCacheKey(points);
  return cachedLoad(store, refresh ? { ...AIR_CACHE, freshMs: -1 } : AIR_CACHE, key, () => loadAtmospherePoints(points, model));
}