import { afterEach, describe, expect, it, vi } from 'vitest';
import { AIR_CACHE, airCacheKey, cachedAtmosphere } from './atmosphere-cache';
import { TERRAIN_CACHE, cachedLoad, readCached, writeCached, type CacheStore } from './snowcast-cache';

const points = [{ lat: 47.6, lon: 9.3 }];
function memory(): CacheStore {
  const map = new Map<string, string>();
  return { get length() { return map.size; }, key: i => [...map.keys()][i] ?? null, getItem: k => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); }, removeItem: k => { map.delete(k); } };
}
const data = [{ fetched: 0, hours: [{ time: 0, levels: [] }] }];
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
describe('atmosphere outage cache', () => {
  it('uses stored weather for 45 minutes without contacting the provider', async () => {
    vi.useFakeTimers(); vi.setSystemTime(44 * 60_000);
    const store = memory(); store.setItem(AIR_CACHE.prefix + airCacheKey(points), JSON.stringify({ at: 0, data }));
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    expect(await cachedAtmosphere(store, points)).toEqual(data);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('keeps the original retrieval time during a 429, but rejects data older than six hours', async () => {
    vi.useFakeTimers(); vi.setSystemTime(6 * 3_600_000);
    const store = memory(); store.setItem(AIR_CACHE.prefix + airCacheKey(points), JSON.stringify({ at: 0, data }));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 429 })));
    expect(await cachedAtmosphere(store, points)).toEqual(data);
    vi.setSystemTime(6 * 3_600_000 + 1);
    await expect(cachedAtmosphere(store, points)).rejects.toThrow('429');
  });
  it('shows a 429 when no weather has been saved', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 429 })));
    await expect(cachedAtmosphere(memory(), points)).rejects.toThrow('429');
  });
  it('explicit refresh contacts the provider despite a fresh cache and retains it on failure', async () => {
    vi.useFakeTimers(); vi.setSystemTime(60_000);
    const store = memory(); store.setItem(AIR_CACHE.prefix + airCacheKey(points), JSON.stringify({ at: 0, data }));
    const fetcher = vi.fn(async () => new Response('', { status: 429 })); vi.stubGlobal('fetch', fetcher);
    expect(await cachedAtmosphere(store, points, true)).toEqual(data);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('keeps routes and point counts separate', () => {
    expect(airCacheKey(points)).not.toBe(airCacheKey([...points, { lat: 48, lon: 10 }]));
    expect(airCacheKey(points)).not.toBe(airCacheKey([{ lat: 47, lon: 9 }]));
  });
  it('never serves stored ICON-D2 weather as ICON-EU and asks for the longer run', async () => {
    vi.useFakeTimers(); vi.setSystemTime(60_000);
    const store = memory(); store.setItem(AIR_CACHE.prefix + airCacheKey(points), JSON.stringify({ at: 0, data }));
    const fetcher = vi.fn(async (_url: string) => new Response('', { status: 429 })); vi.stubGlobal('fetch', fetcher);
    await expect(cachedAtmosphere(store, points, false, 'icon_eu')).rejects.toThrow('429');
    expect(String(fetcher.mock.calls[0]![0])).toContain('models=icon_eu&forecast_hours=121');
    expect(await cachedAtmosphere(store, points)).toEqual(data);
  });
  it('drops the oldest stored weather instead of filling the device storage', () => {
    const store = memory(), big = 'x'.repeat(AIR_CACHE.maxChars! / 2);
    writeCached(store, AIR_CACHE, 'first', big, 1);
    writeCached(store, AIR_CACHE, 'second', big, 2);
    expect(readCached(store, AIR_CACHE, 'first', 3, AIR_CACHE.staleMs)).toBeNull();
    expect(readCached(store, AIR_CACHE, 'second', 3, AIR_CACHE.staleMs)).toBe(big);
  });
  it('reuses terrain across reloads without a second elevation request', async () => {
    const load = vi.fn(async () => [{ km: 0, z: 400 }]); const store = memory();
    await cachedLoad(store, TERRAIN_CACHE, airCacheKey(points), load);
    await cachedLoad(store, TERRAIN_CACHE, airCacheKey(points), load);
    expect(load).toHaveBeenCalledTimes(1);
  });
});