import { describe, expect, it } from 'vitest';
import { MCH_CODE_COUNT, mchIconKind, mchIsWet, mchMeaning, mchText } from './mch-codes';

describe('Offizielle MeteoSchweiz-Symbolnummern', () => {
  it('kennt jede Nummer 1–42 und spiegelt die Nacht', () => {
    for (let code = 1; code <= MCH_CODE_COUNT; code++) expect(mchMeaning(code)).toEqual(mchMeaning(code + 100));
    expect(mchMeaning(43)).toBeNull();
    expect(mchMeaning(null)).toBeNull();
  });
  it('deutet Schauer 6–11 nach Art: Regen, Schneeregen, Schnee', () => {
    expect([6, 7, 8, 9, 10, 11].map(c => mchMeaning(c)?.precip)).toEqual(['rain', 'sleet', 'snow', 'rain', 'sleet', 'snow']);
    expect([6, 7, 8].every(c => mchMeaning(c)?.sun)).toBe(true);
    expect([9, 10, 11].some(c => mchMeaning(c)?.sun)).toBe(false);
  });
  it('deutet 14–22 als schwachen, zeitweisen und anhaltenden Regen, Schneeregen, Schnee', () => {
    expect([14, 15, 16, 17, 18, 19, 20, 21, 22].map(c => mchMeaning(c)?.precip)).toEqual(['rain', 'sleet', 'snow', 'rain', 'sleet', 'snow', 'rain', 'sleet', 'snow']);
    expect([14, 15, 16].every(c => mchMeaning(c)?.light)).toBe(true);
    expect([14, 17, 20, 16, 19, 22].map(c => mchMeaning(c)?.wmo)).toEqual([61, 63, 65, 71, 73, 75]);
  });
  it('führt nur 12, 13, 23–25 und 36–42 als gewitterhaft', () => {
    const thunder = Array.from({ length: MCH_CODE_COUNT }, (_, i) => i + 1).filter(c => mchMeaning(c)?.thunder);
    expect(thunder).toEqual([12, 13, 23, 24, 25, 36, 37, 38, 39, 40, 41, 42]);
    expect(thunder.every(c => mchMeaning(c)?.wmo === 95)).toBe(true);
  });
  it('hält trockene Nummern trocken', () => {
    expect([1, 2, 3, 4, 5, 26, 27, 28, 35].some(c => mchIsWet(c))).toBe(false);
    expect([6, 122, 23, 42].every(c => mchIsWet(c))).toBe(true);
  });
  it('wählt das Symbol nach Nummer, Tageszeit und Bodentemperatur', () => {
    expect(mchIconKind(6, true)).toBe('sun-shower');
    expect(mchIconKind(106, false)).toBe('rain');
    expect(mchIconKind(14, true)).toBe('drizzle');
    expect(mchIconKind(20, true)).toBe('rain');
    expect(mchIconKind(15, true, 1)).toBe('sleet');
    expect(mchIconKind(15, true, 4)).toBe('drizzle');
    expect(mchIconKind(22, true, 2.5)).toBe('snow');
    expect(mchIconKind(22, true, 3.5)).toBe('rain');
    expect(mchIconKind(8, true, 2.5)).toBe('sun-shower');
    expect(mchIconKind(13, true)).toBe('sun-thunder');
    expect(mchIconKind(24, true)).toBe('thunder');
    expect(mchIconKind(37, true, 0)).toBe('sun-snow-thunder');
    expect(mchIconKind(42, false, 0)).toBe('snow-thunder');
    expect(mchIconKind(42, true, 6)).toBe('thunder');
    expect([mchIconKind(27, true), mchIconKind(28, true), mchIconKind(35, true)]).toEqual(['stratus', 'fog', 'cloudy']);
  });
  it('nennt den offiziellen Text', () => {
    expect(mchText(17)).toBe('stark bewölkt, zeitweise Regen');
    expect(mchText(101)).toBe('klar');
    expect(mchText(120)).toBe('stark bewölkt, anhaltender Regen');
  });
});
