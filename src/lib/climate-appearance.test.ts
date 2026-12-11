import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { climateReport } from './climate-monitor';
import { climateAssessment } from './climate-appearance';

const report = () => ({ ...climateReport([], 2026, '2026-01-31', null), expectedDays: 31, tempDays: 31, rainDays: 31, complete: true, meanTemp: { value: 11, norm: 10 }, rainSum: { value: 120, norm: 100 } });
describe('Klima-Einordnung', () => {
  it('ordnet Wärme und Kälte nach den bestehenden Grenzen ein', () => {
    for (const [value, tone] of [[11.5, 'warm'], [10.5, 'warm'], [10.49, 'neutral'], [9.5, 'cold'], [8.5, 'cold']] as const) {
      assert.equal(climateAssessment({ ...report(), meanTemp: { value, norm: 10 } }).temperature.tone, tone);
    }
    assert.equal(climateAssessment(report()).temperature.label, 'Zu warm');
  });
  it('ordnet nass und trocken ab 15 Prozent Abweichung ein', () => {
    for (const [value, tone] of [[115, 'wet'], [114, 'neutral'], [85, 'dry'], [86, 'neutral']] as const) {
      assert.equal(climateAssessment({ ...report(), rainSum: { value, norm: 100 } }).rain.tone, tone);
    }
  });
  it('lässt unzureichende oder fehlende Messungen und Bezugswerte ohne Einordnung', () => {
    assert.equal(climateAssessment({ ...report(), complete: false }).temperature.label, 'Ohne Einordnung');
    assert.equal(climateAssessment({ ...report(), tempDays: 29 }).temperature.tone, 'neutral');
    assert.equal(climateAssessment({ ...report(), rainDays: 29 }).rain.label, 'Ohne Einordnung');
    assert.equal(climateAssessment({ ...report(), expectedDays: 365 }).rain.tone, 'neutral');
    assert.equal(climateAssessment({ ...report(), meanTemp: null }).temperature.label, 'Ohne Einordnung');
    assert.equal(climateAssessment({ ...report(), rainSum: { value: 0, norm: 0 } }).rain.label, 'Ohne Einordnung');
  });
});