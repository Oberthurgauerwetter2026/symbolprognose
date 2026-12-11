/** App-specific day-character rules, not official provider thresholds.
 * Inputs use the same local 06–21 window as the daily/hourly aggregation. */
export function significantDailyPrecipitation(hours?: number | null, mm?: number | null): boolean {
  return (typeof hours === "number" && Number.isFinite(hours) && hours >= 2.5) ||
    (typeof mm === "number" && Number.isFinite(mm) && mm >= 1.5);
}

export function dailySunShowers(sunshineRatio?: number | null): boolean {
  // At least 1.5 hours of sunshine in the 15-hour day window.
  return typeof sunshineRatio === "number" && Number.isFinite(sunshineRatio) && sunshineRatio >= 0.10;
}