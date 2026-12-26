import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decodeDepthField, depthAtNow } from './current-snow-depth';

const now = Date.parse('2026-12-26T20:32:00Z');
const point = (values: (number | null)[]) => ({ hourly_units: { snow_depth: 'm' }, hourly: { time: ['2026-12-26T19:00', '2026-12-26T20:00', '2026-12-26T21:00'], snow_depth: values } });
describe('current lying snow depth', () => {
  it('converts metres to cm and never chooses the future hour', () => {
    assert.deepEqual(depthAtNow(point([.1, .12, .5]), now), { cm: 12, at: '2026-12-26T20:00:00.000Z' });
  });
  it('keeps a measured zero but rejects stale, negative and missing values', () => {
    assert.equal(depthAtNow(point([.1, 0, null]), now)?.cm, 0);
    assert.equal(depthAtNow(point([-1, null, 1]), now), null);
    assert.equal(depthAtNow(point([.1, .2, .3]), now + 5 * 3_600_000), null);
  });
  it('does not mix valid hours or replace a missing cell with zero', () => {
    assert.deepEqual(decodeDepthField([point([.1, .12, null]), point([.1, null, null])], [47], [9, 9.1], now).values, [12, -1]);
  });
  it('rejects an incomplete raster and unknown units', () => {
    assert.throws(() => decodeDepthField([], [47], [9], now));
    assert.equal(depthAtNow({ hourly: point([1, 2, 3]).hourly }, now), null);
  });
});