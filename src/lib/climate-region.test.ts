import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { median, monthExpectedDays, regionBalance, regionMonthSummary, regionSummary, stationBalance, stationMonthBalance, type StationBalance } from './climate-region';
import { fitLabels } from './climate-labels';
import { climateReport } from './climate-monitor';
import { rateRain, rateTemperature } from './climate-appearance';

const st = (tempDev: number | null, rainRatio: number | null): StationBalance => ({ id: 'x', name: 'X', lat: 47.5, lon: 9.3, meanTemp: 10, tempNorm: 9, tempDev, rainSum: 900, rainNorm: 900, rainRatio, temperature: rateTemperature(tempDev), rain: rateRain(rainRatio) });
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
  it('fasst das Wetterjahr der Region in einem Satz zusammen', () => {
    const region = regionBalance([st(1.8, 1.12), st(1.8, 1.12), st(1.8, 1.12)]);
    assert.equal(regionSummary(region, 2025, false), 'Das Jahr 2025 war im Oberthurgau deutlich wärmer als im langjährigen Schnitt (+1,8 °C) und beim Niederschlag im üblichen Bereich (112 % der üblichen Menge).');
    const cold = regionBalance([st(-0.6, 0.8), st(-0.6, 0.8), st(-0.6, 0.8)]);
    assert.equal(regionSummary(cold, 2026, true), 'Das Jahr 2026 ist im Oberthurgau bisher kälter als im langjährigen Schnitt (−0,6 °C) und trockener als üblich (80 % der üblichen Menge).');
  });
  it('schreibt ohne bewertbare Region keinen Satz und nennt nur vorhandene Grössen', () => {
    assert.equal(regionSummary(regionBalance([st(2, 1.3), st(2, null)]), 2014, false), null);
    assert.equal(regionSummary(regionBalance([st(0.1, null), st(0.1, null), st(0.1, null)]), 2014, false), 'Das Jahr 2014 war im Oberthurgau etwa so warm wie im langjährigen Schnitt (+0,1 °C).');
  });
  it('bilanziert einen vollständigen Monat mit Ist und Soll und sperrt unvollständige Monate', () => {
    const rows = Array.from({ length: 31 }, (_, i) => ({ day: `2026-01-${String(i + 1).padStart(2, '0')}`, tavg: 12, tmin: 10, tmax: 14, rain: 3, gust: null, tminAt: null, tmaxAt: null, gustAt: null }));
    const reference = { station: 'Test', source: 'Test', from: 1991, to: 2020, days: { tavg: Array(365).fill(10), rain: Array(365).fill(2), summer: Array(365).fill(0), hot: Array(365).fill(0), veryHot: Array(365).fill(0), tropical: Array(365).fill(0), frost: Array(365).fill(0), ice: Array(365).fill(0), rainDay: Array(365).fill(0.5) } };
    const report = climateReport(rows, 2026, '2026-02-15', reference);
    const full = stationMonthBalance({ id: 'a', name: 'A', lat: 47.5, lon: 9.3 }, report, 0, '2026-02-15');
    assert.equal(full.tempDev, 2);
    assert.equal(full.meanTemp, 12);
    assert.equal(full.tempNorm, 10);
    assert.equal(full.rainRatio, 1.5);
    assert.equal(full.rainSum, 93);
    const incomplete = stationMonthBalance({ id: 'a', name: 'A', lat: 47.5, lon: 9.3 }, climateReport(rows.slice(2), 2026, '2026-02-15', reference), 0, '2026-02-15');
    assert.equal(incomplete.tempDev, null);
    assert.equal(incomplete.rainRatio, null);
    assert.equal(stationMonthBalance({ id: 'a', name: 'A', lat: 47.5, lon: 9.3 }, report, 1, '2026-02-15').tempDev, null);
  });
  it('erwartet volle, laufende und zukünftige Monate korrekt', () => {
    assert.equal(monthExpectedDays(2024, 1, '2024-03-01'), 29);
    assert.equal(monthExpectedDays(2026, 1, '2026-02-15'), 15);
    assert.equal(monthExpectedDays(2026, 2, '2026-02-15'), 0);
  });
  it('fasst auch einen einzelnen Regionsmonat in einem Satz zusammen', () => {
    const region = regionBalance([st(-1.8, 0.72), st(-1.8, 0.72), st(-1.8, 0.72)]);
    assert.equal(regionMonthSummary(region, 2026, 10), 'Der November 2026 war im Oberthurgau deutlich kälter als im langjährigen Schnitt (−1,8 °C) und trockener als üblich (72 % der üblichen Menge).');
    assert.equal(region.meanTemp, 10);
    assert.equal(region.tempNorm, 9);
  });
  it('setzt Ortsnamen nur, wo sie keine Beschriftung überdecken und im Rahmen bleiben', () => {
    const bounds = { x: 0, y: 0, w: 100, h: 100 }, taken = [{ x: 10, y: 10, w: 20, h: 10 }];
    const kept = fitLabels([
      { item: 'überdeckt Station', box: { x: 25, y: 15, w: 20, h: 8 } },
      { item: 'frei', box: { x: 50, y: 50, w: 20, h: 8 } },
      { item: 'überdeckt frei', box: { x: 60, y: 52, w: 20, h: 8 } },
      { item: 'ausserhalb', box: { x: 90, y: 80, w: 20, h: 8 } },
    ], taken, bounds);
    assert.deepEqual(kept, ['frei']);
  });
});
