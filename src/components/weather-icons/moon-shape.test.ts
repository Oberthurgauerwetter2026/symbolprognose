import { describe, expect, it } from 'vitest';
import { currentMoonLight, moonBoundary } from './moon-shape';

function area(fraction: number, waxing = true) {
  const p = moonBoundary({ fraction, waxing });
  return Math.abs(p.reduce((sum, [x, y], i) => {
    const [nx, ny] = p[(i + 1) % p.length]!;
    return sum + x * ny - y * nx;
  }, 0) / 2);
}

describe('Aktueller Mond: echte beleuchtete Fläche statt fester Sichel', () => {
  it('Neumond erfindet keine beleuchtete Mindestsichel', () => {
    expect(area(0)).toBeCloseTo(0, 8);
  });
  it('Vollmond beleuchtet die ganze Scheibe, Halbmond die Hälfte', () => {
    expect(area(1)).toBeCloseTo(Math.PI, 3);
    expect(area(0.5) / area(1)).toBeCloseTo(0.5, 8);
  });
  it('beleuchtete Fläche folgt auch dünnen Sicheln und Dreiviertelmond', () => {
    for (const f of [0.01, 0.1, 0.75, 0.99]) expect(area(f) / area(1)).toBeCloseTo(f, 8);
  });
  it('zunehmender und abnehmender Mond spiegeln sich ohne Flächenänderung', () => {
    const right = moonBoundary({ fraction: 0.3, waxing: true });
    const left = moonBoundary({ fraction: 0.3, waxing: false });
    expect(left).toEqual(right.map(([x, y]) => [-x, y]));
    expect(area(0.3, false)).toBeCloseTo(area(0.3), 8);
  });
  it('Datum bestimmt die aktuelle Phase (bekannte Neumond-/Vollmondtermine Januar 2026)', () => {
    expect(currentMoonLight(Date.parse('2026-01-18T19:52:00Z')).fraction).toBeLessThan(0.01);
    expect(currentMoonLight(Date.parse('2026-01-03T10:03:00Z')).fraction).toBeGreaterThan(0.99);
  });
});
