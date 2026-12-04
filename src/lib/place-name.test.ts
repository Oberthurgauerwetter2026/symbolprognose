import { describe, expect, it } from 'vitest';
import { localPlaceName, nominatimPlaceName, withParent } from './place-name';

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
});
