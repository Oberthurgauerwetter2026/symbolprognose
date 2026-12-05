import { describe, expect, it } from 'vitest';
import { EMPTY_LIVE, mercatorRadius, reduceLiveFix, storedLiveFix } from './live-position';

const now = 1_800_000_000_000;
const amriswil = { lat: 47.5469, lon: 9.2986 };
const north = (metres: number) => ({ lat: amriswil.lat + metres / 111_195, lon: amriswil.lon });

describe('live position marker', () => {
  it('shows the first measurement and counts it as a move', () => {
    const next = reduceLiveFix(EMPTY_LIVE, { ...amriswil, accuracy: 20, at: now }, now);
    expect(next.fix).toMatchObject(amriswil);
    expect(next.moves).toBe(1);
  });

  it('keeps the point still for GPS jitter and does not pulse again', () => {
    const first = reduceLiveFix(EMPTY_LIVE, { ...amriswil, accuracy: 20, at: now }, now);
    const jitter = reduceLiveFix(first, { ...north(8), accuracy: 20, at: now + 5000 }, now + 5000);
    expect(jitter.fix).toMatchObject(amriswil);
    expect(jitter.moves).toBe(1);
  });

  it('moves the point and pulses again after a relevant change of place', () => {
    const first = reduceLiveFix(EMPTY_LIVE, { ...amriswil, accuracy: 20, at: now }, now);
    const moved = reduceLiveFix(first, { ...north(400), accuracy: 20, at: now + 60_000 }, now + 60_000);
    expect(moved.fix).toMatchObject(north(400));
    expect(moved.moves).toBe(2);
  });

  it('clears a denied state once a real measurement arrives', () => {
    const next = reduceLiveFix({ fix: null, moves: 3, denied: true }, { ...amriswil, accuracy: 20, at: now }, now);
    expect(next.denied).toBe(false);
    expect(next.fix).not.toBeNull();
  });

  it('never accepts an invalid measurement', () => {
    expect(reduceLiveFix(EMPTY_LIVE, { lat: Number.NaN, lon: 9, accuracy: 10, at: now }, now)).toBe(EMPTY_LIVE);
  });

  it('starts from a stored position only when it was just measured', () => {
    const stored = (age: number, extra: object = { accuracy: 30 }) => JSON.stringify({ name: 'Amriswil', ...amriswil, ...extra, fixedAt: now - age, savedAt: now - age });
    expect(storedLiveFix(stored(60_000), now)).toMatchObject({ ...amriswil, accuracy: 30 });
    expect(storedLiveFix(stored(11 * 60_000), now)).toBeNull();
    // Gesuchte Orte und alte Speicherstände tragen keine Messung.
    expect(storedLiveFix(JSON.stringify({ name: 'Amriswil', ...amriswil, savedAt: now }), now)).toBeNull();
    expect(storedLiveFix('kaputt', now)).toBeNull();
    expect(storedLiveFix(null, now)).toBeNull();
  });

  it('scales the accuracy circle with latitude', () => {
    expect(mercatorRadius(1000, 0)).toBeCloseTo(1000 / 40_075_016.686, 12);
    expect(mercatorRadius(1000, 47.55) / mercatorRadius(1000, 0)).toBeCloseTo(1 / Math.cos((47.55 * Math.PI) / 180), 6);
  });
});
