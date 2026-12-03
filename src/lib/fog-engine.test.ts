import { describe, expect, it } from 'vitest';
import { applyFogForecast, correctOfficialMchCodes, dailyFogCode, dewPoint, diagnoseFog, fogKindOfWmo, mchFogKind } from './fog-engine';
import { mchSymbolLabel, observedCondition } from './current-conditions';
import { forecastPhase } from './hourly-phase';
import { aggregateDailyFromHourly, weatherLabel, type HourlyData } from './weather';
import type { LayerStation } from './dry-layer';

const now = Date.UTC(2026, 11, 4, 2, 0);
const place = { lat: 47.55, lon: 9.3 };
const station = (over: Partial<LayerStation>): LayerStation => ({ id: 'a', lat: 47.55, lon: 9.31, altitude: 440, humidity: 98, rain: 0, t: now - 5 * 60_000, temperature: 2, ...over });
const model = { low: 100, mid: 0, wind: 4, code: 3, mchCode: 135 };
const night = { ...place, now, daylight: false, sunMinutes: null };
const hours = (n: number, over: Record<string, number[]> = {}) => ({
  weathercode: Array<number>(n).fill(3), weathercode_mch: Array<number | null>(n).fill(135), temperature_2m: Array<number>(n).fill(0.5),
  precipitation: Array<number>(n).fill(0), windspeed_10m: Array<number>(n).fill(5), sunshine_duration: Array<number>(n).fill(0),
  cloud_cover_low: Array<number>(n).fill(100), cloud_cover_mid: Array<number>(n).fill(0), cloud_cover_high: Array<number>(n).fill(0), ...over,
});

describe('offizielle MeteoSchweiz-Codes', () => {
  it('liest nur 27 als Hochnebel und 28 als Nebel, auch nachts', () => {
    expect([27, 127, 28, 128].map(mchFogKind)).toEqual(['stratus', 'stratus', 'fog', 'fog']);
    expect([30, 33, 34, 35, 5, 133].map(mchFogKind)).toEqual([null, null, null, null, null, null]);
    expect([127, 28, 33, 30, 31, 35].map(c => mchSymbolLabel(c))).toEqual(['Hochnebel', 'Nebel', 'Regen', 'Schnee', 'Schneeregen', 'Bewölkt']);
    expect([forecastPhase(3, 30), forecastPhase(3, 133), forecastPhase(3, 31), forecastPhase(3, 127)]).toEqual(['snow', 'rain', 'sleet', null]);
  });

  it('berichtigt 29–35: Schauer statt Nebel, bedeckt statt Schneesturm', () => {
    const h = { weathercode: [45, 45, 75, 3, 2], weathercode_mch: [30, 133, 35, 5, null] };
    correctOfficialMchCodes(h);
    expect(h.weathercode).toEqual([85, 81, 3, 3, 2]);
  });
});

