import { describe, expect, it } from "vitest";
import { curveDomain, curveRuns, curveY, daylightMinutes, daylightProgress, formatDaylight, leadSegments, monotoneSegments, zeroLineY } from "./temp-curve";

describe("temperature curve scale", () => {
  it("does not exaggerate small temperature differences", () => {
    const domain = curveDomain([[4, 5], [3, 4]], 10)!;
    expect(domain.hi - domain.lo).toBe(10);
    expect(curveY(5, domain) - curveY(3, domain)).toBeCloseTo(-0.2);
  });
  it("keeps the real range when it is larger than the minimum span", () => {
    expect(curveDomain([[-4, 12]], 10)).toEqual({ lo: -4, hi: 12 });
  });
  it("has no scale without any value", () => {
    expect(curveDomain([[null, undefined, NaN]], 10)).toBeNull();
  });
  it("shows the 0 °C line only when freezing lies inside the range", () => {
    expect(zeroLineY(curveDomain([[-4, 12]], 10))).toBeCloseTo(0.75);
    expect(zeroLineY(curveDomain([[6, 18]], 10))).toBeNull();
    expect(zeroLineY(null)).toBeNull();
  });
});

describe("temperature curve shape", () => {
  it("breaks the line at missing values instead of bridging them", () => {
    expect(curveRuns([1, 2, null, 4, NaN, 6, 7])).toEqual([
      { start: 0, values: [1, 2] },
      { start: 3, values: [4] },
      { start: 5, values: [6, 7] },
    ]);
  });
  it("never swings beyond the values it connects", () => {
    const ys = [10, 10, 2, 9, 9.5, -3, -3, 4];
    const segments = monotoneSegments(ys.map((y, x) => ({ x, y })));
    expect(segments).toHaveLength(ys.length - 1);
    for (const g of segments) {
      const lo = Math.min(g.from.y, g.to.y) - 1e-9;
      const hi = Math.max(g.from.y, g.to.y) + 1e-9;
      for (const c of [g.c1, g.c2]) {
        expect(c.y).toBeGreaterThanOrEqual(lo);
        expect(c.y).toBeLessThanOrEqual(hi);
      }
    }
  });
  it("stays flat between equal values", () => {
    const [g] = monotoneSegments([{ x: 0, y: 5 }, { x: 1, y: 5 }]);
    expect([g!.c1.y, g!.c2.y]).toEqual([5, 5]);
  });
  it("runs in before the first and out after the last value", () => {
    const points = [{ x: 0.5, y: 40 }, { x: 1.5, y: 60 }, { x: 2.5, y: 50 }];
    const segments = leadSegments(points, 0.5, 0.5);
    expect(segments).toHaveLength(4);
    const lead = segments[0]!;
    const out = segments[3]!;
    expect(lead.from.x).toBe(0);
    expect(lead.to).toEqual(points[0]);
    expect(out.from).toEqual(points[2]);
    expect(out.to.x).toBe(3);
    // Levels out at the outer ends and keeps the line's direction at the values (no kink).
    expect(lead.c1.y).toBe(lead.from.y);
    expect(out.c2.y).toBe(out.to.y);
    const next = segments[1]!;
    expect((lead.to.y - lead.c2.y) / (lead.to.x - lead.c2.x)).toBeCloseTo((next.c1.y - next.from.y) / (next.c1.x - next.from.x));
    expect(lead.from.y).toBeLessThan(40);
    expect(out.to.y).toBeLessThan(50);
  });
  it("runs a single value in and out level and never leaves the plot", () => {
    const [a, b] = leadSegments([{ x: 1, y: 30 }], 1, 1);
    expect([a!.from, b!.to]).toEqual([{ x: 0, y: 30 }, { x: 2, y: 30 }]);
    const steep = leadSegments([{ x: 1, y: 2 }, { x: 2, y: 90 }], 1, 1);
    expect(steep[0]!.from.y).toBe(0);
    expect(steep[2]!.to.y).toBe(100);
  });
});

describe("daylight", () => {
  it("is the time between sunrise and sunset", () => {
    const minutes = daylightMinutes("2026-12-06T07:56", "2026-12-06T16:31")!;
    expect(minutes).toBe(515);
    expect(formatDaylight(minutes)).toBe("8 h 35 min");
  });
  it("is unknown when a time is missing or reversed", () => {
    expect(daylightMinutes("", "2026-12-06T16:31")).toBeNull();
    expect(daylightMinutes("2026-12-06T16:31", "2026-12-06T07:56")).toBeNull();
  });
  it("places the sun only during daylight", () => {
    const at = (t: string) => daylightProgress("2026-12-06T08:00", "2026-12-06T16:00", new Date(t).getTime());
    expect(at("2026-12-06T12:00")).toBeCloseTo(0.5);
    expect(at("2026-12-06T06:00")).toBeNull();
    expect(at("2026-12-06T18:00")).toBeNull();
  });
});
