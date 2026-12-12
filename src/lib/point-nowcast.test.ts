import { describe, expect, it } from 'vitest';
import { pointOutlook, pointOutlookLabel, pointPhase, approachSpeedKmh, radarDryRadiusKm, regionalDryOutlook, showHomeRadarOutlook, type PointSample } from './point-nowcast';
const now = Date.parse('2026-11-27T22:05:00Z');
const minute = 60_000;
const dry = (): PointSample[] => Array.from({ length: 13 }, (_, i) => ({ t: now + i * 5 * minute, phase: 'dry' }));
describe('home radar outlook visibility', () => {
  it.each([30, 60])('hides a confirmed %s-minute dry outlook', horizon => {
    expect(showHomeRadarOutlook({ phase: 'dry', minutes: 0, horizon })).toBe(false);
  });
  it.each(['rain', 'sleet', 'snow', 'freezing-rain'] as const)('keeps current and approaching %s visible', phase => {
    expect(showHomeRadarOutlook({ phase, minutes: 0, horizon: 60 })).toBe(true);
    expect(showHomeRadarOutlook({ phase, minutes: 25, horizon: 60 })).toBe(true);
  });
  it('keeps precipitation ending and continuing visible', () => {
    expect(showHomeRadarOutlook({ phase: 'rain', minutes: 15, horizon: 60, trend: 'ending' })).toBe(true);
    expect(showHomeRadarOutlook({ phase: 'rain', minutes: 0, horizon: 60, trend: 'continuing' })).toBe(true);
  });
  it('does not hide unavailable data as if it were dry', () => {
    expect(showHomeRadarOutlook(null)).toBe(true);
  });
});
describe('point radar outlook', () => {
  it('reports 60 minutes dry only with continuous coverage', () => {
    expect(pointOutlook(dry(), now, now)).toEqual({ phase: 'dry', minutes: 0, horizon: 60 });
  });
  it.each(['rain', 'sleet', 'snow'] as const)('reports %s arriving in approximately 25 minutes', phase => {
    const samples = dry();
    samples[5] = { t: now + 25 * minute, phase };
    expect(pointOutlook(samples, now, now)).toEqual({ phase, minutes: 25, horizon: 60 });
  });
  it('reports current precipitation at minute zero', () => {
    expect(pointOutlook([{ t: now, phase: 'snow' }], now, now)?.minutes).toBe(0);
  });
  it.each(['rain', 'sleet', 'snow', 'freezing-rain'] as const)('detects %s ending in 15 minutes from ten confirmed dry minutes', phase => {
    const samples = dry().map(s => ({ ...s, phase: s.t < now + 15 * minute ? phase : 'dry' as const }));
    expect(pointOutlook(samples, now, now)).toEqual({ phase, minutes: 15, horizon: 60, trend: 'ending' });
  });
  it('detects ongoing rain with continuous wet coverage for 30 minutes', () => {
    const samples = dry().slice(0, 7).map(s => ({ ...s, phase: 'rain' as const }));
    expect(pointOutlook(samples, now, now)).toEqual({ phase: 'rain', minutes: 0, horizon: 60, trend: 'continuing' });
  });
  it('does not infer an end or persistence across an unreadable image', () => {
    const samples = dry();
    samples[0] = { t: now, phase: 'rain' };
    samples[1] = { t: now + 5 * minute, phase: null };
    expect(pointOutlook(samples, now, now)).toEqual({ phase: 'rain', minutes: 0, horizon: 60 });
  });
  it('does not infer an end across a missing time slot', () => {
    const samples = dry().filter((_, i) => i !== 2);
    samples[0] = { t: now, phase: 'snow' };
    expect(pointOutlook(samples, now, now)).toEqual({ phase: 'snow', minutes: 0, horizon: 60 });
  });
  it('does not mistake a five-minute dry break for the end', () => {
    const samples = dry().map(s => ({ ...s, phase: 'rain' as const }));
    const withBreak: PointSample[] = samples;
    withBreak[3] = { t: now + 15 * minute, phase: 'dry' };
    withBreak[4] = { t: now + 20 * minute, phase: 'dry' };
    expect(pointOutlook(withBreak, now, now)?.trend).toBe('continuing');
  });
  it('keeps the end unknown when dry confirmation is too short', () => {
    expect(pointOutlook([{ t: now, phase: 'rain' }, { t: now + 5 * minute, phase: 'dry' }], now, now))
      .toEqual({ phase: 'rain', minutes: 0, horizon: 60 });
  });
  it('does not infer dry or arrival across missing images', () => {
    const samples = dry();
    samples[2] = { t: now + 10 * minute, phase: null };
    samples[5] = { t: now + 25 * minute, phase: 'rain' };
    expect(pointOutlook(samples, now, now)).toBeNull();
    expect(pointOutlook(dry().filter((_, i) => i !== 2), now, now)).toBeNull();
  });
  it('offers 30 minutes when only that horizon is covered', () => {
    expect(pointOutlook(dry().slice(0, 7), now, now)).toEqual({ phase: 'dry', minutes: 0, horizon: 30 });
  });
  it('rejects stale observations and absent point coverage', () => {
    expect(pointOutlook(dry(), now - 31 * minute, now)).toBeNull();
    // Verzögerte Veröffentlichung: lückenlose Nowcast-Bilder einer 25 Min. alten Messung gelten noch.
    expect(pointOutlook(dry(), now - 25 * minute, now)).toEqual({ phase: 'dry', minutes: 0, horizon: 60 });
    expect(pointOutlook([], now, now)).toBeNull();
  });
  it('uses the same categorical phase codes as radar', () => {
    expect([0, 245, 230, 215, 200].map(pointPhase)).toEqual(['dry', 'rain', 'sleet', 'snow', 'freezing-rain']);
  });
});

