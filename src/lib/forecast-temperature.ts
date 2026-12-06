/** Display only: retain the original value for curves and meteorological decisions. */
export function forecastTemperature(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "–";
  const rounded = Math.round(value);
  return `${rounded === 0 ? 0 : rounded}°`;
}