describe('Nebel in der Stundenprognose', () => {
  it('übernimmt Hochnebel, Nebel und gefrierenden Nebel aus den offiziellen Codes', () => {
    const h = hours(3, { cloud_cover_low: [20, 20, 20], temperature_2m: [3, 3, -1] });
    h.weathercode_mch = [127, 28, 128];
    expect(applyFogForecast(h)).toEqual(['mch', 'mch', 'mch']);
    expect(h.weathercode).toEqual([40, 45, 48]);
    expect(h.weathercode_mch).toEqual([127, 28, NaN]);
    expect([40, 45, 48, 42, 41].map(weatherLabel)).toEqual(['Hochnebel', 'Nebel', 'Gefrierender Nebel', 'Sonne und Nebel', 'Nebelfelder']);
  });

  it('leitet Hochnebel erst ab drei Stunden geschlossener tiefer Decke ab', () => {
    const deck = hours(4);
    expect(applyFogForecast(deck)).toEqual(['derived', 'derived', 'derived', 'derived']);
    expect(deck.weathercode).toEqual([40, 40, 40, 40]);
    expect(deck.weathercode_mch).toEqual([127, 127, 127, 127]);
    const short = hours(4, { cloud_cover_low: [100, 100, 40, 100] });
    applyFogForecast(short);
    expect(short.weathercode).toEqual([3, 3, 3, 3]);
  });

  it('lässt Wind, Wolken darüber, milde Luft und Sonne als gewöhnliche Bewölkung stehen', () => {
    for (const over of [{ windspeed_10m: Array<number>(4).fill(25) }, { cloud_cover_mid: Array<number>(4).fill(70) }, { temperature_2m: Array<number>(4).fill(18) }, { sunshine_duration: Array<number>(4).fill(500) }] as Record<string, number[]>[]) {
      const h = hours(4, over);
      applyFogForecast(h);
      expect(h.weathercode).toEqual([3, 3, 3, 3]);
    }
  });

  it('überschreibt nie Niederschlag oder Gewitter', () => {
    const h = hours(4, { precipitation: [0, 0.4, 0, 0] });
    h.weathercode = [61, 3, 95, 71];
    h.weathercode_mch = [128, 128, 127, 128];
    applyFogForecast(h);
    expect(h.weathercode).toEqual([61, 3, 95, 71]);
    expect(h.weathercode_mch).toEqual([128, 128, 127, 128]);
  });

  it('zeigt die Auflösung als Sonne und Nebel und ändert abgeschaltet nichts', () => {
    const h = hours(5, { sunshine_duration: [0, 0, 0, 1200, 3600], cloud_cover_low: [100, 100, 100, 60, 10] });
    h.weathercode[4] = 1;
    expect(applyFogForecast(h)).toEqual(['derived', 'derived', 'derived', 'derived', null]);
    expect(h.weathercode).toEqual([40, 40, 40, 42, 1]);
    const off = hours(4);
    expect(applyFogForecast(off, false)).toEqual([null, null, null, null]);
    expect(off.weathercode).toEqual([3, 3, 3, 3]);
  });

  it('macht aus Nebelstunden mit Sonne ein Tagessymbol Sonne und Nebel', () => {
    expect(dailyFogCode(40, 9, 0.05)).toBe(40);
    expect(dailyFogCode(40, 9, 0.3)).toBe(42);
    expect(dailyFogCode(1, 4, 0.5)).toBe(42);
    expect(dailyFogCode(1, 1, 0.5)).toBe(1);
    expect(dailyFogCode(3, 5, 0)).toBe(3);
    expect(dailyFogCode(1, 4, 0.5, false)).toBe(1);
    const time = Array.from({ length: 24 }, (_, i) => `2026-12-04T${String(i).padStart(2, '0')}:00`);
    const base = { ...hours(24), time, precipitation_probability: Array<number>(24).fill(0), windgusts_10m: Array<number>(24).fill(8), winddirection_10m: Array<number>(24).fill(60), snowfall: Array<number>(24).fill(0) } as unknown as HourlyData;
    applyFogForecast(base);
    expect(aggregateDailyFromHourly(base, '2026-12-04')['weathercode']).toBe(40);
  });
});