describe('measured large-area dry fallback', () => {
  const bbox = { minLat: 46, maxLat: 50, minLon: 6, maxLon: 12 };
  const location = { lat: 48, lon: 9 };
  const width = 121;
  const height = 81;
  const image = () => new Uint8ClampedArray(width * height * 4);
  it('offers 60 minutes from a fully covered dry measured image without a motion vector', () => {
    const radius = radarDryRadiusKm(image(), width, height, bbox, location);
    expect(regionalDryOutlook(radius, now - 10 * minute, now)).toEqual({ phase: 'dry', minutes: 0, horizon: 60 });
  });
  it('offers 30 minutes when 60 minutes cannot be covered', () => {
    expect(regionalDryOutlook(80, now, now)).toEqual({ phase: 'dry', minutes: 0, horizon: 30 });
  });
  it('consumes dry distance for the observation age', () => {
    expect(regionalDryOutlook(100, now - 10 * minute, now)?.horizon).toBe(30);
    expect(regionalDryOutlook(60, now - 10 * minute, now)).toBeNull();
  });
  it.each([200, 215, 230, 245])('rejects nearby precipitation of any phase (%s)', alpha => {
    const rgba = image();
    rgba[(40 * width + 61) * 4 + 3] = alpha;
    expect(regionalDryOutlook(radarDryRadiusKm(rgba, width, height, bbox, location), now, now)).toBeNull();
  });
  it('needs less dry distance in calm upper winds, never less than 25 km/h', () => {
    expect(approachSpeedKmh(5)).toBe(25);
    expect(approachSpeedKmh(30)).toBe(75);
    expect(approachSpeedKmh(70)).toBe(100);
    expect(approachSpeedKmh(undefined)).toBe(100);
    expect(approachSpeedKmh(NaN)).toBe(100);
    // Schauer 19 km entfernt, Höhenwind 5 km/h, Messung 10 Min. alt: 30 Min. sicher trocken, 60 Min. nicht.
    expect(regionalDryOutlook(19, now - 10 * minute, now, 5)).toEqual({ phase: 'dry', minutes: 0, horizon: 30 });
    expect(regionalDryOutlook(19, now - 10 * minute, now)).toBeNull();
    expect(regionalDryOutlook(19, now - 10 * minute, now, 40)).toBeNull();
  });
  it('limits dry coverage at image edges', () => {
    expect(regionalDryOutlook(radarDryRadiusKm(image(), width, height, bbox, { lat: 46.1, lon: 9 }), now, now)).toBeNull();
  });
  it('rejects missing, stale, future and invalid observations', () => {
    expect(regionalDryOutlook(null, now, now)).toBeNull();
    expect(regionalDryOutlook(200, now - 31 * minute, now)).toBeNull();
    expect(regionalDryOutlook(200, now + minute, now)).toBeNull();
    expect(regionalDryOutlook(NaN, now, now)).toBeNull();
    expect(radarDryRadiusKm(new Uint8ClampedArray(0), width, height, bbox, location)).toBeNull();
    expect(radarDryRadiusKm(image(), width, height, bbox, { lat: 51, lon: 9 })).toBeNull();
  });
  it('schwächt die Aussage ab, wenn trockene Luft den Niederschlag verdunsten lässt', () => {
    expect(pointOutlookLabel({ phase: 'snow', minutes: 0, horizon: 60 }, { aloft: true })).toBe('Flocken möglich');
    expect(pointOutlookLabel({ phase: 'snow', minutes: 20, horizon: 60 }, { aloft: true })).toBe('Flocken möglich in ca. 20 Min.');
    expect(pointOutlookLabel({ phase: 'rain', minutes: 0, horizon: 60, trend: 'continuing' }, { aloft: true })).toBe('Regen möglich');
    expect(pointOutlookLabel({ phase: 'rain', minutes: 0, horizon: 60 }, { aloft: true, drizzle: true })).toBe('Niesel möglich');
    expect(pointOutlookLabel({ phase: 'rain', minutes: 15, horizon: 60 }, { ice: true })).toBe('Regen in ca. 15 Min. (Glatteis lokal möglich)');
    expect(pointOutlookLabel({ phase: 'freezing-rain', minutes: 0, horizon: 60 }, { ice: true })).toBe('Gefrierender Regen aktuell');
    expect(pointOutlookLabel({ phase: 'freezing-rain', minutes: 0, horizon: 60 }, { aloft: true })).toBe('Gefrierender Regen aktuell');
    expect(pointOutlookLabel({ phase: 'snow', minutes: 0, horizon: 60 })).toBe('Schnee aktuell');
  });
});
