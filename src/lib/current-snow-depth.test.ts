import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decodeDepthField, depthAtNow, refineSnowDepth, snowDepthAxes } from './current-snow-depth';
import { DEM_FINE } from './snow-downscale';

const now = Date.parse('2026-12-26T20:32:00Z');
const point = (values: (number | null)[]) => ({ hourly_units: { snow_depth: 'm' }, hourly: { time: ['2026-12-26T19:00', '2026-12-26T20:00', '2026-12-26T21:00'], snow_depth: values } });
describe('current lying snow depth', () => {
  it('covers the full fallen/forecast terrain extent without a shorter edge', () => {
    const { gridLat, gridLon } = snowDepthAxes();
    assert.equal(gridLat[0], 46.6);
    assert.equal(gridLat.at(-1), 48.6);
    assert.equal(gridLon[0], 7.4);
    assert.equal(gridLon.at(-1), 11.6);
    assert.equal(gridLat.length, 21); // Retain the original .1° / .15° model sampling.
    assert.equal(gridLon.length, 29);
  });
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
  it('uses the same fine terrain spacing as the forecast and separates valley and summit snow', () => {
    const field = { gridLat: [47.2, 47.3], gridLon: [9.3, 9.4], at: '2026-12-26T20:00:00Z', values: [0, 40, 0, 40], elevations: [400, 1800, 400, 1800] };
    const valley = refineSnowDepth(field, new Int16Array(DEM_FINE.w * DEM_FINE.h).fill(400));
    const summit = refineSnowDepth(field, new Int16Array(DEM_FINE.w * DEM_FINE.h).fill(1800));
    assert.equal(valley.gridLat.length, 21);
    assert.equal(valley.gridLon.length, 21);
    assert.equal(valley.values[10 * 21 + 10], 0);
    assert.equal(summit.values[10 * 21 + 10], 40);
    assert.equal(summit.values[0], 0); // At a model node, no remote peak replaces it.
    assert.ok(summit.values.every(x => x >= 0 && x <= 40));
  });
  it('never invents snow in a snow-free model or hides missing terrain/model values', () => {
    const field = { gridLat: [47.2, 47.3], gridLon: [9.3, 9.4], at: '2026-12-26T20:00:00Z', values: [0, 0, 0, 0], elevations: [400, 1800, 400, 1800] };
    const dem = new Int16Array(DEM_FINE.w * DEM_FINE.h).fill(2500);
    assert.ok(refineSnowDepth(field, dem).values.every(x => x === 0));
    assert.ok(refineSnowDepth({ ...field, values: [0, -1, 0, 0] }, dem).values.every(x => x === -1));
    assert.ok(refineSnowDepth({ ...field, elevations: [400, null, 400, 1800] }, dem).values.every(x => x === -1));
    assert.ok(refineSnowDepth(field, new Int16Array(dem.length).fill(-32768)).values.every(x => x === -1));
    assert.throws(() => refineSnowDepth(field, new Int16Array(2)));
  });
});