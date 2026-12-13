import { describe, expect, it } from 'vitest';
import type { SectionHour } from './snowcast-data';
import { snowcastStill } from './snowcast-still';

const hour = (time: string, t: number): SectionHour => ({ time, columns: [0, 10].map(km => ({
  sample: { lat: 47.5, lon: 9 + km / 100, km }, ground: 400, t2: t, rh2: 100, precip: 0, snow: 0,
  levels: [400, 1000, 2000, 3000].map(z => ({ z, t: t - (z - 400) * 0.0065, rh: 100, ws: 10, wd: 270 })),
})) });
const hours = [hour('2026-12-13T11:00:00Z', 4), hour('2026-12-13T12:00:00Z', 6)];

describe('current snowline tile still', () => {
  it('uses the interpolated current state rather than the first forecast hour', () => {
    const now = Date.parse('2026-12-13T11:30:00Z');
    const result = snowcastStill(hours, [], now);
    expect(result?.hour.time).toBe(new Date(now).toISOString());
    expect(result?.hour.columns[0]?.t2).toBe(5);
  });
  it('does not present an expired or future-only sequence as current', () => {
    expect(snowcastStill(hours, [], Date.parse('2026-12-13T12:01:00Z'))).toBeNull();
    expect(snowcastStill(hours, [], Date.parse('2026-12-13T10:59:00Z'))).toBeNull();
    expect(snowcastStill([], [], Date.parse('2026-12-13T11:30:00Z'))).toBeNull();
  });
});