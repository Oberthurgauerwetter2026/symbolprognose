import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { recordSummary, type RecordDay } from './station-records';
const row = (min: number | null, max: number | null, station = 'a'): RecordDay => ({ station_id: station, day: '2026-06-01', temp_min: min, temp_max: max, wind_max_gust: 10, rain_sum: 5 });
const year = (min: number | null, max: number | null) => recordSummary([row(min, max)], []).years[0];
describe('Rekorde und Kenntage', () => {
  it('Sommertage beginnen bei 25 °C', () => { assert.equal(year(10, 25)?.summer, 1); assert.equal(year(10, 24.9)?.summer, 0); });
  it('Hitzetage beginnen bei 30 °C und zählen auch als Sommertage', () => { assert.equal(year(10, 30)?.hot, 1); assert.equal(year(10, 29.9)?.hot, 0); assert.equal(year(10, 30)?.summer, 1); });
  it('Frosttage brauchen ein Minimum unter 0 °C', () => { assert.equal(year(-0.1, 10)?.frost, 1); assert.equal(year(0, 10)?.frost, 0); });
  it('Eistage brauchen ein Maximum unter 0 °C', () => { assert.equal(year(-5, -0.1)?.ice, 1); assert.equal(year(-5, 0)?.ice, 0); });
  it('Tropennächte aus Tagesminimum beginnen bei 20 °C', () => { assert.equal(year(20, 30)?.tropical, 1); assert.equal(year(19.9, 30)?.tropical, 0); });
  it('Fehlende Temperaturwerte zählen nicht als auswertbarer Tag', () => { assert.equal(year(null, 30)?.days, 0); assert.equal(year(null, 30)?.hot, 0); });
  it('Region mischt Kenntage nicht über Stationen', () => { const r = recordSummary([row(-5, 10), row(20, 31, 'b')], []); assert.equal(r.years.length, 2); assert.equal(r.years.find(y => y.stationId === 'a')?.frost, 1); assert.equal(r.years.find(y => y.stationId === 'b')?.tropical, 1); assert.equal(r.records.max?.stationId, 'b'); });
  it('Böen werden von m/s in km/h umgerechnet', () => { assert.equal(recordSummary([row(0, 10)], []).records.gust?.value, 36); });
  it('Regenkorrektur ersetzt den Wert auch mit null mm', () => { const r = recordSummary([row(0, 10)], [{ station_id: 'a', day: '2026-06-01', rain_sum: 0 }]); assert.equal(r.records.rain?.value, 0); });
  it('Korrigierter Tag ohne Messzeile bleibt als Regenrekord verfügbar', () => { assert.equal(recordSummary([], [{ station_id: 'a', day: '2025-08-01', rain_sum: 120 }]).records.rain?.value, 120); });
  it('Messzeitpunkt und bei Gleichstand der früheste Rekord bleiben erhalten', () => { const a = { ...row(0, 30), temp_max_at: '2026-06-01T12:00:00Z' }; const b = { ...row(0, 30), day: '2025-06-01' }; assert.equal(recordSummary([a, b], []).records.max?.at, '2025-06-01'); });
});
