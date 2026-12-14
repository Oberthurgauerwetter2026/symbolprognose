import { describe, expect, it } from 'vitest';
import { airHours, thetaE, type AirLevel } from './atmosphere';
import { airProfile, bulkShear, dryAdiabat, heightAtPressure, helicity, liftParcel, mixedParcel, moistAdiabat, precipitableWater, pressureAtHeight, stormMotion, surfaceParcel, windVector } from './convection';

/** Column with a constant lapse rate (K/km) from 1000 hPa/100 m upwards. */
const column = (lapse: number, rh: number, wind: (z: number) => [number, number] = () => [0, 0]): AirLevel[] =>
  [1000, 950, 900, 850, 800, 700, 600, 500, 400, 300, 250, 200].map(p => {
    const z = 100 + 7400 * Math.log(1000 / p), [ws, wd] = wind(z);
    return { p, z, t: 22 - lapse * (z - 100) / 1000, rh, ws, wd };
  });

describe('Hebung eines Luftpakets', () => {
  it('trockenadiabatisch rund 9.8 K pro km, feuchtadiabatisch von 20 °C auf etwa −9 °C in 500 hPa', () => {
    expect(dryAdiabat(20, 1000, 900)).toBeCloseTo(293.15 * 0.9 ** (287.04 / 1005.7) - 273.15, 6);
    const t500 = moistAdiabat(20, 1000, 500);
    // Unabhängige Kontrolle: die äquivalentpotentielle Temperatur (Bolton) bleibt entlang der Feuchtadiabate erhalten.
    expect(thetaE(t500, 100, 500)!).toBeCloseTo(thetaE(20, 100, 1000)!, -1);
    expect(t500).toBeGreaterThan(-10); expect(t500).toBeLessThan(-7);
    expect(moistAdiabat(t500, 500, 1000)).toBeCloseTo(20, 0);
  });
  it('stabile Schichtung hat keine Gewitterenergie und keine freie Konvektion', () => {
    const profile = column(4, 40), parcel = liftParcel(profile, surfaceParcel(profile))!;
    expect(parcel.cape).toBe(0); expect(parcel.lfc).toBeNull(); expect(parcel.el).toBeNull(); expect(parcel.cin).toBeNull();
    expect(parcel.lifted!).toBeGreaterThan(0);
  });
  it('labile feuchte Schichtung hat Energie zwischen freier Konvektion und Gleichgewichtsniveau', () => {
    const profile = column(7.5, 75), parcel = liftParcel(profile, surfaceParcel(profile))!;
    expect(parcel.cape).toBeGreaterThan(300);
    expect(parcel.lcl).toBeLessThan(1000); expect(parcel.lfc!).toBeLessThanOrEqual(parcel.lcl); expect(parcel.el!).toBeLessThan(parcel.lfc!);
    expect(parcel.cin!).toBeLessThanOrEqual(0); expect(parcel.lifted!).toBeLessThan(0);
    const dry = column(7.5, 30);
    expect(liftParcel(dry, surfaceParcel(dry))!.cape).toBeLessThan(parcel.cape);
  });
  it('Mischungsschicht-Paket ist bei feuchter Bodenluft und trockener Luft darüber schwächer als das Bodenpaket', () => {
    const profile = column(7.5, 40); profile[0] = { ...profile[0]!, rh: 90 };
    expect(liftParcel(profile, mixedParcel(profile))!.cape).toBeLessThan(liftParcel(profile, surfaceParcel(profile))!.cape);
  });
  it('ohne vollständige Säule kein Ergebnis', () => {
    expect(liftParcel([], null)).toBeNull(); expect(liftParcel(column(6, 50).slice(0, 2), surfaceParcel(column(6, 50)))).toBeNull();
  });
});

