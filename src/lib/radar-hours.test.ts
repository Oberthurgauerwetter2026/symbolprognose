import { describe, expect, it } from 'vitest';
import { hourRadar, radarCode, reconcileHour, skyOf } from './radar-hours';
import type { PointSample } from './point-nowcast';

const minute = 60_000;
const now = Date.parse('2026-12-11T13:30:00Z');
const series = (minutes: number, wetAt: number[] = []): PointSample[] =>
  Array.from({ length: minutes / 5 + 1 }, (_, i) => ({ t: now + i * 5 * minute, phase: wetAt.includes(i * 5) ? 'rain' as const : 'dry' as const, ...(wetAt.includes(i * 5) ? { rate: 3 } : {}) }));
const hour = (samples: PointSample[], sourceT = now) => hourRadar(samples, sourceT, now, now + 30 * minute, now + 90 * minute);

describe('Radar-Nowcast für eine Prognosestunde', () => {
  it('meldet trocken, wenn 45 Minuten der Stunde lückenlos trocken sind', () => {
    expect(hour(series(120))).toEqual({ state: 'dry' });
    expect(hour(series(75))).toEqual({ state: 'dry' });
  });
  it('macht ohne genügend Abdeckung keine Trockenaussage', () => {
    expect(hour(series(65))).toBeNull();
  });
  it('meldet nass ab 15 Minuten Niederschlag in der Stunde', () => {
    expect(hour(series(120, [40, 45, 50]))).toEqual({ state: 'wet', phase: 'rain', rate: 3 });
    expect(hour(series(65, [40, 45, 50]))).toEqual({ state: 'wet', phase: 'rain', rate: 3 });
  });
  it('lässt bei wenigen nassen Minuten das Modell stehen', () => {
    expect(hour(series(120, [40, 45]))).toBeNull();
  });
  it('zählt Niederschlag vor der Stunde nicht mit', () => {
    expect(hour(series(120, [0, 5, 10, 15]))).toEqual({ state: 'dry' });
  });
  it('macht mit alter Messung oder fehlendem Bild keine Aussage', () => {
    expect(hour(series(120), now - 31 * minute)).toBeNull();
    const broken = series(120);
    broken[4] = { t: now + 20 * minute, phase: null };
    expect(hour(broken)).toBeNull();
    expect(hour(series(120).filter(s => s.t < now + 40 * minute || s.t > now + 60 * minute))).toBeNull();
  });
  it('wertet vom Rest der laufenden Stunde nur aus, was mindestens 20 Minuten dauert', () => {
    expect(hourRadar(series(120), now, now, now - 30 * minute, now + 30 * minute)).toEqual({ state: 'dry' });
    expect(hourRadar(series(120), now, now, now - 45 * minute, now + 15 * minute)).toBeNull();
  });
});

describe('Abgleich einer Stunde mit Radar und Himmelsmessung', () => {
  it('nimmt dem Modell den Regen, wenn das Radar die Stunde trocken zeigt', () => {
    expect(reconcileHour({ code: 61, lead: 1, radar: { state: 'dry' }, sky: null })).toEqual({ code: 3, label: 'Bewölkt', source: 'radar' });
    expect(reconcileHour({ code: 95, lead: 0, radar: { state: 'dry' }, sky: 1 })).toEqual({ code: 1, label: 'Heiter', source: 'radar' });
    expect(reconcileHour({ code: 80, lead: 1, radar: { state: 'dry' }, sky: 0 })).toEqual({ code: 2, label: 'Wechselnd bewölkt', source: 'radar' });
  });
  it('zeigt heranziehenden Niederschlag, den das Modell nicht hat', () => {
    expect(reconcileHour({ code: 3, lead: 1, radar: { state: 'wet', phase: 'rain', rate: 0.5 }, sky: null })).toEqual({ code: 61, label: 'Regen', source: 'radar' });
    expect(reconcileHour({ code: 2, lead: 0, radar: { state: 'wet', phase: 'snow', rate: 3 }, sky: 3 })).toEqual({ code: 73, label: 'Schnee', source: 'radar' });
  });
  it('lässt übereinstimmende und unbelegte Stunden beim Modell', () => {
    expect(reconcileHour({ code: 63, lead: 1, radar: { state: 'wet', phase: 'rain', rate: 1 }, sky: null })).toBeNull();
    expect(reconcileHour({ code: 63, lead: 1, radar: null, sky: 0 })).toBeNull();
    expect(reconcileHour({ code: 3, lead: 1, radar: { state: 'dry' }, sky: null })).toBeNull();
  });
  it('ändert ab der übernächsten Stunde nichts mehr', () => {
    expect(reconcileHour({ code: 61, lead: 2, radar: { state: 'dry' }, sky: 0 })).toBeNull();
    expect(reconcileHour({ code: 0, lead: 2, radar: null, sky: 3 })).toBeNull();
  });
  it('übernimmt die gemessene Bewölkung jetzt ganz und für die nächste Stunde nur als Mittelweg', () => {
    expect(reconcileHour({ code: 0, lead: 0, radar: null, sky: 3 })).toEqual({ code: 3, label: 'Bewölkt', source: 'sky' });
    expect(reconcileHour({ code: 0, lead: 1, radar: null, sky: 3 })).toEqual({ code: 2, label: 'Wechselnd bewölkt', source: 'sky' });
    expect(reconcileHour({ code: 3, lead: 1, radar: { state: 'dry' }, sky: 0 })).toEqual({ code: 2, label: 'Wechselnd bewölkt', source: 'sky' });
    expect(reconcileHour({ code: 2, lead: 1, radar: null, sky: 3 })).toBeNull();
    expect(reconcileHour({ code: 45, lead: 0, radar: null, sky: 0 })).toBeNull();
  });
  it('liest die Bewölkung nur aus Messungen', () => {
    expect(skyOf({ kind: 'cloudy', source: 'station' })).toBe(3);
    expect(skyOf({ kind: 'clear', source: 'webcam' })).toBe(0);
    expect(skyOf({ kind: 'cloudy', source: 'radar' })).toBeNull();
    expect(skyOf({ kind: 'fog', source: 'station' })).toBeNull();
    expect(skyOf({ kind: 'model', source: 'model' })).toBeNull();
  });
  it('wählt den Code nach Phase und Stärke', () => {
    expect([radarCode('rain', null), radarCode('rain', 3), radarCode('rain', 9), radarCode('snow', 0.4), radarCode('freezing-rain', 0.4)]).toEqual([61, 63, 65, 71, 66]);
  });
});
