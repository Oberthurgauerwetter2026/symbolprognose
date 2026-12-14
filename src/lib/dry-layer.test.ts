import { describe, expect, it } from 'vitest';
import { dryLayerBelow, firstWetRate, rainUnconfirmed, parseLayerStations, parseModelLayers, rateFromRgb, type LayerStation } from './dry-layer';

const now = Date.parse('2026-11-29T18:05:00Z');
const amriswil = { lat: 47.547, lon: 9.3, now };
const station = (over: Partial<LayerStation>): LayerStation => ({ id: 'GUT', lat: 47.6019, lon: 9.2789, altitude: 442, humidity: 93, rain: 0, t: now - 5 * 60_000, ...over });
const hoernli = (humidity: number) => station({ id: 'HOE', lat: 47.3708, lon: 8.9417, altitude: 1134, humidity });
const stGallen = (humidity: number) => station({ id: 'STG', lat: 47.4255, lon: 9.3985, altitude: 778, humidity });

describe('trockene Schicht unter dem Radar-Niederschlag', () => {
  it('erkennt trockene Luft auf 800 bis 1200 m, auch wenn es am Boden feucht ist', () => {
    expect(dryLayerBelow({ ...amriswil, phase: 'snow', rate: 0.1, stations: [station({}), stGallen(92), hoernli(36)], model: null })).toBe(true);
  });
  it('lässt die Radaraussage stehen, wenn alle Schichten feucht sind', () => {
    expect(dryLayerBelow({ ...amriswil, phase: 'snow', rate: 0.1, stations: [station({}), stGallen(92), hoernli(90)], model: [{ altitude: 1540, humidity: 95 }] })).toBe(false);
  });
  it('füllt Höhen ohne Station mit dem Modell, überstimmt aber keine Messung', () => {
    expect(dryLayerBelow({ ...amriswil, phase: 'rain', rate: 0.3, stations: [station({}), stGallen(92)], model: [{ altitude: 860, humidity: 40 }, { altitude: 1540, humidity: 50 }] })).toBe(true);
    expect(dryLayerBelow({ ...amriswil, phase: 'rain', rate: 0.3, stations: [station({}), stGallen(92)], model: [{ altitude: 860, humidity: 40 }] })).toBe(false);
    expect(dryLayerBelow({ ...amriswil, phase: 'rain', rate: 0.3, stations: [], model: [{ altitude: 860, humidity: 40 }] })).toBe(true);
  });
  it('nimmt schwachen Regen und Schnee unter 75 % Feuchte zurück', () => {
    expect(dryLayerBelow({ ...amriswil, phase: 'snow', rate: 0.1, stations: [hoernli(72)], model: null })).toBe(true);
    expect(dryLayerBelow({ ...amriswil, phase: 'rain', rate: 0.1, stations: [hoernli(72)], model: null })).toBe(true);
    expect(dryLayerBelow({ ...amriswil, phase: 'rain', rate: 0.1, stations: [hoernli(80)], model: null })).toBe(false);
  });
  it('nimmt nichts zurück bei kräftigem Niederschlag, gemessenem Regen, gefrierendem Regen oder fehlenden Angaben', () => {
    expect(dryLayerBelow({ ...amriswil, phase: 'snow', rate: 2, stations: [hoernli(36)], model: null })).toBe(false);
    expect(dryLayerBelow({ ...amriswil, phase: 'snow', rate: 0.1, stations: [station({ rain: 0.2 }), hoernli(36)], model: null })).toBe(false);
    expect(dryLayerBelow({ ...amriswil, phase: 'freezing-rain', rate: 0.1, stations: [hoernli(36)], model: null })).toBe(false);
    expect(dryLayerBelow({ ...amriswil, phase: 'snow', rate: 0.1, stations: [], model: null })).toBe(false);
  });
  it('verwendet keine alten oder weit entfernten Tieflandmessungen', () => {
    expect(dryLayerBelow({ ...amriswil, phase: 'snow', rate: 0.1, stations: [hoernli(36)].map(s => ({ ...s, t: now - 45 * 60_000 })), model: null })).toBe(false);
    expect(dryLayerBelow({ ...amriswil, phase: 'snow', rate: 0.1, stations: [station({ id: 'WAE', lat: 47.2208, lon: 8.6777, altitude: 488, humidity: 40 })], model: null })).toBe(false);
  });
  it('liest Stärke, Stationen und Modellschichten aus den Rohdaten', () => {
    expect(rateFromRgb(120, 180, 235)).toBe(0.1);
    expect(rateFromRgb(60, 168, 80)).toBe(2);
    expect(firstWetRate([{ t: now, phase: 'dry' }, { t: now + 300_000, phase: 'snow', rate: 0.3 }], now)).toBe(0.3);
    expect(firstWetRate([{ t: now, phase: 'dry' }], now)).toBeNull();
    const feature = (value: number) => ({ id: 'HOE', geometry: { coordinates: [2713500, 1247750] }, properties: { value, altitude: '1133.82', reference_ts: '2026-11-29T18:00:00Z' } });
    expect(parseLayerStations({ features: [feature(36.1)] }, { features: [feature(0)] })).toMatchObject([{ id: 'HOE', altitude: 1133.82, humidity: 36.1, rain: 0 }]);
    const hour = Date.parse('2026-11-29T18:00:00Z') / 1000;
    expect(parseModelLayers({ hourly: { time: [hour, hour + 3600], relative_humidity_925hPa: [58, 63], relative_humidity_850hPa: [43, 61], geopotential_height_925hPa: [857, 861], geopotential_height_850hPa: [1542, 1547] } }, now))
      .toEqual([{ altitude: 857, humidity: 58 }, { altitude: 1542, humidity: 43 }]);
    expect(parseModelLayers({ hourly: { time: [hour - 7200] } }, now)).toBeNull();
  });
});

