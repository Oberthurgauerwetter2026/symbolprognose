import { describe, expect, it } from 'vitest';
import { afterEach, vi } from 'vitest';
import { OBERTHURGAU_PLACES } from '@/data/oberthurgau-places';
import { SURROUNDING_PLACES } from '@/data/surrounding-places';
import { localPlaceName, nominatimLargerName, nominatimNeedsFineLookup, nominatimPlaceName, resolvePlaceName, withParent } from './place-name';

const KNOWN = [...OBERTHURGAU_PLACES, ...SURROUNDING_PLACES];
// Echte OpenStreetMap-Antworten für einen Standort in Happerswil (47.57741, 9.2232).
const HAPPERSWIL_COARSE = { lat: '47.5694655', lon: '9.2216767', addresstype: 'hamlet', address: { hamlet: 'Oberandwil', village: 'Andwil TG', county: 'Bezirk Weinfelden' } };
const HAPPERSWIL_FINE = { lat: '47.5772', lon: '9.2229', addresstype: 'road', address: { road: 'Mattwilerstrasse', hamlet: 'Oberandwil', village: 'Happerswil', county: 'Bezirk Weinfelden' } };

afterEach(() => { vi.unstubAllGlobals(); });

describe('place name for a device position', () => {
  it('names the village Hagenwil b. Amriswil instead of the municipality', () => {
    expect(localPlaceName(47.5286, 9.3079)).toBe('Hagenwil b. Amriswil');
  });
  it('keeps the town in the town centre', () => {
    expect(localPlaceName(47.5502, 9.2985)).toBe('Amriswil');
    expect(localPlaceName(47.5440, 9.2990)).toBe('Amriswil');
  });
  it('recognises a small hamlet only close by and adds the nearest larger place', () => {
    expect(localPlaceName(47.5351, 9.3046)).toBe('Underau b. Hagenwil');
    expect(localPlaceName(47.5440, 9.3398)).toMatch(/^Praliswinden b\. /);
  });
  it('never names quarters, farms or field names', () => {
    const places = [
      { name: 'Schäfliplatz', lat: 47.5, lon: 9.3, minZoom: 13 },
      { name: 'Birkenhof', lat: 47.5, lon: 9.3, minZoom: 14 },
    ];
    expect(localPlaceName(47.5, 9.3, places)).toBeNull();
  });
  it('returns nothing far from every listed place', () => {
    expect(localPlaceName(47.4245, 9.3767)).toBeNull();
    expect(localPlaceName(Number.NaN, 9.3)).toBeNull();
  });
  it('does not repeat a parent that is already part of the name', () => {
    expect(withParent('Riedt b. Erlen', 'Erlen')).toBe('Riedt b. Erlen');
    expect(withParent('Buch', 'Hagenwil b. Amriswil')).toBe('Buch b. Hagenwil');
    expect(withParent('Horn', 'Horn')).toBe('Horn');
  });
  it('uses an OpenStreetMap hamlet only when its place point is near the position', () => {
    const far = { lat: '47.4388840', lon: '9.3645690', address: { hamlet: 'Joosrüti', city: 'Sankt Gallen' } };
    expect(nominatimPlaceName(far, 47.4245, 9.3767)).toBe('Sankt Gallen');
    expect(nominatimPlaceName(far, 47.4390, 9.3650)).toBe('Joosrüti b. Sankt Gallen');
    expect(nominatimPlaceName({ address: { town: 'Horn' } }, 47.5, 9.4)).toBe('Horn');
    expect(nominatimPlaceName({ address: {} }, 47.5, 9.4)).toBeNull();
  });
  it('names Happerswil just outside the region instead of the neighbouring Andwil', async () => {
    expect(localPlaceName(47.57741, 9.2232, KNOWN)).toBe('Happerswil');
    expect(localPlaceName(47.5790, 9.2255, KNOWN)).toBe('Happerswil');
    expect(localPlaceName(47.5655, 9.2178, KNOWN)).toBe('Andwil TG');
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    expect(await resolvePlaceName(47.57741, 9.2232)).toBe('Happerswil');
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('keeps places of the surroundings out of the map label list', () => {
    expect(OBERTHURGAU_PLACES.some(place => place.name === 'Happerswil')).toBe(false);
  });
  it('asks street-exact for the village when OpenStreetMap answers with a distant neighbour', async () => {
    expect(nominatimNeedsFineLookup(HAPPERSWIL_COARSE, 47.57741, 9.2232)).toBe(true);
    expect(nominatimNeedsFineLookup({ address: { town: 'Horn' } }, 47.5, 9.4)).toBe(false);
    expect(nominatimNeedsFineLookup({ lat: '47.4388840', lon: '9.3645690', address: { hamlet: 'Joosrüti', city: 'Sankt Gallen' } }, 47.4390, 9.3650)).toBe(false);
    expect(nominatimLargerName(HAPPERSWIL_FINE)).toBe('Happerswil');
    // Position ausserhalb beider Ortslisten, damit die Anfragen wirklich laufen.
    const fetcher = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...HAPPERSWIL_COARSE, lat: '47.2', lon: '8.5' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => HAPPERSWIL_FINE });
    vi.stubGlobal('fetch', fetcher);
    expect(await resolvePlaceName(47.21, 8.52)).toBe('Happerswil');
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(String(fetcher.mock.calls[1]?.[0])).toContain('zoom=16');
  });
  it('keeps the first answer when the street-exact lookup fails', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...HAPPERSWIL_COARSE, lat: '47.2', lon: '8.5' }) })
      .mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch', fetcher);
    expect(await resolvePlaceName(47.21, 8.52)).toBe('Andwil TG');
  });
});
