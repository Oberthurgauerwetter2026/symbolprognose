import { describe, expect, it } from 'vitest';
import type { LayerStation } from './dry-layer';
import { adjustHour, forecastPhase, hourColumn, modelColumnTimeline, projectedWarm, wetBulb } from './hourly-phase';

const hour = { temp: 0.5, tempNow: 0.5, precip: 0.6, lead: 1 };

describe('Stundenvorschau im Abgleich mit der Messung', () => {
  it('zeigt Regen statt Schnee, wenn es am Boden gesättigt +3 °C hat', () => {
    expect(adjustHour({ ...hour, phase: 'snow', column: { ground: 3, humidity: 96, warm: 0.5 } })).toEqual({ temp: 3, phase: 'rain' });
  });
  it('zeigt Schneeregen zwischen 1 und 2.5 °C', () => {
    expect(adjustHour({ ...hour, phase: 'snow', column: { ground: 1.8, humidity: 100, warm: -1 } }).phase).toBe('sleet');
  });
  it('lässt Schnee bei Isothermie um 0 °C bis zum Boden stehen', () => {
    expect(adjustHour({ ...hour, phase: 'snow', column: { ground: 0.9, humidity: 98, warm: 0.2 } }).phase).toBeNull();
  });
  it('lässt Schnee bei trockener Luft und kräftigem Niederschlag stehen (Niederschlagsabkühlung)', () => {
    expect(wetBulb(3.5, 55)).toBeLessThan(1);
    expect(adjustHour({ ...hour, phase: 'snow', precip: 2, column: { ground: 3.5, humidity: 55, warm: -1 } }).phase).toBeNull();
    expect(adjustHour({ ...hour, phase: 'snow', precip: 0.3, column: { ground: 3.5, humidity: 55, warm: -1 } }).phase).toBe('sleet');
  });
  it('schliesst Schnee bei einer warmen Schicht bis 1500 m aus', () => {
    expect(adjustHour({ ...hour, phase: 'snow', column: { ground: 0.5, humidity: 95, warm: 4 } }).phase).toBe('rain');
    expect(adjustHour({ ...hour, phase: 'snow', column: { ground: 0.5, humidity: 95, warm: 2 } }).phase).toBe('sleet');
  });
  it('macht aus Regen nur mit bekannter kalter Säule Schnee', () => {
    const rain = { ...hour, phase: 'rain' as const, temp: 3, tempNow: 3 };
    expect(adjustHour({ ...rain, column: { ground: 0.3, humidity: 97, warm: -2 } }).phase).toBe('snow');
    expect(adjustHour({ ...rain, column: { ground: 0.3, humidity: 97, warm: null } }).phase).toBeNull();
  });
  it('hält bei gleichbleibendem Modell Regen bis zur achten Stunde statt künstlich auszuklingen', () => {
    const column = { ground: 3, humidity: 100, warm: 0 };
    for (const lead of [1, 3, 5, 6.5, 8]) expect(adjustHour({ ...hour, phase: 'snow', lead, column })).toEqual({ temp: 3, phase: 'rain' });
    expect(adjustHour({ ...hour, phase: 'snow', temp: 1.5, lead: 8, column })).toEqual({ temp: 4, phase: 'rain' });
    expect(adjustHour({ ...hour, phase: 'snow', lead: 9, column })).toEqual({ temp: 0.5, phase: null });
  });
  it('lässt Schnee zu, wenn Boden und Höhenmodell deutlich abkühlen', () => {
    const column = { ground: 3, humidity: 100, warm: 4 };
    expect(adjustHour({ ...hour, phase: 'rain', temp: -2.5, lead: 8, column, warm: -1 })).toEqual({ temp: 0, phase: 'snow' });
  });
  it('rechnet eine warme Höhenschicht nicht mit der Bodenabkühlung weg', () => {
    const column = { ground: 3, humidity: 100, warm: 4 };
    expect(adjustHour({ ...hour, phase: 'snow', temp: -2.5, lead: 8, column })).toEqual({ temp: 0, phase: 'rain' });
  });
  it('berechnet nach einer neuen Messung die gesamte Vorschau neu', () => {
    expect(adjustHour({ ...hour, phase: 'rain', lead: 8, column: { ground: 0.5, humidity: 100, warm: -1 } })).toEqual({ temp: 0.5, phase: 'snow' });
    expect(adjustHour({ ...hour, phase: 'rain', lead: 8, column: { ground: 3, humidity: 100, warm: -1 } })).toEqual({ temp: 3, phase: null });
  });
  it('ändert ohne Messung, bei unglaubwürdiger Abweichung und in trockenen Stunden kein Symbol', () => {
    expect(adjustHour({ ...hour, phase: 'snow', column: null })).toEqual({ temp: 0.5, phase: null });
    expect(adjustHour({ ...hour, phase: 'snow', column: { ground: 7, humidity: 90, warm: null } })).toEqual({ temp: 0.5, phase: null });
    expect(adjustHour({ ...hour, phase: null, column: { ground: 3, humidity: 96, warm: 0.5 } })).toEqual({ temp: 3, phase: null });
  });
  it('liest die Niederschlagsart des Modells und lässt Gewitter und gefrierenden Regen unberührt', () => {
    expect(forecastPhase(3, 116)).toBe('snow');
    expect(forecastPhase(3, 21)).toBe('sleet');
    expect(forecastPhase(3, 17)).toBe('rain');
    expect(forecastPhase(95, 12)).toBeNull();
    expect(forecastPhase(73, undefined)).toBe('snow');
    expect(forecastPhase(66, undefined)).toBeNull();
    expect(forecastPhase(3, undefined)).toBeNull();
  });
  it('nimmt nur eine frische Tieflandstation auf ähnlicher Höhe wie der Ort', () => {
    const now = Date.parse('2026-11-29T18:05:00Z');
    const own: LayerStation = { id: 'own', lat: 47.5531, lon: 9.3204, altitude: 437, humidity: 93, rain: 0, t: now - 5 * 60_000, temperature: 2.4 };
    const hoernli: LayerStation = { ...own, id: 'HOE', lat: 47.3708, lon: 8.9417, altitude: 1134, temperature: -1.5 };
    const place = { lat: 47.547, lon: 9.3, now, model: [{ altitude: 1500, humidity: 90, temperature: -3 }], stations: [own, hoernli] };
    expect(hourColumn({ ...place, elevation: 450 })).toMatchObject({ ground: 2.4, humidity: 93, warm: -1.5 });
    expect(hourColumn({ ...place, elevation: null })).not.toBeNull();
    expect(hourColumn({ ...place, elevation: 900 })).toBeNull();
    expect(hourColumn({ ...place, elevation: 450, stations: [{ ...own, t: now - 45 * 60_000 }, hoernli] })).toBeNull();
  });
  it('wendet den eigenen Höhenmodelltrend auf jede gemessene Schicht an', () => {
    const column = { ground: 3, humidity: 100, warm: 4, levels: [{ altitude: 778, temperature: 4 }, { altitude: 1134, temperature: 2 }] };
    const current = [{ altitude: 800, humidity: 100, temperature: 1 }, { altitude: 1500, humidity: 100, temperature: -1 }];
    expect(projectedWarm(column, current, [{ altitude: 810, humidity: 100, temperature: -4 }, { altitude: 1510, humidity: 100, temperature: -6 }])).toBe(-1);
    expect(projectedWarm(column, current, [{ altitude: 810, humidity: 100, temperature: 2 }, { altitude: 1510, humidity: 100, temperature: -6 }])).toBe(5);
    expect(projectedWarm(column, current, null)).toBe(4);
  });
  it('ordnet Höhenwerte ihren UTC-Stunden zu und lässt fehlende Stunden leer', () => {
    const t = Date.parse('2026-11-29T21:00:00Z');
    const doc = { hourly: { time: [t / 1000, t / 1000 + 3600, t / 1000 + 7200], geopotential_height_925hPa: [800, 810, null], relative_humidity_925hPa: [90, 95, null], temperature_925hPa: [3, -2, null] } };
    expect(modelColumnTimeline(doc)).toEqual([{ t, layers: [{ altitude: 800, humidity: 90, temperature: 3 }] }, { t: t + 3_600_000, layers: [{ altitude: 810, humidity: 95, temperature: -2 }] }]);
    expect(modelColumnTimeline(null)).toEqual([]);
  });
});
