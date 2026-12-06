import { describe, expect, it } from "vitest";
import { forecastTemperature } from "./forecast-temperature";
import { buildHourCurve } from "@/components/local-forecast-parts";

describe("visible forecast temperatures", () => {
  it.each([[-2.1, "-2°"], [-2.3, "-2°"], [-1.8, "-2°"], [4.8, "5°"]] as const)("rounds %s to %s", (input, expected) => {
    expect(forecastTemperature(input)).toBe(expected);
  });
  it("never displays a negative zero", () => {
    expect(forecastTemperature(-0.3)).toBe("0°");
    expect(forecastTemperature(-0)).toBe("0°");
  });
  it("keeps unknown forecasts unknown", () => {
    expect(forecastTemperature(null)).toBe("–");
    expect(forecastTemperature(undefined)).toBe("–");
    expect(forecastTemperature(NaN)).toBe("–");
  });
  it("keeps unrounded curve coordinates even when both labels round to 4 degrees", () => {
    expect([4.1, 4.3].map(forecastTemperature)).toEqual(["4°", "4°"]);
    const [first, second] = buildHourCurve([4.1, 4.3], [72, 72]).cells;
    if (first?.y == null || second?.y == null) throw new Error("Missing curve coordinates");
    expect(first.y - second.y).toBeCloseTo(0.02);
  });
});