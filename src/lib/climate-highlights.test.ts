import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { climateHighlights, climateReport, countDeviation, countScale, type ClimateMonth, type ClimateReport, type ClimateValue } from './climate-monitor';

const v = (value: number, norm: number | null): ClimateValue => ({ value, norm });
// Werte aus der Vorlage des Nutzers: Sommertage 97 (Ø 46), Hitzetage 54 (Ø 9), sehr heisse Tage 11 (Ø 0), Tropennächte 5 (Ø 0), Frosttage 69 (Ø 66), Eistage 9 (Ø 16).
const summer = v(97, 46), hot = v(54, 9), veryHot = v(11, 0), tropical = v(5, 0), frost = v(69, 66), ice = v(9, 16);
const month = (m: number, p: Partial<ClimateMonth>): ClimateMonth => ({ month: m, days: 30, tempDays: 30, rainDays: 30, through: null, tavg: null, tavgNorm: null, rain: null, rainNorm: null, summer: 0, hot: 0, frost: 0, ice: 0, ...p });
const report = (p: Partial<ClimateReport>): ClimateReport => {
  const base = climateReport([], 2025, '2026-06-01', null), none = v(0, 0);
  return { ...base, tempDays: 365, rainDays: 365, complete: true, counts: { ...base.counts, summer: none, hot: none, veryHot: none, tropical: none, frost: none, ice: none, rainDay: none }, ...p };
};

describe('Klimamonitor Kenntage-Balken', () => {
  it('teilt allen Balken einer Gruppe dieselbe Skala zu', () => {
    const max = countScale([summer, hot, veryHot, tropical, frost, ice]);
    assert.ok(max > 97 && max < 110);
    // 5 Tropennächte sind rund ein Zwanzigstel von 97 Sommertagen, nicht fast gleich lang.
    assert.ok(Math.abs((tropical.value / max) / (summer.value / max) - 5 / 97) < 1e-12);
    assert.ok(tropical.value / max < 0.06);
    // Ein hoher Schnitt bestimmt die Skala mit, damit der weisse Strich nie ausserhalb liegt.
    assert.ok(countScale([v(3, 120)]) > 120);
    assert.ok(countScale([v(0, null)]) >= 1);
  });
  it('nennt die Abweichung in ganzen Tagen', () => {
    assert.deepEqual([summer, hot, veryHot, tropical, frost, ice].map(countDeviation), [51, 45, 11, 5, 3, -7]);
    assert.equal(countDeviation(v(46, 45.6)), 0);
    assert.equal(countDeviation(v(12, null)), null);
  });
});

describe('Klimamonitor Highlights', () => {
  it('findet die auffälligsten Kenntage und lässt Übliches weg', () => {
    const base = report({});
    const h = climateHighlights({ ...base, counts: { ...base.counts, summer, hot, veryHot, tropical, frost, ice } });
    const keys = h.map(x => x.kind === 'count' ? x.key : x.kind);
    assert.equal(h.length, 4);
    assert.ok(keys.includes('hot') && keys.includes('summer') && keys.includes('veryHot') && keys.includes('tropical'));
    assert.ok(!keys.includes('frost'));
    assert.deepEqual(h.find(x => x.kind === 'count' && x.key === 'hot'), { kind: 'count', key: 'hot', value: 54, norm: 9, diff: 45, score: 45 / 4 });
    for (let i = 1; i < h.length; i++) assert.ok((h[i - 1]?.score ?? 0) >= (h[i]?.score ?? 0));
  });
  it('nennt den Monat mit der grössten Temperaturabweichung und den nassesten oder trockensten Monat', () => {
    const h = climateHighlights(report({ months: [
      month(0, { tavg: 1, tavgNorm: 0.5, rain: 60, rainNorm: 62 }), month(5, { tavg: 21.4, tavgNorm: 18.2, rain: 148, rainNorm: 70 }), month(3, { tavg: 7, tavgNorm: 9.5, rain: 16, rainNorm: 70 }),
    ] }));
    assert.deepEqual(h.map(x => [x.kind, 'month' in x ? x.month : null]).sort(), [['monthRain', 3], ['monthRain', 5], ['monthTemp', 3], ['monthTemp', 5]]);
    const june = h.find(x => x.kind === 'monthTemp' && x.month === 5);
    assert.ok(june && june.kind === 'monthTemp' && Math.abs(june.diff - 3.2) < 1e-9);
  });
  it('bleibt bei einem unauffälligen Jahr, zu wenigen Messtagen oder fehlendem Bezug leer', () => {
    assert.deepEqual(climateHighlights(report({ months: [month(0, { tavg: 1, tavgNorm: 0.2, rain: 60, rainNorm: 62 })] })), []);
    const base = report({});
    assert.deepEqual(climateHighlights({ ...base, tempDays: 12, counts: { ...base.counts, hot } }), []);
    assert.deepEqual(climateHighlights({ ...base, counts: { ...base.counts, hot: v(54, null) } }), []);
    // Ein Monat mit wenigen Messtagen oder winzigem Bezug ist kein Ausreisser.
    assert.deepEqual(climateHighlights(report({ months: [month(6, { days: 6, tavg: 25, tavgNorm: 19, rain: 30, rainNorm: 8 })] })), []);
  });
});
