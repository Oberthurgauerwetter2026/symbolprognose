/**
 * Gleicht die laufende und die nächste Stunde der Lokalprognose mit dem ab, was Radar-Nowcast und Himmelsmessung
 * für den gewählten Ort zeigen (rein, getestet). Eine Aussage gibt es nur aus lückenlosen, frischen Bildern;
 * fehlt etwas, bleibt die Modellstunde. Nur Darstellung: Mengen und Prognosedaten bleiben unberührt.
 */
import type { NowCondition } from './current-conditions';
import { MAX_OBSERVATION_AGE, type PointSample, type PrecipPhase } from './point-nowcast';

const MINUTE = 60_000;
/** Nass ab 15 Minuten Niederschlag in der Stunde; trocken nur, wenn 45 Minuten der Stunde (oder ihr ganzer Rest) lückenlos trocken sind. */
export const RADAR_HOURS = { wetMinutes: 15, dryCoverage: 45, minWindow: 20, maxGap: 10, leads: 1 } as const;

export type WetPhase = Exclude<PrecipPhase, 'dry'>;
export type HourRadar = { state: 'dry' } | { state: 'wet'; phase: WetPhase; rate: number | null };
/** Gemessene Bewölkung: 0 klar, 1 heiter, 2 wechselnd bewölkt, 3 bewölkt (gleich den WMO-Codes 0–3). */
export type Sky = 0 | 1 | 2 | 3;
export interface HourFix { code: number; label: string; source: 'radar' | 'sky' }

const isWet = (code: number) => (code >= 51 && code <= 67) || (code >= 71 && code <= 86) || code >= 95;
const SKY_LABELS = ['Klar', 'Heiter', 'Wechselnd bewölkt', 'Bewölkt'] as const;
const PHASE_LABELS: Record<WetPhase, string> = { rain: 'Regen', sleet: 'Schneeregen', snow: 'Schnee', 'freezing-rain': 'Gefrierender Regen' };

/** Was der Nowcast für das Zeitfenster [start, end) am Ort zeigt; ohne lückenlose Bilder keine Aussage. */
export function hourRadar(samples: PointSample[], sourceT: number, now: number, start: number, end: number): HourRadar | null {
  if (!Number.isFinite(sourceT) || sourceT > now || now - sourceT > MAX_OBSERVATION_AGE) return null;
  const from = Math.max(start, now);
  const windowMs = end - from;
  if (!(windowMs >= RADAR_HOURS.minWindow * MINUTE)) return null;
  const sorted = samples.filter(s => s.t >= now - 5 * MINUTE).sort((a, b) => a.t - b.t);
  const first = sorted[0];
  if (!first || first.t > now + 5 * MINUTE) return null;
  let until = first.t, wetMs = 0, rateSum = 0, rates = 0;
  const phases = new Map<WetPhase, number>();
  for (let i = 0; i < sorted.length; i++) {
    const sample = sorted[i], previous = sorted[i - 1], next = sorted[i + 1];
    if (!sample || sample.phase === null || sample.t >= end) break;
    if (previous && sample.t - previous.t > RADAR_HOURS.maxGap * MINUTE) break;
    const step = next && next.phase !== null && next.t - sample.t <= RADAR_HOURS.maxGap * MINUTE ? next.t - sample.t : 5 * MINUTE;
    until = sample.t + step;
    const overlap = Math.min(end, until) - Math.max(from, sample.t);
    if (overlap > 0 && sample.phase !== 'dry') {
      wetMs += overlap;
      phases.set(sample.phase, (phases.get(sample.phase) ?? 0) + overlap);
      if (sample.rate !== undefined && Number.isFinite(sample.rate)) { rateSum += sample.rate; rates++; }
    }
  }
  if (wetMs >= RADAR_HOURS.wetMinutes * MINUTE) {
    const phase = [...phases.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return phase ? { state: 'wet', phase, rate: rates ? rateSum / rates : null } : null;
  }
  const covered = Math.min(end, until) - from;
  return wetMs === 0 && covered >= Math.min(RADAR_HOURS.dryCoverage * MINUTE, windowMs) ? { state: 'dry' } : null;
}

/** WMO-Code zur Radarphase; Schneeregen hat keinen eigenen Code und läuft über den Schneecode mit Temperaturprüfung im Symbol. */
export function radarCode(phase: WetPhase, rate: number | null): number {
  const level = rate !== null && rate >= 7.5 ? 2 : rate !== null && rate >= 2.5 ? 1 : 0;
  if (phase === 'freezing-rain') return level > 0 ? 67 : 66;
  return (phase === 'rain' ? 61 : 71) + 2 * level;
}

/** Nur gemessene Bewölkung (Sonnenschein, Globalstrahlung, Webcam) zählt; Nebel, Radar und Modell sind hier keine Himmelsaussage. */
export function skyOf(condition: NowCondition | null): Sky | null {
  if (!condition || (condition.source !== 'station' && condition.source !== 'webcam')) return null;
  switch (condition.kind) {
    case 'clear': return 0;
    case 'mostly-clear': return 1;
    case 'partly-cloudy': return 2;
    case 'cloudy': return 3;
    default: return null;
  }
}

/**
 * Messung vor Modell, nur für die laufende (lead 0) und die nächste Stunde (lead 1):
 * Radar entscheidet nass/trocken, wo es dem Modell widerspricht; die gemessene Bewölkung gilt jetzt ganz
 * und trägt in die nächste Stunde nur als Mittelweg, wenn sie zwei Stufen vom Modell abweicht.
 */
export function reconcileHour(input: { code: number | null; lead: number; radar: HourRadar | null; sky: Sky | null }): HourFix | null {
  const { code, lead, radar, sky } = input;
  if (code === null || !Number.isFinite(code) || lead < 0 || lead > RADAR_HOURS.leads) return null;
  const modelWet = isWet(code);
  if (radar?.state === 'wet') {
    return modelWet ? null : { code: radarCode(radar.phase, radar.rate), label: PHASE_LABELS[radar.phase], source: 'radar' };
  }
  if (modelWet) {
    if (radar?.state !== 'dry') return null;
    const dry: Sky = sky === null ? 3 : lead === 0 ? sky : sky < 2 ? 2 : sky;
    return { code: dry, label: SKY_LABELS[dry], source: 'radar' };
  }
  if (sky === null || code < 0 || code > 3 || !Number.isInteger(code)) return null;
  if (lead === 0) return sky === code ? null : { code: sky, label: SKY_LABELS[sky], source: 'sky' };
  return Math.abs(sky - code) >= 2 ? { code: 2, label: SKY_LABELS[2], source: 'sky' } : null;
}
