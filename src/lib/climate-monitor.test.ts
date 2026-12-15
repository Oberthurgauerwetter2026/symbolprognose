import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { climateReport, climateSummary, normIndex, stationNorm, type ClimateDay, type ClimateNorm, type NormKey } from './climate-monitor';

const day = (d: string, p: Partial<ClimateDay> = {}): ClimateDay => ({ day: d, tavg: null, tmin: null, tmax: null, rain: null, gust: null, tminAt: null, tmaxAt: null, gustAt: null, ...p });
const flat = (v: number) => Array.from({ length: 365 }, () => v);
const norm = (p: Partial<Record<NormKey, number>> = {}): ClimateNorm => ({ station: 'Güttingen', source: 'Test', from: 1991, to: 2020,
  days: { tavg: flat(p.tavg ?? 10), rain: flat(p.rain ?? 2), summer: flat(p.summer ?? 0.1), hot: flat(0), veryHot: flat(0), tropical: flat(0), frost: flat(p.frost ?? 0.2), ice: flat(0), rainDay: flat(p.rainDay ?? 0.5) } });

describe('Klimamonitor', () => {
  it('zählt Kenntage nach den Schwellen der MeteoSchweiz', () => {
    const r = climateReport([
      day('2024-07-01', { tmax: 24.9, tmin: 19.9 }), day('2024-07-02', { tmax: 25, tmin: 20 }), day('2024-07-03', { tmax: 30, tmin: 15 }), day('2024-07-04', { tmax: 35, tmin: 21 }),
      day('2024-01-01', { tmax: 0, tmin: -0.1 }), day('2024-01-02', { tmax: -0.1, tmin: -5 }), day('2024-01-03', { tmax: 3, tmin: 0 }),
    ], 2024, '2025-06-01', null);
    const c = r.counts;
    assert.deepEqual([c.summer.value, c.hot.value, c.veryHot.value, c.tropical.value, c.frost.value, c.ice.value], [3, 2, 1, 2, 2, 1]);
    assert.equal(c.summer.norm, null);
  });
  it('zählt fehlende Werte nie als null und nie als Trockentag', () => {
    const r = climateReport([day('2024-03-01', { rain: 0 }), day('2024-03-02'), day('2024-03-03', { rain: 0.9 }), day('2024-03-04', { rain: 1 })], 2024, '2025-01-01', null);
    assert.equal(r.counts.dryDay.value, 2);
    assert.equal(r.counts.rainDay.value, 1);
    assert.equal(r.rainDays, 3);
    assert.equal(r.tempDays, 0);
    assert.equal(r.meanTemp, null);
  });
  it('unterbricht die Trockenperiode bei Regen ab 1 mm, bei einer Lücke und bei fehlendem Wert', () => {
    const rows = ['01', '02', '03'].map(d => day(`2024-05-${d}`, { rain: 0 })).concat(day('2024-05-04', { rain: 1.2 }), ['05', '06', '07', '08'].map(d => day(`2024-05-${d}`, { rain: 0.4 })), day('2024-05-09'), day('2024-05-10', { rain: 0 }), day('2024-05-12', { rain: 0 }));
    assert.deepEqual(climateReport(rows, 2024, '2025-01-01', null).drySpell, { days: 4, from: '2024-05-05', to: '2024-05-08' });
  });
  it('vergleicht nur Tage, an denen die Station selbst einen Wert hat', () => {
    const r = climateReport([day('2024-02-01', { tavg: 12, tmax: 14, tmin: 9, rain: 5 }), day('2024-02-02', { tavg: 10, tmax: 12, tmin: 8 }), day('2024-02-29', { tavg: 8, tmax: 9, tmin: 7, rain: 1 })], 2024, '2025-01-01', norm());
    assert.equal(r.meanTemp?.value, 10);
    assert.equal(r.meanTemp?.norm, 10);
    assert.equal(r.rainSum?.value, 6);
    assert.equal(r.rainSum?.norm, 2);
    assert.equal(r.counts.summer.norm, 0.2);
    assert.equal(normIndex('2024-02-29'), null);
    assert.equal(normIndex('2024-12-31'), 364);
  });
  it('kennzeichnet das laufende Jahr und erwartet nur den Zeitraum bis zum letzten abgeschlossenen Tag', () => {
    const rows = Array.from({ length: 31 }, (_, i) => day(`2026-01-${String(i + 1).padStart(2, '0')}`, { tavg: 1, tmax: 3, tmin: -1, rain: 0 }));
    const r = climateReport([...rows, day('2026-02-05', { tavg: 30, tmax: 40, tmin: 20 })], 2026, '2026-01-31', norm());
    assert.equal(r.running, true);
    assert.equal(r.expectedDays, 31);
    assert.equal(r.tempDays, 31);
    assert.equal(r.complete, true);
    assert.equal(r.through, '2026-01-31');
    assert.equal(climateReport(rows.slice(0, 20), 2026, '2026-01-31', norm()).complete, false);
    assert.equal(climateReport(rows, 2025, '2026-01-31', norm()).running, false);
  });
  it('nennt Extreme mit Datum und bildet Monatswerte', () => {
    const r = climateReport([
      day('2024-06-10', { tavg: 20, tmax: 28, tmin: 12, rain: 12.5, gust: 61, tmaxAt: '2024-06-10T13:10:00Z' }),
      day('2024-06-11', { tavg: 22, tmax: 27, tmin: 14, rain: 0, gust: 80 }), day('2024-12-01', { tavg: -3, tmax: -1, tmin: -6, rain: 2 }),
    ], 2024, '2025-01-01', norm());
    assert.deepEqual(r.extremes.tmax, { value: 28, at: '2024-06-10T13:10:00Z' });
    assert.deepEqual(r.extremes.warmest, { value: 22, at: '2024-06-11' });
    assert.deepEqual(r.extremes.coldest, { value: -3, at: '2024-12-01' });
    assert.deepEqual(r.extremes.wettest, { value: 12.5, at: '2024-06-10' });
    assert.deepEqual([r.counts.gust60.value, r.counts.gust75.value, r.counts.gust60.norm], [2, 1, null]);
    assert.deepEqual(r.months.map(m => [m.month, m.tavg, m.rain, m.summer, m.ice]), [[5, 21, 12.5, 2, 0], [11, -3, 2, 0, 1]]);
    assert.deepEqual(r.cumulative.map(p => p.rain), [12.5, 12.5, 14.5]);
  });
  it('fasst nur vollständige Zeiträume mit Bezugswerten in einem Satz zusammen', () => {
    const rows = Array.from({ length: 31 }, (_, i) => day(`2026-01-${String(i + 1).padStart(2, '0')}`, { tavg: 12, tmax: 14, tmin: 9, rain: 0 }));
    assert.equal(climateSummary(climateReport(rows, 2026, '2026-01-31', norm())), 'Das bisherige Jahr war deutlich überdurchschnittlich warm, mit wenigen Frosttagen. Es fiel weniger Niederschlag als üblich.');
    assert.equal(climateSummary(climateReport(rows, 2026, '2026-01-31', null)), null);
    assert.equal(climateSummary(climateReport(rows.slice(0, 10), 2026, '2026-01-31', norm())), null);
  });

  describe('standortbezogene Temperaturnorm', () => {
    const months = [1, 2, 5, 9, 14, 17, 19, 18.5, 14, 10, 5, 2];
    const ramp = (): ClimateNorm => ({ ...norm(), days: { ...norm().days, tavg: Array.from({ length: 365 }, (_, i) => i / 10) } });
    const full = (year: number, tavg: number) => Array.from({ length: 365 }, (_, i) => { const d = new Date(Date.UTC(year, 0, 1 + i)).toISOString().slice(0, 10); return day(d, { tavg, tmax: tavg + 3, tmin: tavg - 3 }); });

    it('rechnet Abweichung als Messung minus Monatsnorm des Standorts', () => {
      const r = climateReport(full(2023, 12), 2023, '2024-06-01', stationNorm(ramp(), { months, year: 9.7 }));
      months.forEach((m, i) => assert.ok(Math.abs((r.months[i]?.tavgNorm ?? NaN) - m) < 1e-9));
      assert.ok(Math.abs((r.months[6]?.tavg ?? NaN) - (r.months[6]?.tavgNorm ?? NaN) - (12 - 19)) < 1e-9);
    });
    it('nimmt für ein lückenloses ganzes Jahr die offizielle Jahresnorm', () => {
      assert.equal(climateReport(full(2023, 12), 2023, '2024-06-01', stationNorm(ramp(), { months, year: 9.7 })).meanTemp?.norm, 9.7);
    });
    it('vergleicht Teilmonate und lückenhafte Jahre nur über die gemessenen Tage', () => {
      const n = stationNorm(ramp(), { months, year: 9.7 });
      const r = climateReport(full(2023, 12).slice(0, 10), 2023, '2023-01-10', n);
      assert.ok(Math.abs((r.meanTemp?.norm ?? NaN) - (1 - 1.5 + 0.45)) < 1e-9);
      const gap = climateReport(full(2023, 12).slice(1), 2023, '2024-06-01', n);
      assert.notEqual(gap.meanTemp?.norm, 9.7);
    });
    it('erfindet ohne Stationsnorm keinen Ersatzwert', () => {
      for (const t of [null, { months: months.slice(1), year: 9.7 }, { months, year: NaN }]) {
        const r = climateReport(full(2023, 12).map(d => ({ ...d, rain: 1 })), 2023, '2024-06-01', stationNorm(ramp(), t));
        assert.equal(r.meanTemp?.norm, null);
        assert.equal(r.months[0]?.tavgNorm, null);
        assert.equal(r.rainSum?.norm, null);
      }
    });
    it('vergleicht den Niederschlag mit der Monatsnorm des Standorts, Teilmonate anteilig', () => {
      const rainMonths = [60, 56, 62, 60, 93, 90, 124, 124, 90, 62, 60, 62];
      const wet = full(2023, 12).map(d => ({ ...d, rain: 1 }));
      const n = stationNorm(ramp(), { months, year: 9.7, rainMonths });
      const r = climateReport(wet, 2023, '2024-06-01', n);
      rainMonths.forEach((m, i) => assert.ok(Math.abs((r.months[i]?.rainNorm ?? NaN) - m) < 1e-9));
      assert.ok(Math.abs((r.rainSum?.norm ?? NaN) - 943) < 1e-9);
      assert.ok(Math.abs((r.cumulative.at(-1)?.norm ?? NaN) - 943) < 0.11);
      const part = climateReport(wet.slice(0, 10), 2023, '2023-01-10', n);
      assert.ok(Math.abs((part.rainSum?.norm ?? NaN) - 60 * 10 / 31) < 1e-9);
    });
    it('lässt Regentage bei Güttingen und erfindet ohne Niederschlagsnorm keinen Ersatzwert', () => {
      const wet = full(2023, 12).map(d => ({ ...d, rain: 1 }));
      const base = climateReport(wet, 2023, '2024-06-01', ramp());
      for (const rainMonths of [null, [1, 2, 3], [60, 56, 62, 60, 93, 90, 124, 124, 90, 62, 60, -1]]) {
        const r = climateReport(wet, 2023, '2024-06-01', stationNorm(ramp(), { months, year: 9.7, rainMonths }));
        assert.equal(r.rainSum?.norm, null);
        assert.equal(r.months[0]?.rainNorm, null);
        assert.equal(r.counts.rainDay.norm, base.counts.rainDay.norm);
        assert.equal(r.counts.dryDay.norm, base.counts.dryDay.norm);
        assert.equal(r.meanTemp?.norm, 9.7);
      }
    });
  });
});
