import { describe, expect, it } from "vitest";
import { pickHomeWarning } from "./home-warning";
import type { WarningDTO } from "./warnings.functions";

const w = (id: string, level: number, regionIds: string[], advisory = false): WarningDTO => ({
  id, hazard: "wind", level, validFrom: "2026-11-28T20:00:00Z", validTo: "2026-11-29T04:00:00Z", title: "", description: "", impact: "",
  peakPhase: null, value: null, active: true, source: "manual", advisory, test: false, regionIds,
});

describe("pickHomeWarning", () => {
  it("shows nothing without an active warning", () => {
    expect(pickHomeWarning([], "amriswil")).toBeNull();
  });
  it("prefers the warning of the own municipality over a higher one elsewhere", () => {
    const r = pickHomeWarning([w("a", 3, ["arbon"]), w("b", 1, ["amriswil"])], "amriswil");
    expect(r).toMatchObject({ local: true, warning: { id: "b" } });
  });
  it("takes the highest level at the place, real warnings before advisories", () => {
    const r = pickHomeWarning([w("a", 3, ["amriswil"], true), w("b", 1, ["amriswil"]), w("c", 2, ["amriswil"])], "amriswil");
    expect(r?.warning.id).toBe("c");
  });
  it("falls back to the region when the place is not affected or unknown", () => {
    expect(pickHomeWarning([w("a", 2, ["arbon"])], "amriswil")).toMatchObject({ local: false, warning: { id: "a" } });
    expect(pickHomeWarning([w("a", 2, ["arbon"])], null)).toMatchObject({ local: false });
  });
});
