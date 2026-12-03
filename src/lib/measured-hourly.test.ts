import { describe, expect, it } from 'vitest';
import { measuredHours, needsMeasuredHours } from './measured-hourly';
import type { HourColumn, TimedColumn } from './hourly-phase';

const now = new Date('2026-11-29T21:23:00Z');
const data = {
  timezone: 'Europe/Zurich',
  hourly: {
    time: Array.from({ length: 11 }, (_, i) => new Date(Date.UTC(2026, 10, 29, 22 + i)).toISOString().slice(0, 16)),
    temperature_2m: Array<number>(11).fill(0.5),
    weathercode: Array<number>(11).fill(73),
    weathercode_mch: Array<number>(11).fill(116),
    precipitation: Array<number>(11).fill(0.6),
  },
};
const column: HourColumn = { ground: 3, humidity: 100, warm: 0.5, levels: [{ altitude: 800, temperature: 0.5 }, { altitude: 1500, temperature: -2 }] };
const timeline: TimedColumn[] = Array.from({ length: 9 }, (_, i) => ({ t: Date.parse('2026-11-29T21:00:00Z') + i * 3_600_000, layers: [{ altitude: 800, humidity: 100, temperature: 0.5 }, { altitude: 1500, humidity: 100, temperature: -2 }] }));

describe('Gemeinsamer Abgleich für Startseite und ausführliche App-Prognose', () => {
  it('zeigt bei gleichbleibendem Modell in beiden Ansichten bis Stunde acht 3 °C und Regen', () => {
    const preview = measuredHours(data, now, column, timeline);
    const detail = measuredHours(data, now, column, timeline);
    for (let i = 1; i <= 8; i++) {
      expect(preview.get(i)).toEqual({ temp: 3, phase: 'rain', label: 'Regen', mchCode: 17 });
      expect(detail.get(i)).toEqual(preview.get(i));
    }
    expect(detail.has(9)).toBe(false);
    expect(data.hourly.temperature_2m[8]).toBe(0.5);
    expect(data.hourly.weathercode_mch[8]).toBe(116);
    expect(data.hourly.precipitation[8]).toBe(0.6);
  });
  it('lässt bei echter Boden- und Höhenabkühlung Schnee in der achten Stunde zu', () => {
    const cooling = { ...data, hourly: { ...data.hourly, temperature_2m: data.hourly.temperature_2m.map((t, i) => i === 8 ? -2.5 : t) } };
    const heights = timeline.map((entry, i) => i === 8 ? { ...entry, layers: entry.layers.map(layer => ({ ...layer, temperature: (layer.temperature ?? 0) - 4 })) } : entry);
    expect(measuredHours(cooling, now, column, heights).get(8)).toEqual({ temp: 0, phase: 'snow', label: 'Schnee', mchCode: 19 });
  });
  it('bestätigt Schnee bei Niederschlagsabkühlung trotz 3.5 °C ohne trockenes Symbol-Gate', () => {
    const wet = { ...data, hourly: { ...data.hourly, precipitation: Array<number>(11).fill(2) } };
    expect(measuredHours(wet, now, { ground: 3.5, humidity: 55, warm: -1 }, []).get(1)).toEqual({ temp: 3.5, phase: 'snow', label: 'Schnee', mchCode: 19 });
  });
  it('berechnet nach neuen Messungen alle Stunden neu', () => {
    expect(measuredHours(data, now, column, timeline).get(8)?.temp).toBe(3);
    expect(measuredHours(data, now, { ground: 0.8, humidity: 100, warm: 0.2 }, []).get(8)).toMatchObject({ temp: 0.8, phase: 'snow' });
  });
  it('lässt ohne gültige Messsäule, wie in Einbettungen, die Rohprognose unangetastet', () => {
    expect(measuredHours(data, now, null, timeline).size).toBe(0);
    expect(measuredHours(data, now, { ...column, ground: 7 }, timeline).size).toBe(0);
    expect(measuredHours(data, new Date('2026-12-01T00:00:00Z'), column, timeline).size).toBe(0);
  });
  it('fragt Messungen nur bei winterrelevanten Stunden im passenden Ortszeitfenster ab', () => {
    expect(needsMeasuredHours(data, now)).toBe(true);
    expect(needsMeasuredHours(data, new Date('2026-12-01T00:00:00Z'))).toBe(false);
    const dry = { ...data, hourly: { ...data.hourly, weathercode_mch: Array<number>(11).fill(3) } };
    expect(needsMeasuredHours(dry, now)).toBe(false);
  });
});