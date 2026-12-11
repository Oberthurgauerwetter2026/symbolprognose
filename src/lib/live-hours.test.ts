import { describe, expect, it } from 'vitest';
import { freezingMarginAt, liveFogFor, liveHours, needsLightning } from './live-hours';

const now = new Date('2026-12-04T02:20:00Z'); // 03:20 Ortszeit
const n = 8;
const fill = (v: number) => Array<number>(n).fill(v);
const data = (over: Record<string, number[]> = {}) => ({
  timezone: 'Europe/Zurich',
  daily: { time: ['2026-12-04'], sunrise: ['2026-12-04T07:50'], sunset: ['2026-12-04T16:30'] },
  hourly: {
    time: Array.from({ length: n }, (_, i) => `2026-12-04T${String(3 + i).padStart(2, '0')}:00`),
    weathercode: fill(3), temperature_2m: fill(1), precipitation: fill(0), precipitation_probability: fill(0),
    windspeed_10m: fill(4), windgusts_10m: fill(8), winddirection_10m: fill(0), snowfall: fill(0), sunshine_duration: fill(0),
    cloud_cover_low: fill(95), ...over,
  },
});
const place = { lat: 47.55, lon: 9.3 };

describe('Abgleich der nächsten Stunden mit dem Ist-Zustand', () => {
  it('zeigt beobachteten Nebel in der laufenden und höchstens den drei folgenden gestützten Stunden', () => {
    const hours = liveHours(data(), now, 'fog', false);
    expect([...hours.keys()]).toEqual([0, 1, 2, 3]);
    expect(hours.get(1)).toEqual({ code: 45, label: 'Nebel', source: 'live' });
    expect(hours.has(4)).toBe(false);
  });
  it('endet, wo die Prognose den Nebel nicht mehr stützt', () => {
    const hours = liveHours(data({ cloud_cover_low: [95, 95, 10, 95, 95, 95, 95, 95], windspeed_10m: [4, 4, 15, 4, 4, 4, 4, 4] }), now, 'stratus', false);
    expect([...hours.keys()]).toEqual([0, 1]);
  });
  it('ändert ohne Beobachtung nichts', () => {
    expect(liveHours(data(), now, null, false).size).toBe(0);
    expect(liveHours(undefined, now, 'fog', true).size).toBe(0);
  });
  it('nimmt eine Beobachtung nur frisch und für denselben Ort', () => {
    const t = now.getTime();
    expect(liveFogFor({ ...place, t: t - 5 * 60_000, fog: 'fog' }, place, t)).toBe('fog');
    expect(liveFogFor({ ...place, t: t + 40_000, fog: 'fog' }, place, t)).toBe('fog');
    expect(liveFogFor({ ...place, t: t - 30 * 60_000, fog: 'fog' }, place, t)).toBeNull();
    expect(liveFogFor({ lat: 47.45, lon: 9.3, t, fog: 'fog' }, place, t)).toBeNull();
    expect(liveFogFor({ ...place, t, fog: null }, place, t)).toBeNull();
    expect(liveFogFor(null, place, t)).toBeNull();
  });
  it('hebt bei georteten Blitzen nur die laufende und nächste nasse Stunde auf Gewitter', () => {
    const showers = data({ weathercode: [80, 81, 80, 3, 3, 3, 3, 3], precipitation: [1, 2, 1, 0, 0, 0, 0, 0] });
    expect(needsLightning(showers, now)).toBe(true);
    expect(needsLightning(data(), now)).toBe(false);
    const hours = liveHours(showers, now, null, true);
    expect([...hours.entries()]).toEqual([[0, { code: 95, label: 'Gewitter', source: 'lightning' }], [1, { code: 95, label: 'Gewitter', source: 'lightning' }]]);
    expect(liveHours(showers, now, null, false).size).toBe(0);
  });
  it('rechnet den Abstand zur Nullgradgrenze nur mit beiden Angaben', () => {
    const hourly = { freezing_level_height: [700, NaN] };
    expect(freezingMarginAt({ hourly, elevation: 447 }, 0)).toBe(253);
    expect(freezingMarginAt({ hourly, elevation: 447 }, 1)).toBeUndefined();
    expect(freezingMarginAt({ hourly }, 0)).toBeUndefined();
    expect(freezingMarginAt({ hourly: {}, elevation: 447 }, 0)).toBeUndefined();
  });
});

describe('Abgleich der nächsten Stunden mit Radar und Himmelsmessung', () => {
  const t = now.getTime(), minute = 60_000;
  const radar = (wet: (m: number) => boolean) => Array.from({ length: 25 }, (_, i) => ({ t: t + i * 5 * minute, phase: wet(i * 5) ? 'rain' as const : 'dry' as const }));
  const rainy = data({ weathercode: [3, 61, 61, 61, 3, 3, 3, 3], precipitation: [0, 1, 1, 1, 0, 0, 0, 0] });
  it('nimmt der nächsten Stunde den Modellregen, wenn der Nowcast sie trocken zeigt, und lässt spätere Stunden stehen', () => {
    const hours = liveHours(rainy, now, null, false, { samples: radar(() => false), sourceT: t, sky: null });
    expect([...hours.entries()]).toEqual([[1, { code: 3, label: 'Bewölkt', source: 'radar', plain: true }]]);
  });
  it('zeigt heranziehenden Regen in der nächsten Stunde, auch wenn das Modell trocken bleibt', () => {
    const hours = liveHours(data(), now, null, false, { samples: radar(m => m >= 50 && m <= 80), sourceT: t, sky: null });
    expect([...hours.entries()]).toEqual([[1, { code: 61, label: 'Regen', source: 'radar', plain: true }]]);
  });
  it('hebt vom Radar gemeldeten Regen bei georteten Blitzen auf Gewitter', () => {
    const hours = liveHours(data(), now, null, true, { samples: radar(m => m >= 50 && m <= 80), sourceT: t, sky: null });
    expect(hours.get(1)).toEqual({ code: 95, label: 'Gewitter', source: 'lightning' });
  });
  it('lässt ohne Radarbilder und ohne Himmelsmessung alles beim Modell', () => {
    expect(liveHours(rainy, now, null, false, { samples: null, sourceT: null, sky: null }).size).toBe(0);
    expect(liveHours(rainy, now, null, false, { samples: radar(() => false), sourceT: t - 31 * minute, sky: null }).size).toBe(0);
  });
  it('lässt beobachteten Nebel vor einer trockenen Radaraussage stehen', () => {
    const hours = liveHours(data(), now, 'fog', false, { samples: radar(() => false), sourceT: t, sky: null });
    expect(hours.get(1)).toEqual({ code: 45, label: 'Nebel', source: 'live' });
  });
});
