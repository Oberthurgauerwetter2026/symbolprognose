import { describe, expect, it } from 'vitest';
import { FOG_MAX_AGE, nearestFogObservation, roundshotImageTime, safeWebcamUrl, webcamPosition, type FogObservation } from './webcam-fog';
import { observedCondition } from './current-conditions';
import { webcamSchema } from './site-content';

const now = Date.parse('2026-12-02T10:00:00Z');
const erlen = { lat: 47.55045, lon: 9.22546 };
const row: FogObservation = { key: 'erlen', name: 'Erlen', ...erlen, status: 'sunny', confidence: 0.96, reason: '', image_time: new Date(now - 600_000).toISOString(), checked_at: new Date(now).toISOString() };
const input = { modelCode: 45, radarNow: 'dry' as const, sun: { minutes: 0, humidity: 98 }, elevation: 15 };
describe('local webcam fog evidence', () => {
  it('includes a newly added Erlen camera without manual mapping', () => {
    expect(webcamPosition(webcamSchema.parse({ name: 'Golfclub Erlen', image_url: 'https://example.ch/cam.jpg', source: '', source_url: '', large_url: '' }))).toEqual(erlen);
  });
  it('does not guess unknown or ambiguous locations', () => {
    const cam = webcamSchema.parse({ name: 'Erlen Güttingen', image_url: 'https://example.ch/cam.jpg', source: '', source_url: '', large_url: '' });
    expect(webcamPosition(cam)).toBeNull();
    expect(webcamPosition({ ...cam, lat: 47.55, lon: 9.22 })).toEqual({ lat: 47.55, lon: 9.22 });
  });
  it('uses the local Erlen camera instead of a distant Sitterdorf station, without averaging', () => {
    expect(nearestFogObservation([row], erlen.lat, erlen.lon, now, { lat: 47.5026, lon: 9.24589 })?.status).toBe('sunny');
    expect(observedCondition({ ...input, webcam: 'sunny' })).toEqual({ kind: 'clear', source: 'webcam' });
  });
  it('rejects expired, undated, future and uncertain images', () => {
    for (const patch of [{ image_time: new Date(now - FOG_MAX_AGE - 1).toISOString() }, { image_time: null }, { image_time: new Date(now + 1).toISOString() }, { confidence: 0.89 }]) {
      expect(nearestFogObservation([{ ...row, ...patch }], erlen.lat, erlen.lon, now, null)).toBeNull();
    }
  });
  it('never extends a fog camera over the 2 km local radius or overrides a closer station', () => {
    expect(nearestFogObservation([row], 47.6, 9.287, now, null)).toBeNull();
    expect(nearestFogObservation([{ ...row, lat: 47.56 }], erlen.lat, erlen.lon, now, erlen)).toBeNull();
  });
  it('does not substitute a farther sunny camera for an uncertain local one', () => {
    expect(nearestFogObservation([{ ...row, status: 'unknown' }, { ...row, lat: 47.56 }], erlen.lat, erlen.lon, now, null)).toBeNull();
  });
  it('retains radar rain even when the webcam sees sun', () => {
    expect(observedCondition({ ...input, radarNow: 'rain', webcam: 'sunny' })).toEqual({ kind: 'rain', source: 'radar' });
  });
  it('does not reject model precipitation without usable radar', () => {
    expect(observedCondition({ ...input, modelCode: 61, radarNow: null, webcam: 'sunny' })).toEqual({ kind: 'model', source: 'model' });
  });
  it('keeps the existing fallback at night and when no reliable webcam is available', () => {
    expect(observedCondition({ ...input, elevation: -5, webcam: 'sunny' })).toEqual({ kind: 'model', source: 'model' });
    expect(observedCondition(input)).toEqual({ kind: 'fog', source: 'station' });
    expect(observedCondition({ ...input, webcam: 'fog' })).toEqual({ kind: 'fog', source: 'webcam' });
  });
  it('uses actual Roundshot capture time with winter and summer Swiss offsets', () => {
    expect(roundshotImageTime('https://storage.roundshot.com/2026-12-02-09-40-00_quarter.jpg')).toBe('2026-12-02T08:40:00.000Z');
    expect(roundshotImageTime('https://storage.roundshot.com/2026-07-02-09-40-00_quarter.jpg')).toBe('2026-07-02T07:40:00.000Z');
  });
  it('refuses private or credential-bearing image and redirect targets', () => {
    for (const url of ['http://example.ch/a.jpg', 'https://127.0.0.1/a', 'https://localhost/a', 'https://server.internal/a', 'https://10.0.0.1.nip.io/a', 'https://user:password@example.ch/a', 'https://[::1]/a']) expect(safeWebcamUrl(url)).toBe(false);
    expect(safeWebcamUrl('https://backend.roundshot.com/cams/1642/quarter')).toBe(true);
  });
});