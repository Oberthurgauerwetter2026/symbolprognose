import { describe, expect, it, vi, afterEach } from 'vitest';
import { HomeLocationSelection, HOME_LOCATION_KEY, HOME_POSITION_OPTIONS, previousPlaceName, readHomeLocation, resolveHomePlaceName, saveHomeLocation } from './home-location';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const place = { name: 'Amriswil', lat: 47.546, lon: 9.298 };
const now = 1_800_000_000_000;

describe('quick home location', () => {
  it('returns immediately to the last device position after searching another town', () => {
    const selection = new HomeLocationSelection();
    selection.device = place;
    selection.choose({ name: 'Samedan', lat: 46.533, lon: 9.872 });
    expect(selection.value?.name).toBe('Samedan');
    expect(selection.device).toEqual(place);
    expect(selection.reset()).toEqual(place);
    expect(selection.manual).toBe(false);
    expect(selection.value?.name).toBe('Amriswil');
  });
  it('keeps the last device position when a new position is unavailable and follows a successful update', () => {
    const selection = new HomeLocationSelection();
    selection.device = place;
    selection.choose({ name: 'Berg SG', lat: 47.578, lon: 9.405 });
    selection.reset();
    expect(selection.value).toEqual(place);
    selection.device = { name: 'Horn', lat: 47.495, lon: 9.462 };
    expect(selection.value).toEqual({ name: 'Horn', lat: 47.495, lon: 9.462 });
  });
  it('does not present a searched town as the device position when no device cache exists', () => {
    const selection = new HomeLocationSelection();
    selection.choose({ name: 'Samedan', lat: 46.533, lon: 9.872 });
    expect(selection.reset()).toBeNull();
    expect(selection.manual).toBe(false);
  });
  it('allows a ten-minute device position without waiting for high-accuracy GPS', () => {
    expect(HOME_POSITION_OPTIONS).toEqual({ enableHighAccuracy: false, maximumAge: 600000, timeout: 6000 });
  });
  it('reads the last place for provisional display and writes only a dated location', () => {
    const setItem = vi.fn();
    saveHomeLocation({ setItem }, place, now);
    expect(setItem).toHaveBeenCalledWith(HOME_LOCATION_KEY, JSON.stringify({ ...place, savedAt: now }));
    expect(readHomeLocation({ getItem: () => JSON.stringify({ ...place, savedAt: now }) }, now)).toEqual(place);
  });
  it('rejects old, invalid and future cache entries', () => {
    for (const value of [{ ...place, savedAt: now - 8 * 86400000 }, { ...place, lat: 91, savedAt: now }, { ...place, savedAt: now + 1 }, { ...place }, null]) {
      expect(readHomeLocation({ getItem: () => JSON.stringify(value) }, now)).toBeNull();
    }
    expect(readHomeLocation({ getItem: () => '{' }, now)).toBeNull();
    expect(readHomeLocation({ getItem: () => { throw new Error('denied'); } }, now)).toBeNull();
    expect(() => saveHomeLocation({ setItem: () => { throw new Error('full'); } }, place, now)).not.toThrow();
  });
  it('does not carry a cached place name to a different location', () => {
    expect(previousPlaceName(place, 47.5461, 9.2981)).toBe('Amriswil');
    expect(previousPlaceName(place, 47.565, 9.378)).toBe('Aktueller Standort');
    expect(previousPlaceName(null, place.lat, place.lon)).toBe('Aktueller Standort');
  });
  it('returns the previous place synchronously, without requesting GPS or a name lookup', () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const cached = readHomeLocation({ getItem: () => JSON.stringify({ ...place, savedAt: now - 60_000 }) }, now);
    expect(cached).toEqual({ name: 'Amriswil', lat: 47.546, lon: 9.298 });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('resolves the municipality directly without an extra sequential request', async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ address: { town: 'Horn' } }) });
    vi.stubGlobal('fetch', fetcher);
    expect(await resolveHomePlaceName(47.3, 9.6)).toBe('Horn');
    expect(fetcher).toHaveBeenCalledTimes(1);
    const url = fetcher.mock.calls[0]?.[0];
    expect(String(url)).toContain('nominatim.openstreetmap.org/reverse');
  });
  it('names a listed village or hamlet without any request', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    expect(await resolveHomePlaceName(47.5286, 9.3079)).toBe('Hagenwil b. Amriswil');
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('bounds the name lookup to three seconds without losing position data', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_url: URL, options: RequestInit) => new Promise((_resolve, reject) => {
      options.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    }));
    const pending = resolveHomePlaceName(47.3, 9.6);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await pending).toBeNull();
  });
});