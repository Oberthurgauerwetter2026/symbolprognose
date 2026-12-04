import { describe, expect, it } from 'vitest';
import { afterEach, vi } from 'vitest';
import { OBERTHURGAU_PLACES } from '@/data/oberthurgau-places';
import { SURROUNDING_PLACES } from '@/data/surrounding-places';
import { SWISSTOPO_LOCALITY, SWISSTOPO_NAMES, localPlace, localPlaceName, nominatimLargerName, nominatimNeedsFineLookup, nominatimPlaceName, officialPlaceName, parseSwisstopoPlace, resolvePlace, resolvePlaceName, swisstopoIdentifyUrl, withParent } from './place-name';
import { SWISSTOPO_FIXTURES } from './place-name.fixtures';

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
    // Ohne swisstopo-Antwort entscheidet die Ortsliste allein, ohne OpenStreetMap-Anfrage.
    const fetcher = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetcher);
    expect(await resolvePlaceName(47.57741, 9.2232)).toBe('Happerswil');
    expect(fetcher).toHaveBeenCalledTimes(1);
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
      .mockResolvedValueOnce({ ok: true, json: async () => ({ results: [] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...HAPPERSWIL_COARSE, lat: '47.2', lon: '8.5' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => HAPPERSWIL_FINE });
    vi.stubGlobal('fetch', fetcher);
    expect(await resolvePlaceName(47.21, 8.52)).toBe('Happerswil');
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(String(fetcher.mock.calls[2]?.[0])).toContain('zoom=16');
  });
  it('keeps the first answer when the street-exact lookup fails', async () => {
    const fetcher = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...HAPPERSWIL_COARSE, lat: '47.2', lon: '8.5' }) })
      .mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch', fetcher);
    expect(await resolvePlaceName(47.21, 8.52)).toBe('Andwil TG');
  });
});

describe('official Swiss place names (swisstopo)', () => {
  const name = (key: keyof typeof SWISSTOPO_FIXTURES) => {
    const { lat, lon, data } = SWISSTOPO_FIXTURES[key];
    const official = parseSwisstopoPlace(data);
    return official && officialPlaceName(official, localPlace(lat, lon, KNOWN));
  };
  it('names Klarsreuti in Klarsreuti, as MeteoSchweiz does', () => {
    expect(name('KLARSREUTI')).toEqual({ name: 'Klarsreuti', provider: expect.stringContaining(SWISSTOPO_NAMES) });
  });
  it('never lets the radius of a neighbouring village overrule the official settlement', () => {
    const official = parseSwisstopoPlace(SWISSTOPO_FIXTURES.KLARSREUTI.data);
    const neighbour = localPlace(SWISSTOPO_FIXTURES.HEIMENHOFEN.lat, SWISSTOPO_FIXTURES.HEIMENHOFEN.lon, KNOWN);
    expect(neighbour?.name).toBe('Heimenhofen');
    expect(official && officialPlaceName(official, neighbour)?.name).toBe('Klarsreuti');
  });
  it('names the hamlet Heimenhofen that swisstopo confirms inside Andwil TG', () => {
    expect(parseSwisstopoPlace(SWISSTOPO_FIXTURES.HEIMENHOFEN.data)).toEqual({ settlements: ['Andwil TG'], parts: ['Heimenhofen'], locality: 'Andwil TG' });
    expect(name('HEIMENHOFEN')?.name).toBe('Heimenhofen');
  });
  it('uses the official locality between settlements instead of the nearest village', () => {
    expect(name('FIELD')).toEqual({ name: 'Mattwil', provider: expect.stringContaining(SWISSTOPO_LOCALITY) });
    const official = parseSwisstopoPlace(SWISSTOPO_FIXTURES.FIELD.data);
    expect(official && officialPlaceName(official, localPlace(SWISSTOPO_FIXTURES.KLARSREUTI.lat, SWISSTOPO_FIXTURES.KLARSREUTI.lon, KNOWN))).toEqual({ name: 'Mattwil', provider: SWISSTOPO_LOCALITY });
  });
  it('keeps a real hamlet outside every named settlement', () => {
    expect(name('UNDERAU')?.name).toBe('Underau b. Hagenwil');
  });
  it('keeps towns and villages with their official names', () => {
    expect(name('AMRISWIL')?.name).toBe('Amriswil');
    expect(name('HAGENWIL')?.name).toBe('Hagenwil b. Amriswil');
  });
  it('prefers the local name of a city over foreign-language names and never a quarter', () => {
    expect(name('ZURICH')?.name).toBe('Zürich');
  });
  it('ignores answers without a place', () => {
    expect(parseSwisstopoPlace({ results: [] })).toBeNull();
    expect(parseSwisstopoPlace(null)).toBeNull();
    expect(parseSwisstopoPlace({ results: [{ layerBodId: 'ch.swisstopo.swissnames3d', attributes: { objektklasse: 'TLM_GEBIETSNAME', objektart: 'Grossregion', name: 'Mittelland' } }] })).toBeNull();
  });
  it('asks swisstopo for the areas containing the exact point', async () => {
    const url = swisstopoIdentifyUrl(47.58723, 9.21293);
    expect(url.searchParams.get('geometry')).toBe('9.21293,47.58723');
    expect(url.searchParams.get('layers')).toBe('all:ch.swisstopo.swissnames3d,ch.swisstopo-vd.ortschaftenverzeichnis_plz');
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => SWISSTOPO_FIXTURES.KLARSREUTI.data });
    vi.stubGlobal('fetch', fetcher);
    expect(await resolvePlace(47.58723, 9.21293)).toEqual({ name: 'Klarsreuti', provider: expect.stringContaining('swisstopo') });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
