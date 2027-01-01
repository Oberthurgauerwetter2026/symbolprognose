import { describe, expect, it } from "vitest";
import { precipitationBarGeometry, precipitationProbabilityLabel } from "./precipitation-bars";

describe("local precipitation bars", () => {
  it("uses millimetres only for the filled bar and keeps the range on the same scale", () => {
    expect(precipitationBarGeometry(0.8, 0.4, 1.6)).toEqual({
      amountHeightPct: 16,
      rangeBottomPct: 8,
      rangeHeightPct: 24,
      tone: "weak",
    });
  });

  it("does not stack the uncertainty range on top of the amount", () => {
    expect(precipitationBarGeometry(2, 1, 4)).toEqual({
      amountHeightPct: 40,
      rangeBottomPct: 20,
      rangeHeightPct: 60,
      tone: "strong",
    });
  });

  it("clamps amounts and ranges to the 0–5 mm scale", () => {
    expect(precipitationBarGeometry(8, -1, 9)).toEqual({
      amountHeightPct: 100,
      rangeBottomPct: 0,
      rangeHeightPct: 100,
      tone: "strong",
    });
  });

  it("omits missing or empty uncertainty ranges without inventing a band", () => {
    expect(precipitationBarGeometry(1, NaN, undefined).rangeHeightPct).toBeNull();
    expect(precipitationBarGeometry(0, 0, 0).rangeHeightPct).toBeNull();
    expect(precipitationBarGeometry(1, 3, 2).rangeHeightPct).toBeNull();
  });

  it("uses weak, moderate and strong colours at 1 and 2 mm", () => {
    expect(precipitationBarGeometry(0.9).tone).toBe("weak");
    expect(precipitationBarGeometry(1).tone).toBe("moderate");
    expect(precipitationBarGeometry(2).tone).toBe("strong");
  });

  it("keeps probability as a separate percentage label", () => {
    expect(precipitationProbabilityLabel(0)).toBe("0 %");
    expect(precipitationProbabilityLabel(4)).toBe("<5 %");
    expect(precipitationProbabilityLabel(90)).toBe("90 %");
    expect(precipitationProbabilityLabel(NaN)).toBe("–");
  });
});
