export const PRECIPITATION_SCALE_MM = 5;

export type PrecipitationTone = "weak" | "moderate" | "strong";

export type PrecipitationBarGeometry = {
  amountHeightPct: number;
  rangeBottomPct: number | null;
  rangeHeightPct: number | null;
  tone: PrecipitationTone;
};

const finite = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value);

const scalePct = (mm: number) =>
  Math.max(0, Math.min(100, (mm / PRECIPITATION_SCALE_MM) * 100));

/**
 * Amount and uncertainty use the same baseline and scale. Probability is
 * deliberately not part of this geometry: a percentage must never add height
 * to a millimetre bar.
 */
export function precipitationBarGeometry(
  mm: number,
  q10?: number,
  q90?: number,
): PrecipitationBarGeometry {
  const amount = finite(mm) ? Math.max(0, mm) : 0;
  const lower = finite(q10) ? Math.max(0, q10) : null;
  const upper = finite(q90) ? Math.max(0, q90) : null;
  const hasRange = lower !== null && upper !== null && upper > 0 && upper >= lower;

  return {
    amountHeightPct: scalePct(amount),
    rangeBottomPct: hasRange ? scalePct(lower) : null,
    rangeHeightPct: hasRange ? Math.max(0, scalePct(upper) - scalePct(lower)) : null,
    tone: amount >= 2 ? "strong" : amount >= 1 ? "moderate" : "weak",
  };
}

export function precipitationProbabilityLabel(value: number | null | undefined): string {
  if (!finite(value)) return "–";
  const probability = Math.max(0, Math.min(100, value));
  if (probability === 0) return "0 %";
  if (probability < 5) return "<5 %";
  return `${Math.round(probability)} %`;
}
