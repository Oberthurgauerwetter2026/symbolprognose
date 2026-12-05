import { test } from "node:test";
import assert from "node:assert/strict";
import { pickTargetTime } from "./target-time.mjs";

test("midnight and morning safety runs keep today's 12 UTC chart", () => {
  for (const time of ["00:00:00", "01:47:00", "04:41:00", "05:15:00", "14:59:59"]) {
    assert.equal(pickTargetTime(new Date(`2026-12-05T${time}Z`)), "2026-12-05T12:00");
  }
});

test("from 15 UTC evening runs choose tomorrow's 12 UTC chart", () => {
  for (const time of ["15:00:00", "16:15:00", "19:15:00", "23:59:59"]) {
    assert.equal(pickTargetTime(new Date(`2026-12-05T${time}Z`)), "2026-12-06T12:00");
  }
});

test("evening selection crosses year and leap-month boundaries in UTC", () => {
  assert.equal(pickTargetTime(new Date("2026-12-31T15:00:00Z")), "2027-01-01T12:00");
  assert.equal(pickTargetTime(new Date("2028-02-28T15:00:00Z")), "2028-02-29T12:00");
  assert.equal(pickTargetTime(new Date("2026-12-05T15:30:00+01:00")), "2026-12-05T12:00");
});