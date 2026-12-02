import { test } from "node:test";
import assert from "node:assert/strict";
import { detectFronts, mergeShortRuns, splitAtTurns, thetaE850, trimHooks } from "./fronts.mjs";

const cols = 57, rows = 33, west = -25, north = 70, step = 1.25;
// Warm, moist air east of 10°E, cold air to the west; the boundary runs north–south.
function field(u) {
  const t850 = [], rh850 = [], u850 = [], v850 = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const lon = west + c * step;
    t850.push(2 + 7 * Math.tanh((lon - 10) / 4));
    rh850.push(70);
    u850.push(u);
    v850.push(0);
  }
  return { t850, rh850, u850, v850, cols, rows, west, north, step };
}
const meanLon = (f) => f.points.reduce((s, p) => s + p[0], 0) / f.points.length;
const goesNorth = (f) => f.points[f.points.length - 1][1] > f.points[0][1];

test("theta-e rises with temperature and moisture", () => {
  assert.ok(thetaE850(10, 80) > thetaE850(0, 80));
  assert.ok(thetaE850(10, 90) > thetaE850(10, 30));
  assert.ok(Math.abs(thetaE850(0, 1) - 273.15 * Math.pow(1000 / 850, 0.2854)) < 1.5);
});

test("westerly wind pushes cold air east: cold front on the warm edge, symbols point east", () => {
  const fronts = detectFronts(field(12));
  assert.equal(fronts.length, 1);
  const f = fronts[0];
  assert.equal(f.type, "cold");
  assert.ok(meanLon(f) > 10 && meanLon(f) < 18, `front at ${meanLon(f)}`);
  // East is to the right of a northbound line.
  assert.equal(f.side, goesNorth(f) ? -1 : 1);
});

test("easterly wind pushes warm air west: warm front, symbols point west", () => {
  const [f, ...rest] = detectFronts(field(-12));
  assert.equal(rest.length, 0);
  assert.equal(f.type, "warm");
  assert.equal(f.side, goesNorth(f) ? 1 : -1);
});

test("no wind across the boundary: stationary front", () => {
  const fronts = detectFronts(field(0));
  assert.deepEqual(fronts.map((f) => f.type), ["stationary"]);
});

test("uniform air mass has no front", () => {
  const input = field(12);
  input.t850 = input.t850.map(() => 5);
  assert.equal(detectFronts(input).length, 0);
});

test("high terrain alone never starts a front", () => {
  const input = field(12);
  input.elevation = input.t850.map(() => 2000);
  assert.equal(detectFronts(input).length, 0);
});

test("a resolved stationary thermal boundary survives beneath a 1035 hPa high", () => {
  const input = field(0);
  input.pressure = input.t850.map(() => 1035);
  assert.deepEqual(detectFronts(input).map((f) => f.type), ["stationary"]);
});

test("uniform air at 1035 hPa does not invent a front", () => {
  const input = field(0);
  input.pressure = input.t850.map(() => 1035);
  input.t850 = input.t850.map(() => 5);
  assert.equal(detectFronts(input).length, 0);
});

test("weaker thermal boundaries are retained without dropping the gradient gate", () => {
  const input = field(12);
  input.t850 = input.t850.map((t) => 2 + (t - 2) * 0.5);
  assert.ok(detectFronts(input).length > 0);
  assert.equal(detectFronts(input, { tfpMin: 0.3, gradMin: 2 }).length, 0);
});

test("short stretches take the type of the longer neighbour", () => {
  const types = ["cold", "cold", "cold", "warm", "cold", "cold"];
  const cum = [0, 200, 400, 600, 700, 900];
  assert.deepEqual(mergeShortRuns(types, cum, 280), ["cold", "cold", "cold", "cold", "cold", "cold"]);
});

test("a hooked end is cut, the straight line stays", () => {
  // 10 degrees north along 0°E, then a sharp turn east for the last 3 degrees.
  const line = [];
  for (let lat = 40; lat <= 50; lat += 0.5) line.push([0, lat]);
  for (let lon = 0.5; lon <= 3; lon += 0.5) line.push([lon, 50]);
  const keep = trimHooks(line);
  assert.equal(keep.from, 0);
  assert.ok(line[keep.to][0] <= 1 && line[keep.to][1] >= 47, JSON.stringify(line[keep.to]));
});

test("a line that doubles back is split into two", () => {
  const line = [];
  for (let lat = 40; lat <= 50; lat += 0.5) line.push([0, lat]);
  for (let lat = 50; lat >= 40; lat -= 0.5) line.push([2, lat]);
  const ranges = splitAtTurns(line);
  assert.equal(ranges.length, 2);
  assert.ok(ranges.every(([a, b]) => line[a][0] === line[b][0]));
});
