import { describe, expect, it } from 'vitest';
import { liftObservedThunder, lightningObserved, nearbyLightning } from './lightning-observed';
import { observedCondition } from './current-conditions';

const now = Date.UTC(2026, 6, 14, 15, 0);
const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
const here = { lat: 47.55, lon: 9.3 };
const strike = (minutesAgo: number, dLat = 0.03) => ({ t: iso(minutesAgo), lat: here.lat + dLat, lon: here.lon });

describe('Echte Blitzbeobachtungen', () => {
  it('gelten ab zwei frischen Einschlägen im Umkreis von 15 km', () => {
    const two = nearbyLightning([strike(3), strike(9, 0.08)], iso(1), here.lat, here.lon, now);
    expect(two).toMatchObject({ fresh: true, count: 2 });
    expect(lightningObserved(two)).toBe(true);
    expect(lightningObserved(nearbyLightning([strike(3)], iso(1), here.lat, here.lon, now))).toBe(false);
  });
  it('zählen weder alte noch ferne Einschläge', () => {
    expect(lightningObserved(nearbyLightning([strike(3), strike(25)], iso(1), here.lat, here.lon, now))).toBe(false);
    expect(lightningObserved(nearbyLightning([strike(3), strike(4, 0.4)], iso(1), here.lat, here.lon, now))).toBe(false);
  });
  it('machen aus einem veralteten oder fehlenden Datenstand keine Aussage', () => {
    const stale = nearbyLightning([strike(3), strike(4)], iso(40), here.lat, here.lon, now);
    expect(stale).toEqual({ fresh: false, count: 0, nearestKm: null });
    expect(lightningObserved(stale)).toBe(false);
    expect(lightningObserved(null)).toBe(false);
    expect(lightningObserved(nearbyLightning([], 'kaputt', here.lat, here.lon, now))).toBe(false);
  });
  it('heben nur die laufende und die nächste nasse Stunde auf Gewitter', () => {
    expect(liftObservedThunder(80, 0, true)).toBe(95);
    expect(liftObservedThunder(63, 1, true)).toBe(95);
    expect(liftObservedThunder(80, 2, true)).toBe(80);
    expect(liftObservedThunder(3, 0, true)).toBe(3);
    expect(liftObservedThunder(80, 0, false)).toBe(80);
  });
  it('stehen im Live-Symbol über dem zurückgestuften Modellcode', () => {
    // Das Gate hat den Modellcode zum Schauer (80) gemacht; das Radar misst Regen, Blitze sind geortet.
    expect(observedCondition({ modelCode: 80, radarNow: 'rain', sun: null, elevation: 40, lightning: true })).toEqual({ kind: 'thunder', source: 'lightning' });
    expect(observedCondition({ modelCode: 80, radarNow: 'rain', sun: null, elevation: 40, lightning: false })).toEqual({ kind: 'rain', source: 'radar' });
    // Ohne Niederschlag am Ort oder bei Niederschlag nur in der Höhe bleibt es bei der Radaraussage.
    expect(observedCondition({ modelCode: 3, radarNow: 'dry', sun: null, elevation: -5, lightning: true })?.kind).not.toBe('thunder');
    expect(observedCondition({ modelCode: 80, radarNow: 'rain', aloft: true, sun: null, elevation: 40, lightning: true })).toEqual({ kind: 'cloudy', source: 'radar' });
    expect(observedCondition({ modelCode: 71, radarNow: 'snow', sun: null, elevation: 40, lightning: true })).toEqual({ kind: 'snow', source: 'radar' });
  });
});
