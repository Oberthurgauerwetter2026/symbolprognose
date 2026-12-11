import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CLIMATE_MONITOR_RELEASE, recordsNew, recordsPreview, recordsPublic, RECORDS_RELEASE } from './station-records-release';

const day = 86_400_000;
const release = '2027-01-10T00:00:00.000Z';
const t = Date.parse(release);

describe('Freigabe des Reiters Rekorde', () => {
  it('ist ohne Freigabedatum nicht öffentlich und nicht neu', () => {
    assert.equal(recordsPublic(t, null), false);
    assert.equal(recordsNew(t, null), false);
  });
  it('ist erst ab dem Freigabedatum öffentlich', () => {
    assert.equal(recordsPublic(t - 1, release), false);
    assert.equal(recordsPublic(t, release), true);
  });
  it('trägt «Neu» nur während der Frist nach der Freigabe', () => {
    assert.equal(recordsNew(t - 1, release, 30), false);
    assert.equal(recordsNew(t + 29 * day, release, 30), true);
    assert.equal(recordsNew(t + 30 * day, release, 30), false);
    assert.equal(recordsPublic(t + 30 * day, release), true);
  });
  it('ein ungültiges Datum gibt nichts frei', () => {
    assert.equal(recordsPublic(t, 'bald'), false);
  });
  it('ist derzeit nicht freigegeben (Nutzerwunsch: erst fertig optimieren)', () => {
    assert.equal(RECORDS_RELEASE, null);
  });
  it('hält den Klimamonitor bis zur ausdrücklichen Freigabe zurück', () => {
    assert.equal(CLIMATE_MONITOR_RELEASE, null);
    assert.equal(recordsPublic(Date.now(), CLIMATE_MONITOR_RELEASE), false);
  });
  it('akzeptiert ausschliesslich den ausdrücklichen Vorschau-Schalter', () => {
    for (const value of [true, 1, '1']) assert.equal(recordsPreview(value), true);
    for (const value of [false, 0, '0', 'true', 'yes', 2, null, undefined]) assert.equal(recordsPreview(value), false);
  });
});
