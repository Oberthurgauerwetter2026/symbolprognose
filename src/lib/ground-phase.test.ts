import { describe, expect, it } from 'vitest';
import type { LayerStation } from './dry-layer';
import { frostHours, groundPhase, parseSoil } from './ground-phase';

const now = Date.parse('2026-11-29T18:05:00Z');
const amriswil = { lat: 47.547, lon: 9.3, now, model: null, soil: null };
const station = (over: Partial<LayerStation>): LayerStation => ({ id: 'own', lat: 47.5531, lon: 9.3204, altitude: 437, humidity: 93, rain: 0, t: now - 5 * 60_000, temperature: 0, frostHours: null, ...over });
const hoernli = (temperature: number) => station({ id: 'HOE', lat: 47.3708, lon: 8.9417, altitude: 1134, temperature });
const guettingen = { lat: 47.6019, lon: 9.2789 };

describe('Niederschlagsart am Boden aus der Temperatursäule', () => {
  it('unterscheidet Schnee, Schneeregen und Regen nach der Bodentemperatur bei kalter Säule', () => {
    expect(groundPhase({ ...amriswil, phase: 'snow', stations: [station({ temperature: 0.8 }), hoernli(-3)] })).toEqual({ phase: 'snow', ice: false });
    expect(groundPhase({ ...amriswil, phase: 'snow', stations: [station({ temperature: 1.8 }), hoernli(-3)] })).toEqual({ phase: 'sleet', ice: false });
    expect(groundPhase({ ...amriswil, phase: 'snow', stations: [station({ temperature: 4 }), hoernli(-3)] })).toEqual({ phase: 'rain', ice: false });
  });
  it('meldet bei +4 °C auf 1500 m und Frost am Boden Regen statt Schnee, gefrierend nur nach mindestens 3 Froststunden', () => {
    const warm = [{ altitude: 1500, humidity: 90, temperature: 4 }];
    expect(groundPhase({ ...amriswil, phase: 'snow', model: warm, stations: [station({ temperature: -0.5, frostHours: 5 })] })).toEqual({ phase: 'freezing-rain', ice: false });
    expect(groundPhase({ ...amriswil, phase: 'snow', model: warm, stations: [station({ temperature: -0.5, frostHours: 1 })] })).toEqual({ phase: 'rain', ice: true });
    expect(groundPhase({ ...amriswil, phase: 'snow', model: warm, stations: [station({ temperature: -0.5 })] })).toEqual({ phase: 'rain', ice: true });
    expect(groundPhase({ ...amriswil, phase: 'snow', model: warm, stations: [station({ temperature: 1.5, frostHours: 0 })] })).toEqual({ phase: 'rain', ice: false });
  });
  it('lässt die 5-cm-Bodenmessung die Frost-Vorgeschichte bestätigen oder dämpfen', () => {
    const base = { ...amriswil, phase: 'snow' as const, stations: [station({ temperature: -0.5, frostHours: 5 }), hoernli(3.5)] };
    expect(groundPhase({ ...base, soil: { ...guettingen, value: 4.9, t: now - 10 * 60_000 } })).toEqual({ phase: 'rain', ice: true });
    expect(groundPhase({ ...base, stations: [station({ temperature: -0.5, frostHours: 1 }), hoernli(3.5)], soil: { ...guettingen, value: -0.2, t: now - 10 * 60_000 } })).toEqual({ phase: 'freezing-rain', ice: false });
    expect(groundPhase({ ...base, soil: { ...guettingen, value: 4.9, t: now - 3 * 3_600_000 } })).toEqual({ phase: 'freezing-rain', ice: false });
  });
  it('schliesst Schnee bei einer angewärmten Schicht aus und zieht die Messung dem Modell vor', () => {
    expect(groundPhase({ ...amriswil, phase: 'snow', stations: [station({ temperature: 0.5 }), hoernli(2)] })).toEqual({ phase: 'sleet', ice: false });
    expect(groundPhase({ ...amriswil, phase: 'snow', stations: [station({ temperature: 0.5 }), hoernli(-2)], model: [{ altitude: 1200, humidity: 90, temperature: 5 }] })).toEqual({ phase: 'snow', ice: false });
  });
  it('behält Radar-Glatteis ohne Vorgeschichte, nimmt es bei Plusgraden am Boden zurück', () => {
    expect(groundPhase({ ...amriswil, phase: 'freezing-rain', stations: [station({ temperature: -1 })] })).toEqual({ phase: 'freezing-rain', ice: false });
    expect(groundPhase({ ...amriswil, phase: 'freezing-rain', stations: [station({ temperature: 2 })] })).toEqual({ phase: 'rain', ice: false });
  });
  it('ändert nichts ohne frische Bodenstation in der Nähe und macht Radar-Regen ohne Höhenangabe nicht zu Schnee', () => {
    expect(groundPhase({ ...amriswil, phase: 'snow', stations: [hoernli(4)] })).toEqual({ phase: 'snow', ice: false });
    expect(groundPhase({ ...amriswil, phase: 'snow', stations: [station({ temperature: 5, t: now - 50 * 60_000 })] })).toEqual({ phase: 'snow', ice: false });
    expect(groundPhase({ ...amriswil, phase: 'rain', stations: [station({ temperature: 0.5 })] })).toEqual({ phase: 'rain', ice: false });
    expect(groundPhase({ ...amriswil, phase: 'snow', stations: [station({ temperature: 3 })] })).toEqual({ phase: 'rain', ice: false });
  });
  it('zählt zusammenhängende Froststunden und liest die Bodentemperatur', () => {
    const hour = Date.parse('2026-11-29T18:00:00Z'), h = 3_600_000;
    expect(frostHours([{ t: hour, max: -0.1 }, { t: hour - h, max: -0.2 }, { t: hour - 2 * h, max: -0.4 }, { t: hour - 3 * h, max: 0.6 }], now)).toBe(2.1);
    expect(frostHours([{ t: hour, max: 0.3 }, { t: hour - h, max: -2 }], now)).toBe(0);
    expect(frostHours([{ t: hour - 5 * h, max: -2 }], now)).toBeNull();
    expect(parseSoil('station_abbr;reference_timestamp;tre200s0;tso005s0\nGUT;29.11.2026 18:00;0.6;4.9\nGUT;29.11.2026 18:10;0.6;\n', guettingen)).toEqual({ ...guettingen, value: 4.9, t: hour });
    expect(parseSoil('a;b\n1;2', guettingen)).toBeNull();
  });
});