describe('Nebel aus Stationsmessungen', () => {
  it('erkennt nachts Bodennebel nur mit Sättigung, schwachem Wind und einer zweiten Stütze', () => {
    expect(dewPoint(2, 98)).toBeGreaterThan(1.6);
    const two = [station({}), station({ id: 'b', lon: 9.36, humidity: 96 })];
    expect(diagnoseFog({ ...night, stations: two, model })).toBe('fog');
    expect(diagnoseFog({ ...night, stations: two.map(s => ({ ...s, temperature: -1 })), model })).toBe('freezing-fog');
    expect(diagnoseFog({ ...night, stations: [station({})], model: { ...model, low: 10 } })).toBeNull();
    expect(diagnoseFog({ ...night, stations: two, model: { ...model, wind: 20 } })).toBeNull();
    expect(diagnoseFog({ ...night, stations: [station({ rain: 0.2 }), two[1]!], model })).toBeNull();
    expect(diagnoseFog({ ...night, stations: [station({ t: now - 50 * 60_000 })], model })).toBeNull();
    expect(diagnoseFog({ ...night, stations: two, model }, false)).toBeNull();
  });

  it('erkennt Hochnebel nur mit gemessener Inversion und tiefer Modelldecke', () => {
    const ground = station({ humidity: 88, temperature: 0 });
    const hill = station({ id: 'h', lat: 47.43, lon: 9.4, altitude: 780, humidity: 40, temperature: 3 });
    expect(diagnoseFog({ ...night, stations: [ground, hill], model })).toBe('stratus');
    expect(diagnoseFog({ ...night, stations: [ground], model })).toBeNull();
    expect(diagnoseFog({ ...night, stations: [ground, { ...hill, temperature: -4 }], model })).toBeNull();
    expect(diagnoseFog({ ...night, stations: [ground, hill], model: { ...model, low: 30, mchCode: 102, code: 1 } })).toBeNull();
    expect(diagnoseFog({ ...night, stations: [ground, hill], model: null })).toBeNull();
  });

  it('behauptet am Tag nichts gegen gemessenen oder unbekannten Sonnenschein und meldet die Auflösung', () => {
    const two = [station({}), station({ id: 'b', lon: 9.36, humidity: 97 })];
    const day = { ...place, now, daylight: true, stations: two, model };
    expect(diagnoseFog({ ...day, sunMinutes: 10 })).toBeNull();
    expect(diagnoseFog({ ...day, sunMinutes: null })).toBeNull();
    expect(diagnoseFog({ ...day, sunMinutes: 0 })).toBe('fog');
    expect(diagnoseFog({ ...day, sunMinutes: 3 })).toBe('fog-sun');
  });

  it('meldet Nebelfelder, wenn eine nahe Station klar trockener ist', () => {
    const hill = station({ id: 'h', lat: 47.43, lon: 9.4, altitude: 780, humidity: 40, temperature: 4 });
    const stations = [station({}), station({ id: 'b', lon: 9.36, humidity: 80 }), hill];
    expect(diagnoseFog({ ...night, stations, model: { ...model, low: 20, mchCode: 102, code: 1 } })).toBe('fog-patches');
  });
});

describe('Live-Symbol mit Nebelerkennung', () => {
  const sun = { minutes: 0, humidity: 90 };
  it('nutzt die Ableitung nachts und lässt Radar und Sonnenschein vorgehen', () => {
    expect(observedCondition({ modelCode: 3, radarNow: 'dry', sun: null, elevation: -20, fog: 'stratus' })).toEqual({ kind: 'stratus', source: 'derived' });
    expect(observedCondition({ modelCode: 3, radarNow: 'dry', sun: null, elevation: -20 })).toEqual({ kind: 'model', source: 'model' });
    expect(observedCondition({ modelCode: 3, radarNow: 'rain', sun: null, elevation: -20, fog: 'fog' })).toEqual({ kind: 'rain', source: 'radar' });
    expect(observedCondition({ modelCode: 3, radarNow: 'dry', sun: { minutes: 9, humidity: 99 }, elevation: 20, fog: 'fog' })).toEqual({ kind: 'mostly-clear', source: 'station' });
    expect(observedCondition({ modelCode: 3, radarNow: 'dry', sun, elevation: 20, fog: 'freezing-fog' })).toEqual({ kind: 'freezing-fog', source: 'derived' });
    expect(observedCondition({ modelCode: 3, radarNow: 'dry', sun: { minutes: 4, humidity: 99 }, elevation: 20, fog: 'fog-sun' })).toEqual({ kind: 'fog-sun', source: 'derived' });
    expect(observedCondition({ modelCode: 40, radarNow: 'dry', sun, elevation: 20 })).toEqual({ kind: 'stratus', source: 'station' });
    expect(fogKindOfWmo(3)).toBeNull();
  });
});
