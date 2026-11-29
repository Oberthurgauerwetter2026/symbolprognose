import { describe, expect, it } from 'vitest';
import { lv95ToWgs84, mchSymbolLabel, nearestSunStation, observedCondition, parseSunStations, radarPhaseNow, sunElevation, type SunStation } from './current-conditions';

const noon = Date.parse('2026-06-21T11:25:00Z');
const station = (over: Partial<SunStation> = {}): SunStation => ({ id: 'GUT', name: 'Güttingen', lat: 47.6019, lon: 9.2789, altitude: 440, minutes: 10, humidity: 60, t: noon - 10 * 60_000, ...over });

describe('IST-Zustand am Ort', () => {
  it('beschriftet das Prognosesymbol nach demselben Code wie das Bild', () => {
    expect(mchSymbolLabel(115)).toBe('Schnee');
    expect(mchSymbolLabel(15)).toBe('Schnee');
    expect(mchSymbolLabel(21)).toBe('Schneeregen');
    expect(mchSymbolLabel(108)).toBe('Regen');
    expect(mchSymbolLabel(6)).toBe('Nieselregen');
    expect(mchSymbolLabel(5)).toBe('Bewölkt');
    expect(mchSymbolLabel(null)).toBeNull();
    expect(mchSymbolLabel(undefined)).toBeNull();
  });
  it('zeigt gemessenen Niederschlag, auch wenn das Modell Sonne meldet', () => {
    expect(observedCondition({ modelCode: 0, radarNow: 'rain', sun: { minutes: 10, humidity: 50 }, elevation: 40 })).toEqual({ kind: 'rain', source: 'radar' });
    expect(observedCondition({ modelCode: 3, radarNow: 'snow', sun: null, elevation: -20 })).toEqual({ kind: 'snow', source: 'radar' });
    expect(observedCondition({ modelCode: 95, radarNow: 'rain', sun: null, elevation: 40 })).toEqual({ kind: 'thunder', source: 'radar' });
  });
  it('zeigt bedeckt statt Niederschlag, wenn er in trockener Luft verdunstet', () => {
    expect(observedCondition({ modelCode: 71, radarNow: 'snow', sun: null, elevation: -20, aloft: true })).toEqual({ kind: 'cloudy', source: 'radar' });
    expect(observedCondition({ modelCode: 3, radarNow: 'freezing-rain', sun: null, elevation: -20, aloft: true })).toEqual({ kind: 'freezing-rain', source: 'radar' });
  });
  it('nimmt Modellregen zurück, wenn das Radar am Ort trocken misst', () => {
    expect(observedCondition({ modelCode: 61, radarNow: 'dry', sun: null, elevation: -20 })).toEqual({ kind: 'cloudy', source: 'radar' });
    expect(observedCondition({ modelCode: 61, radarNow: 'dry', sun: { minutes: 10, humidity: 50 }, elevation: 40 })).toEqual({ kind: 'mostly-clear', source: 'station' });
  });
  it('lässt Modellregen stehen, wenn kein Radar verfügbar ist', () => {
    expect(observedCondition({ modelCode: 61, radarNow: null, sun: { minutes: 10, humidity: 50 }, elevation: 40 })).toEqual({ kind: 'model', source: 'model' });
  });
  it('leitet Sonne, Wolken und Nebel tagsüber aus der Sonnenscheinmessung ab', () => {
    expect(observedCondition({ modelCode: 0, radarNow: 'dry', sun: { minutes: 10, humidity: 50 }, elevation: 40 })).toEqual({ kind: 'clear', source: 'station' });
    expect(observedCondition({ modelCode: 3, radarNow: 'dry', sun: { minutes: 5, humidity: 50 }, elevation: 40 })).toEqual({ kind: 'partly-cloudy', source: 'station' });
    expect(observedCondition({ modelCode: 0, radarNow: 'dry', sun: { minutes: 0, humidity: 80 }, elevation: 40 })).toEqual({ kind: 'cloudy', source: 'station' });
    expect(observedCondition({ modelCode: 0, radarNow: 'dry', sun: { minutes: 0, humidity: 98 }, elevation: 40 })).toEqual({ kind: 'fog', source: 'station' });
  });
  it('schliesst bei tiefer Sonne und nachts nicht aus fehlendem Sonnenschein auf Wolken', () => {
    expect(observedCondition({ modelCode: 0, radarNow: 'dry', sun: { minutes: 0, humidity: 98 }, elevation: 5 })).toEqual({ kind: 'model', source: 'model' });
    expect(observedCondition({ modelCode: 0, radarNow: 'dry', sun: { minutes: 0, humidity: 98 }, elevation: -30 })).toEqual({ kind: 'model', source: 'model' });
  });
  it('bleibt ohne Modell und ohne Messung nicht verfügbar', () => {
    expect(observedCondition({ modelCode: null, radarNow: 'dry', sun: null, elevation: 40 })).toBeNull();
    expect(observedCondition({ modelCode: null, radarNow: null, sun: null, elevation: 40 })).toBeNull();
  });
  it('liest den Radarzustand von jetzt, nicht den angekündigten', () => {
    expect(radarPhaseNow(null)).toBeNull();
    expect(radarPhaseNow({ phase: 'dry', minutes: 0, horizon: 60 })).toBe('dry');
    expect(radarPhaseNow({ phase: 'rain', minutes: 25, horizon: 60 })).toBe('dry');
    expect(radarPhaseNow({ phase: 'rain', minutes: 0, horizon: 60 })).toBe('rain');
    expect(radarPhaseNow({ phase: 'snow', minutes: 15, horizon: 60, trend: 'ending' })).toBe('snow');
  });
  it('wählt nur nahe, frische Tiefland-Stationen', () => {
    const far = station({ id: 'KLO', lat: 47.48, lon: 8.54 });
    const peak = station({ id: 'SAE', lat: 47.2494, lon: 9.3435, altitude: 2501 });
    const old = station({ id: 'BIZ', lat: 47.51, lon: 9.26, t: noon - 45 * 60_000 });
    expect(nearestSunStation([far, peak, old, station()], 47.55, 9.3, noon)?.id).toBe('GUT');
    expect(nearestSunStation([far, peak, old], 47.55, 9.3, noon)).toBeNull();
  });
  it('rechnet Sonnenhöhe und Landeskoordinaten plausibel', () => {
    expect(sunElevation(47.55, 9.3, noon)).toBeGreaterThan(64);
    expect(sunElevation(47.55, 9.3, noon)).toBeLessThan(67);
    expect(sunElevation(47.55, 9.3, Date.parse('2026-06-21T23:25:00Z'))).toBeLessThan(-15);
    const gut = lv95ToWgs84(2738419.77, 1273959.19);
    expect(gut.lat).toBeCloseTo(47.602, 2);
    expect(gut.lon).toBeCloseTo(9.279, 2);
  });
  it('übernimmt nur Stationen der Region samt zeitgleicher Feuchte', () => {
    const feature = (id: string, e: number, n: number, value: number) => ({ id, geometry: { coordinates: [e, n] }, properties: { station_name: id, value, reference_ts: '2026-06-21T11:20:00Z', altitude: '440.00' } });
    const out = parseSunStations({ features: [feature('GUT', 2738419.77, 1273959.19, 7), feature('AIG', 2560401.76, 1130712.97, 10)] }, { features: [feature('GUT', 2738419.77, 1273959.19, 88)] });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: 'GUT', minutes: 7, humidity: 88, altitude: 440 });
    expect(parseSunStations(null, null)).toEqual([]);
  });
});
