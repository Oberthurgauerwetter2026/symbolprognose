import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { median, regionBalance, stationBalance, type StationBalance } from './climate-region';
import { climateReport } from './climate-monitor';
import { rateRain, rateTemperature } from './climate-appearance';

const st = (tempDev: number | null, rainRatio: number | null): StationBalance => ({ id: 'x', name: 'X', lat: 47.5, lon: 9.3, meanTemp: 10, tempDev, rainSum: 900, rainRatio, temperature: rateTemperature(tempDev), rain: rateRain(rainRatio) });
describe('Klimamonitor Region', () => {
  it('nimmt die mittlere Station, damit ein Ausreisser die Region nicht verschiebt', () => {
    assert.equal(median([0.2, 0.3, 4]), 0.3);
    assert.equal(median([1, 2, 3, 4]), 2.5);
    const r = regionBalance([st(0.2, 1), st(0.3, 1.2), st(4, 1.3)]);
    assert.equal(r.tempDev, 0.3);
    assert.equal(r.temperature.tone, 'neutral');
    assert.equal(r.rain.tone, 'wet');
  });
  it('ordnet die Region erst ab drei bewertbaren Stationen ein', () => {
    const r = regionBalance([st(2, 1.3), st(2, null), st(null, null)]);
    assert.equal(r.tempDev, null);
    assert.equal(r.temperature.label, 'Ohne Einordnung');
    assert.equal(r.tempStations, 2);
    assert.equal(r.rainStations, 1);
    assert.equal(regionBalance([st(2, 0.8), st(2, 0.8), st(1, 0.7)]).temperature.label, 'Deutlich zu warm');
    assert.equal(regionBalance([st(2, 0.8), st(2, 0.8), st(1, 0.7)]).rain.label, 'Zu trocken');
  });
  it('lässt unvollständige Stationen ohne Abweichung', () => {
    const report = { ...climateReport([], 2026, '2026-01-31', null), expectedDays: 31, tempDays: 31, rainDays: 10, complete: true, meanTemp: { value: 11, norm: 10 }, rainSum: { value: 120, norm: 100 } };
    const s = stationBalance({ id: 'a', name: 'A', lat: 47.5, lon: 9.3 }, report);
    assert.equal(s.tempDev, 1);
    assert.equal(s.rainRatio, null);
    assert.equal(stationBalance({ id: 'a', name: 'A', lat: 47.5, lon: 9.3 }, { ...report, complete: false }).tempDev, null);
  });
});
