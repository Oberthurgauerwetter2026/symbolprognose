import { describe, expect, it } from 'vitest';
import { maximumWindFrame, parseWindMaxHours } from './wind-max';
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
describe('selectable maximum windows', () => {
  it('uses the requested 12, 48 and 72 hour windows', () => {
    const frames = [
      frame('2027-01-01T08:00:00Z', [10, 10]),
      frame('2027-01-01T20:00:00Z', [20, 20]),
      frame('2027-01-01T21:00:00Z', [30, 30]),
      frame('2027-01-03T08:00:00Z', [40, 40]),
      frame('2027-01-04T08:00:00Z', [50, 50]),
      frame('2027-01-04T09:00:00Z', [60, 60]),
    ];
    expect(maximumWindFrame(frames, now, 12)?.gust).toEqual([20, 20]);
    expect(maximumWindFrame(frames, now, 48)?.gust).toEqual([40, 40]);
    expect(maximumWindFrame(frames, now, 72)?.gust).toEqual([50, 50]);
  });

  it('accepts the four ticker windows and the legacy max=1 value', () => {
    expect([12, 24, 48, 72].map((h) => parseWindMaxHours(String(h)))).toEqual([12, 24, 48, 72]);
    expect(parseWindMaxHours('1')).toBe(24);
    expect(parseWindMaxHours('47')).toBeNull();
    expect(parseWindMaxHours('0')).toBeNull();
  });
});
