import { describe, expect, it } from 'vitest';
import { maximumWindFrame } from './wind-max';
import type { WindFrame } from './wind.functions';

const now = Date.parse('2027-01-01T08:28:00Z');
function frame(t: string, gust: number[], speed = [10, 20], dir = [180, 270]): WindFrame {
  return { t, gust, speed, dir };
}

describe('next 24 hours of gusts', () => {
  it('takes the strongest gust per grid point, not the current hour', () => {
    const result = maximumWindFrame([
      frame('2027-01-01T08:00:00Z', [20, 70]),
      frame('2027-01-01T18:00:00Z', [85, 30], [40, 15], [225, 90]),
    ], now);
    expect(result?.gust).toEqual([85, 70]);
    expect(result?.speed).toEqual([40, 20]);
    expect(result?.dir).toEqual([225, 270]);
  });
  it('includes the current model hour and excludes earlier and later maxima', () => {
    expect(maximumWindFrame([
      frame('2027-01-01T07:00:00Z', [150, 150]),
      frame('2027-01-01T08:00:00Z', [50, 60]),
      frame('2027-01-02T08:00:00Z', [70, 40]),
      frame('2027-01-02T09:00:00Z', [200, 200]),
    ], now)?.gust).toEqual([70, 60]);
  });
  it('does not call an out-of-window forecast a next-24-hour maximum', () => {
    expect(maximumWindFrame([frame('2027-01-03T08:00:00Z', [150, 150])], now)).toBeNull();
    expect(maximumWindFrame([], now)).toBeNull();
  });
  it('ignores nonfinite and negative gusts without poisoning valid values', () => {
    expect(maximumWindFrame([
      frame('2027-01-01T08:00:00Z', [NaN, -2]),
      frame('2027-01-01T09:00:00Z', [35, 45]),
      frame('2027-01-01T10:00:00Z', [Infinity, NaN]),
    ], now)?.gust).toEqual([35, 45]);
  });
});