describe('Wasserdampf und Wind', () => {
  it('feuchtere Säule enthält mehr ausfällbares Wasser, in plausibler Grössenordnung', () => {
    const moist = precipitableWater(column(6.5, 80))!, dry = precipitableWater(column(6.5, 30))!;
    expect(moist).toBeGreaterThan(20); expect(moist).toBeLessThan(45); expect(dry).toBeCloseTo(moist * 30 / 80, 0);
    expect(precipitableWater([])).toBeNull();
  });
  it('Windrichtung ist die Herkunft: Westwind weht nach Osten', () => {
    expect(windVector(36, 270).u).toBeCloseTo(10); expect(windVector(36, 270).v).toBeCloseTo(0);
    expect(windVector(36, 0).v).toBeCloseTo(-10);
  });
  it('Scherung ist der Windunterschied über die Schichtdicke', () => {
    const profile = column(6.5, 50, z => [(z - 100) / 6000 * 72, 270]);
    expect(bulkShear(profile, 6000)!).toBeCloseTo(20, 1); expect(bulkShear(profile, 1000)!).toBeCloseTo(20 / 6, 1);
    expect(bulkShear(profile, 30000)).toBeNull();
    expect(bulkShear(column(6.5, 50).map(l => ({ ...l, ws: null })), 1000)).toBeNull();
  });
  it('rechtsdrehender Wind ergibt positive, linksdrehender negative Helizität; gleichförmiger Wind keine', () => {
    const veering = column(6.5, 50, z => [40, 180 + Math.min(90, (z - 100) / 3000 * 90)]);
    const backing = column(6.5, 50, z => [40, 180 - Math.min(90, (z - 100) / 3000 * 90)]);
    expect(helicity(veering, 3000)!).toBeGreaterThan(50); expect(helicity(backing, 3000, stormMotion(veering))!).toBeLessThan(0);
    expect(helicity(column(6.5, 50, () => [40, 220]), 3000)).toBeCloseTo(0, 6);
  });
});

describe('Modellsäule', () => {
  const hourly = (extra: Record<string, (number | null)[]>) => {
    const h: Record<string, (number | null)[]> = { time: [3600], surface_pressure: [966], temperature_2m: [5], dew_point_2m: [3], wind_speed_10m: [10], wind_direction_10m: [240], cape: [12] };
    [[1000, 150, 7], [950, 570, 4], [900, 1000, 1], [850, 1460, -2], [500, 5500, -25]].forEach(([p, z, t]) => { h[`temperature_${p}hPa`] = [t!]; h[`relative_humidity_${p}hPa`] = [70]; h[`geopotential_height_${p}hPa`] = [z!]; h[`wind_speed_${p}hPa`] = [30]; h[`wind_direction_${p}hPa`] = [250]; });
    return { ...h, ...extra };
  };
  it('beginnt am Modellboden, lässt Flächen unter dem Boden weg und behält 500 hPa', () => {
    const hour = airHours(hourly({}), 435)[0]!, profile = airProfile(hour);
    expect(hour.levels.map(l => l.p)).toEqual([950, 900, 850, 500]);
    expect(profile[0]).toMatchObject({ p: 966, z: 435, t: 5, ws: 10, wd: 240 }); expect(profile.map(l => l.p)).toEqual([966, 950, 900, 850, 500]);
    expect(hour.surface!.cape).toBe(12); expect(hour.surface!.cin).toBeNull();
  });
  it('ohne Bodenwerte bleibt nur die Säule der Druckflächen, nichts wird ergänzt', () => {
    const hour = airHours(hourly({ temperature_2m: [null] }), 435)[0]!;
    expect(hour.surface).toBeUndefined(); expect(airProfile(hour)).toBe(hour.levels);
  });
});

describe('Höhe und Druck in der Säule', () => {
  it('Druck einer Höhe ist die Umkehrung der Höhe eines Drucks; ausserhalb der Säule gibt es keinen Wert', () => {
    const profile = column(6.5, 50);
    for (const z of [1000, 3000, 5500, 9000]) expect(heightAtPressure(profile, pressureAtHeight(profile, z)!)!).toBeCloseTo(z, 6);
    expect(pressureAtHeight(profile, profile[3]!.z)).toBeCloseTo(850, 6);
    expect(pressureAtHeight(profile, 50)).toBeNull();
    expect(pressureAtHeight(profile, 20000)).toBeNull();
  });
});
