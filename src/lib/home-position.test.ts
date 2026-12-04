import { describe, expect, it } from 'vitest';
import { HOME_POSITION_OPTIONS, accuracyHint, judgeFix, keepsPlaceName, type PositionFix } from './home-position';

const now = 1_800_000_000_000;
// Klarsreuti und Heimenhofen liegen gut 2 km auseinander.
const klarsreuti = { lat: 47.58723, lon: 9.21293 };
const heimenhofen = { lat: 47.56693, lon: 9.21124 };
const fix = (place: { lat: number; lon: number }, accuracy: number, age = 0): PositionFix => ({ ...place, accuracy, at: now - age });
const north = (place: { lat: number; lon: number }, metres: number) => ({ lat: place.lat + metres / 111_195, lon: place.lon });

describe('home position measurement', () => {
  it('measures with GPS and never accepts an older device position', () => {
    expect(HOME_POSITION_OPTIONS).toEqual({ enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  });
  it('takes the first measurement when nothing is known', () => {
    expect(judgeFix(null, fix(heimenhofen, 2500), now)).toBe('adopt');
    expect(judgeFix(null, { ...fix(heimenhofen, 20), lat: Number.NaN }, now)).toBe('ignore');
  });
  it('never lets a coarse measurement replace a precise one nearby', () => {
    expect(judgeFix(fix(klarsreuti, 15), fix(heimenhofen, 2500), now)).toBe('ignore');
    expect(judgeFix(fix(klarsreuti, 15), fix(north(klarsreuti, 400), 800), now)).toBe('ignore');
  });
  it('replaces a coarse position with the precise GPS measurement', () => {
    expect(judgeFix(fix(heimenhofen, 2500), fix(klarsreuti, 15), now)).toBe('adopt');
    expect(judgeFix(fix(north(klarsreuti, 400), 800), fix(klarsreuti, 40), now)).toBe('adopt');
  });
  it('follows the device once it is clearly somewhere else, even with a coarse measurement', () => {
    expect(judgeFix(fix(klarsreuti, 15), fix(north(klarsreuti, 9000), 3000), now)).toBe('adopt');
    expect(judgeFix(fix(klarsreuti, 15), fix(north(klarsreuti, 300), 20), now)).toBe('adopt');
  });
  it('treats small shifts as GPS noise', () => {
    expect(judgeFix(fix(klarsreuti, 15), fix(north(klarsreuti, 25), 15), now)).toBe('ignore');
    expect(judgeFix(fix(klarsreuti, 60), fix(north(klarsreuti, 25), 10), now)).toBe('refine');
  });
  it('does not trust a stored position older than ten minutes against a usable new one', () => {
    const old = fix(klarsreuti, 15, 11 * 60_000);
    expect(judgeFix(old, fix(north(klarsreuti, 400), 800), now)).toBe('adopt');
    expect(judgeFix(old, fix(north(klarsreuti, 20), 30), now)).toBe('refine');
    expect(judgeFix(old, fix(north(klarsreuti, 400), 2500), now)).toBe('ignore');
  });
  it('keeps the place name against jitter only around a precisely measured spot', () => {
    expect(keepsPlaceName(fix(klarsreuti, 20), fix(north(klarsreuti, 120), 20))).toBe(true);
    expect(keepsPlaceName(fix(klarsreuti, 20), fix(north(klarsreuti, 200), 20))).toBe(false);
    expect(keepsPlaceName(fix(klarsreuti, 500), fix(north(klarsreuti, 20), 20))).toBe(false);
    expect(keepsPlaceName(null, fix(klarsreuti, 20))).toBe(false);
  });
  it('explains an insufficient accuracy and stays silent otherwise', () => {
    expect(accuracyHint(35)).toBe('');
    expect(accuracyHint(null)).toBe('');
    expect(accuracyHint(350)).toContain('± 350 m');
    expect(accuracyHint(2400)).toContain('± 2,4 km');
  });
});
