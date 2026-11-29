/** Gleicht die Stundenvorschau der nächsten Stunden mit der Messung ab: Temperatur, Kühlgrenze und Schichtung bis 1500 m entscheiden Schnee, Schneeregen oder Regen. */
import type { LayerStation, ModelLayer } from './dry-layer';
import { temperatureColumn } from './ground-phase';

export type HourPhase = 'rain' | 'sleet' | 'snow';
export interface HourColumn { ground: number; humidity: number | null; warm: number | null }

/** Kühlgrenze: bis hier fällt Schnee, bis zur zweiten Schwelle Schneeregen (wie beim Radar-Ausblick). */
const SNOW_MAX = 1, SLEET_MAX = 2.5;
/** Warme Schicht in der Höhe: ab hier schmilzt Schnee an, ab der zweiten Schwelle vollständig. */
const MELT_PARTLY = 1.5, MELT_FULLY = 3;
/** Ab dieser Stundenmenge kühlt der Niederschlag die Luft bis zur Kühlgrenze ab. */
const COOLING_MM = 1;
/** Grössere Abweichungen sind Stationsfehler oder ein anderer Standort, keine Modellkorrektur. */
const MAX_BIAS = 5;
/** Die Messung gilt zwei Stunden voll und verliert bis zur achten ihr Gewicht (dieselbe Luftmasse hält den Modellfehler); die Phase folgt ihr nur bei mindestens halbem Gewicht, also bis zur fünften Stunde. */
const FULL_HOURS = 2, FADE_HOURS = 8, PHASE_WEIGHT = 0.5;
/** Station und Ort müssen etwa gleich hoch liegen, sonst vergleicht man zwei Höhenstufen. */
const MAX_HEIGHT_GAP = 150;
const WARMTH: Record<HourPhase, number> = { snow: 0, sleet: 1, rain: 2 };

const saturation = (t: number) => 6.112 * Math.exp(17.62 * t / (243.12 + t));

/** Feuchtkugeltemperatur (Kühlgrenze) aus Temperatur und relativer Feuchte, für Tieflandhöhen. */
export function wetBulb(temperature: number, humidity: number): number {
  const vapour = Math.min(100, Math.max(1, humidity)) / 100 * saturation(temperature);
  let low = temperature - 25, high = temperature;
  for (let i = 0; i < 30; i++) {
    const mid = (low + high) / 2;
    if (saturation(mid) - 0.63 * (temperature - mid) > vapour) high = mid; else low = mid;
  }
  return (low + high) / 2;
}

/** Niederschlagsart, die das Modell für die Stunde zeigt; Gewitter, gefrierender Regen und trockene Stunden bleiben unberührt. */
export function forecastPhase(code: number | undefined, mchCode: number | undefined): HourPhase | null {
  if (typeof mchCode === 'number' && Number.isFinite(mchCode) && mchCode >= 1) {
    const base = mchCode >= 100 ? mchCode - 100 : mchCode;
    if ([10, 11, 14, 15, 16].includes(base)) return 'snow';
    if (base >= 17 && base <= 23) return 'sleet';
    return base >= 6 && base <= 9 ? 'rain' : null;
  }
  if (typeof code !== 'number' || !Number.isFinite(code)) return null;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  return (code >= 51 && code <= 55) || (code >= 61 && code <= 65) || (code >= 80 && code <= 82) ? 'rain' : null;
}

/** Messsäule für den Ort; ohne nahe, frische Tieflandstation auf ähnlicher Höhe gibt es keinen Abgleich. */
export function hourColumn(input: { lat: number; lon: number; now: number; stations: LayerStation[]; model: ModelLayer[] | null; elevation: number | null }): HourColumn | null {
  const column = temperatureColumn(input);
  if (!column || (input.elevation !== null && Math.abs(column.altitude - input.elevation) > MAX_HEIGHT_GAP)) return null;
  return { ground: column.ground, humidity: column.humidity, warm: column.warm };
}

/**
 * Eine Vorschau-Stunde: Temperatur um die gemessene Abweichung des Modells korrigiert, Phase aus Kühlgrenze und Säule.
 * `phase` ist nur gesetzt, wenn die Messung dem Modell widerspricht. Ohne Höhenangabe wird die Phase nur wärmer, nie kälter.
 */
export function adjustHour(input: { phase: HourPhase | null; temp: number; tempNow: number; precip: number | null; lead: number; column: HourColumn | null }): { temp: number; phase: HourPhase | null } {
  const { column, lead } = input;
  const weight = lead <= FULL_HOURS ? 1 : lead >= FADE_HOURS ? 0 : (FADE_HOURS - lead) / (FADE_HOURS - FULL_HOURS);
  const bias = column ? column.ground - input.tempNow : 0;
  if (!column || weight <= 0 || Math.abs(bias) > MAX_BIAS) return { temp: input.temp, phase: null };
  const temp = input.temp + weight * bias;
  if (input.phase === null || weight < PHASE_WEIGHT) return { temp, phase: null };

  // Verdunstung kühlt die Luft: kräftiger Niederschlag bis zur Kühlgrenze, schwacher nur halb.
  const cooled = column.humidity === null ? temp : wetBulb(temp, column.humidity);
  const felt = (input.precip ?? 0) >= COOLING_MM ? cooled : (temp + cooled) / 2;
  const byGround: HourPhase = felt <= SNOW_MAX ? 'snow' : felt <= SLEET_MAX ? 'sleet' : 'rain';
  // Die Säule von jetzt wandert mit dem Temperaturgang des Modells mit.
  const warm = column.warm === null ? null : column.warm + (input.temp - input.tempNow);
  const phase: HourPhase = warm !== null && warm >= MELT_FULLY ? 'rain'
    : warm !== null && warm >= MELT_PARTLY ? (byGround === 'snow' ? 'sleet' : byGround)
    : warm === null && WARMTH[byGround] < WARMTH[input.phase] ? input.phase
    : byGround;
  return { temp, phase: phase === input.phase ? null : phase };
}
