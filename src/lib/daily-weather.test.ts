import { describe, expect, it, vi } from "vitest";
import { dailySunShowers, significantDailyPrecipitation } from "./daily-weather";

vi.mock("./mosmix.functions", () => ({ fetchMosmix: vi.fn() }));
import { aggregateDailyFromHourly, type HourlyData } from "./weather";

function hours(precip: number[], options: { sunHours?: number; code?: number; thunderHours?: number } = {}): HourlyData {
  const n = 15;
  return {
    time: Array.from({ length: n }, (_, i) => `2026-12-11T${String(i + 6).padStart(2, "0")}:00`),
    weathercode: Array.from({ length: n }, (_, i) => i < (options.thunderHours ?? 0) ? 95 : (precip[i] ?? 0) >= 0.1 ? options.code ?? 61 : 3),
    precipitation: Array.from({ length: n }, (_, i) => precip[i] ?? 0),
    temperature_2m: Array(n).fill(5), precipitation_probability: Array(n).fill(100),
    windspeed_10m: Array(n).fill(10), windgusts_10m: Array(n).fill(20), winddirection_10m: Array(n).fill(270),
    snowfall: Array(n).fill(0),
    sunshine_duration: Array.from({ length: n }, (_, i) => i < (options.sunHours ?? 0) ? 3600 : 0),
    cape: Array(n).fill(200),
  };
}

describe("daily weather significance", () => {
  it("accepts 2.5 wet hours, but not 2.49", () => {
    expect(significantDailyPrecipitation(2.5, 0.3)).toBe(true);
    expect(significantDailyPrecipitation(2.49, 0.3)).toBe(false);
  });
  it("accepts 1.5 mm, but not 1.49", () => {
    expect(significantDailyPrecipitation(1, 1.5)).toBe(true);
    expect(significantDailyPrecipitation(1, 1.49)).toBe(false);
  });
  it("uses at least 1.5 sunshine hours for sun showers", () => {
    expect(dailySunShowers(1.5 / 15)).toBe(true);
    expect(dailySunShowers(1.49 / 15)).toBe(false);
  });
  it("never treats missing precipitation as significant", () => {
    expect(significantDailyPrecipitation(NaN, undefined)).toBe(false);
  });
  it("shows rain for the reported 4.3 mm in four wet hours, not clouds", () => {
    const day = aggregateDailyFromHourly(hours([1.7, 1.2, 0.9, 0.5]), "2026-12-11");
    expect(day["weathercode"]).toBe(61);
    expect(day["precipitation_sum"]).toBeCloseTo(4.3);
    expect(day["precipitation_hours"]).toBe(4);
  });
  it("shows rain for three low-intensity hours", () => {
    expect(aggregateDailyFromHourly(hours([0.1, 0.1, 0.1]), "2026-12-11")["weathercode"]).toBe(61);
  });
  it("shows rain for a significant single hour", () => {
    expect(aggregateDailyFromHourly(hours([1.5]), "2026-12-11")["weathercode"]).toBe(61);
  });
  it("keeps a small isolated shower from defining the day", () => {
    expect(aggregateDailyFromHourly(hours([0.2]), "2026-12-11")["weathercode"]).toBe(3);
  });
  it("shows sun showers when rain and sunshine coexist", () => {
    expect(aggregateDailyFromHourly(hours([1.5], { sunHours: 2 }), "2026-12-11")["weathercode"]).toBe(80);
  });
  it("prioritises two plausible thunder hours without a wet majority", () => {
    expect(aggregateDailyFromHourly(hours([0.5, 0.5], { thunderHours: 2 }), "2026-12-11")["weathercode"]).toBe(95);
  });
  it("does not show daily thunder for one thunder hour", () => {
    expect(aggregateDailyFromHourly(hours([1.5], { thunderHours: 1 }), "2026-12-11")["weathercode"]).toBe(61);
  });
  it("retains significant snow instead of turning it into sun rain showers", () => {
    expect(aggregateDailyFromHourly(hours([0.5, 0.5, 0.5], { code: 73, sunHours: 2 }), "2026-12-11")["weathercode"]).toBe(73);
  });
});