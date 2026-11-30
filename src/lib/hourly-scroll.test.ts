import { describe, expect, it } from "vitest";
import { hourlyContentLeft, visibleHourlyDay } from "./hourly-scroll";

const days = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]
  .map((iso) => ({ iso }));
const slots = [
  { iso: "2026-11-30T23:00", left: 0 },
  ...days.slice(1).flatMap((day, index) => Array.from({ length: 8 }, (_, hour) => ({
    iso: `${day.iso}T${String(hour * 3).padStart(2, "0")}:00`,
    left: 72 + index * 960 + hour * 120,
  }))),
];

describe("hourly day navigation", () => {
  it("changes to each consecutive day at midnight, not before it", () => {
    for (let day = 1; day <= 4; day++) {
      const midnightLeft = 72 + (day - 1) * 960;
      expect(visibleHourlyDay(slots, days, midnightLeft - 1)).toBe(day - 1);
      expect(visibleHourlyDay(slots, days, midnightLeft)).toBe(day);
      expect(visibleHourlyDay(slots, days, midnightLeft + 119)).toBe(day);
    }
  });
  it("returns through every preceding day when scrolling backwards", () => {
    expect([2952, 1992, 1032, 72, 0].map((left) => visibleHourlyDay(slots, days, left)))
      .toEqual([4, 3, 2, 1, 0]);
  });
  it("keeps content positions stable while the viewport scrolls", () => {
    expect(hourlyContentLeft(1089, 57, 0)).toBe(1032);
    expect(hourlyContentLeft(89, 57, 1000)).toBe(1032);
    expect(hourlyContentLeft(-911, 57, 2000)).toBe(1032);
  });
  it("handles empty hours and negative overscroll", () => {
    expect(visibleHourlyDay([], days, 0)).toBe(-1);
    expect(visibleHourlyDay(slots, days, -30)).toBe(0);
  });
});