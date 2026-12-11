import { CLIMATE_MAX_MISSING_SHARE, type ClimateReport } from './climate-monitor';

export type ClimateTone = 'warm' | 'cold' | 'wet' | 'dry' | 'neutral';
export interface ClimateAssessment { label: string; tone: ClimateTone }
const NONE = 'Ohne Einordnung';

/** Deviation from the reference, or null when coverage or reference is insufficient; gaps never imply normal weather. */
export function climateDeviation(r: ClimateReport): { tempDev: number | null; rainRatio: number | null } {
  const tempDev = r.complete && r.tempDays >= 30 && r.meanTemp?.norm != null ? r.meanTemp.value - r.meanTemp.norm : null;
  const rainRatio = r.rainDays >= 30 && r.rainDays >= r.expectedDays * (1 - CLIMATE_MAX_MISSING_SHARE) && r.rainSum?.norm != null && r.rainSum.norm > 0 ? r.rainSum.value / r.rainSum.norm : null;
  return { tempDev, rainRatio };
}
export function rateTemperature(d: number | null): ClimateAssessment {
  if (d === null) return { label: NONE, tone: 'neutral' };
  return { label: d >= 1.5 ? 'Deutlich zu warm' : d >= 0.5 ? 'Zu warm' : d <= -1.5 ? 'Deutlich zu kalt' : d <= -0.5 ? 'Zu kalt' : 'Temperatur im üblichen Bereich', tone: d >= 0.5 ? 'warm' : d <= -0.5 ? 'cold' : 'neutral' };
}
export function rateRain(ratio: number | null): ClimateAssessment {
  if (ratio === null) return { label: NONE, tone: 'neutral' };
  return { label: ratio >= 1.15 ? 'Zu nass' : ratio <= 0.85 ? 'Zu trocken' : 'Niederschlag im üblichen Bereich', tone: ratio >= 1.15 ? 'wet' : ratio <= 0.85 ? 'dry' : 'neutral' };
}
/** Presentation uses the existing annual-summary thresholds. */
export function climateAssessment(r: ClimateReport): { temperature: ClimateAssessment; rain: ClimateAssessment } {
  const d = climateDeviation(r);
  return { temperature: rateTemperature(d.tempDev), rain: rateRain(d.rainRatio) };
}
