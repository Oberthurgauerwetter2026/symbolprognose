import { describe, expect, it } from 'bun:test';
import { RAIN_SCALE, TEMP_SCALE, classColor, fieldValue, smoothColor, type FieldPoint } from './climate-field';

const pts: FieldPoint[] = [{ lat: 47.50, lon: 9.20, value: 1 }, { lat: 47.60, lon: 9.30, value: 2 }, { lat: 47.50, lon: 9.45, value: 3 }];

describe('Klimakarte', () => {
  it('zeichnet erst ab drei Stationen eine Fläche', () => {
    expect(fieldValue(pts.slice(0, 2), 47.55, 9.3)).toBeNull();
    expect(fieldValue(pts, 47.55, 9.3)).not.toBeNull();
  });
  it('liegt nahe einer Station bei deren Wert und nie ausserhalb der Messwerte', () => {
    expect(fieldValue(pts, 47.50, 9.20) ?? 0).toBeCloseTo(1, 1);
    expect(fieldValue(pts, 47.50, 9.45) ?? 0).toBeCloseTo(3, 1);
    for (const [lat, lon] of [[47.4, 9.0], [47.7, 9.6], [47.55, 9.3]] as const) {
      const v = fieldValue(pts, lat, lon) ?? NaN;
      expect(v).toBeGreaterThanOrEqual(1); expect(v).toBeLessThanOrEqual(3);
    }
  });
  it('ordnet Werte den Farbklassen zu', () => {
    expect(classColor(TEMP_SCALE, 0)).toBe('rgb(255,255,255)');
    expect(classColor(TEMP_SCALE, 0.5)).toBe('rgb(255,224,224)');
    expect(classColor(TEMP_SCALE, 1.8)).toBe('rgb(252,146,114)');
    expect(classColor(TEMP_SCALE, -8)).toBe('rgb(7,30,70)');
    expect(classColor(RAIN_SCALE, 100)).toBe('rgb(255,255,255)');
    expect(classColor(RAIN_SCALE, 70)).toBe('rgb(245,224,158)');
    expect(classColor(RAIN_SCALE, 320)).toBe('rgb(2,56,88)');
  });
  it('mischt die Flächenfarbe stufenlos zwischen den Klassenmitten', () => {
    expect(smoothColor(TEMP_SCALE, 0)).toEqual([255, 255, 255]);
    expect(smoothColor(TEMP_SCALE, 1.25)).toEqual([252, 187, 170]);
    const mid = smoothColor(TEMP_SCALE, 1.5);
    expect(mid[1]).toBeLessThan(187); expect(mid[1]).toBeGreaterThan(146);
    expect(smoothColor(RAIN_SCALE, 1000)).toEqual([2, 56, 88]);
  });
});
