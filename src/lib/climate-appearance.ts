import { CLIMATE_MAX_MISSING_SHARE, type ClimateReport } from './climate-monitor';

export type ClimateTone = 'warm' | 'cold' | 'wet' | 'dry' | 'neutral';
export interface ClimateAssessment { label: string; tone: ClimateTone }

/** Presentation uses the existing annual-summary thresholds; gaps never imply normal weather. */
export function climateAssessment(r: ClimateReport): { temperature: ClimateAssessment; rain: ClimateAssessment } {
  const temperature: ClimateAssessment = { label: 'Ohne Einordnung', tone: 'neutral' };
  const rain: ClimateAssessment = { label: 'Ohne Einordnung', tone: 'neutral' };
  if (r.complete && r.tempDays >= 30 && r.meanTemp?.norm != null) {
    const d = r.meanTemp.value - r.meanTemp.norm;
    temperature.label = d >= 1.5 ? 'Deutlich zu warm' : d >= 0.5 ? 'Zu warm' : d <= -1.5 ? 'Deutlich zu kalt' : d <= -0.5 ? 'Zu kalt' : 'Temperatur im üblichen Bereich';
    temperature.tone = d >= 0.5 ? 'warm' : d <= -0.5 ? 'cold' : 'neutral';
  }
  if (r.rainDays >= 30 && r.rainDays >= r.expectedDays * (1 - CLIMATE_MAX_MISSING_SHARE) && r.rainSum?.norm != null && r.rainSum.norm > 0) {
    const ratio = r.rainSum.value / r.rainSum.norm;
    rain.label = ratio >= 1.15 ? 'Zu nass' : ratio <= 0.85 ? 'Zu trocken' : 'Niederschlag im üblichen Bereich';
    rain.tone = ratio >= 1.15 ? 'wet' : ratio <= 0.85 ? 'dry' : 'neutral';
  }
  return { temperature, rain };
}