describe('schwacher Radarregen braucht einen Regenmesser', () => {
  const salmsach = (over: Partial<LayerStation>) => station({ id: 'SAL', lat: 47.556, lon: 9.37, ...over });
  const check = (rate: number | null, stations: LayerStation[], phase: 'rain' | 'snow' = 'rain') => rainUnconfirmed({ ...amriswil, phase, rate, stations });
  it('zeigt keinen Regen, wenn alle Messer in der Nähe trocken bleiben', () => {
    expect(check(0.5, [station({}), salmsach({})])).toBe(true);
    expect(check(0.5, [station({ lat: 47.55, lon: 9.31 })])).toBe(true);
  });
  it('zeigt Regen, sobald ein Messer in der Nähe etwas misst, auch nur in der letzten halben Stunde', () => {
    expect(check(0.5, [station({ rain: 0.1 }), salmsach({})])).toBe(false);
    expect(check(0.5, [station({ rain: 0, rain30: 0.2 }), salmsach({})])).toBe(false);
  });
  it('lässt kräftigen Regen, Schnee und unbekannte Stärke beim Radar', () => {
    expect(check(1, [station({}), salmsach({})])).toBe(false);
    expect(check(0.5, [station({}), salmsach({})], 'snow')).toBe(false);
    expect(check(null, [station({}), salmsach({})])).toBe(false);
  });
  it('urteilt nicht ohne genügend frische, nahe und eisfreie Messer', () => {
    expect(check(0.5, [])).toBe(false);
    expect(check(0.5, [station({})])).toBe(false);
    expect(check(0.5, [station({ t: now - 45 * 60_000 }), salmsach({ t: now - 45 * 60_000 })])).toBe(false);
    expect(check(0.5, [station({ rain: null }), salmsach({ temperature: 0.4 })])).toBe(false);
    expect(check(0.5, [stGallen(92), hoernli(90)])).toBe(false);
  });
});
