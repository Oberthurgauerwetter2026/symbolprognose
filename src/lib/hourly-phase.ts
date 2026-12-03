/** Gleicht die Stundenvorschau der nächsten Stunden mit der Messung ab: Temperatur, Kühlgrenze und Schichtung bis 1500 m entscheiden Schnee, Schneeregen oder Regen. */
import type { LayerStation, ModelLayer } from './dry-layer';
import { parseModelLayers } from './dry-layer';
import { temperatureColumn } from './ground-phase';

export type HourPhase = 'rain' | 'sleet' | 'snow';
export interface HourColumn { ground: number; humidity: number | null; warm: number | null; levels?: { altitude: number; temperature: number }[] }
export interface TimedColumn { t: number; layers: ModelLayer[] }

/** Kühlgrenze: bis hier fällt Schnee, bis zur zweiten Schwelle Schneeregen (wie beim Radar-Ausblick). */
const SNOW_MAX = 1, SLEET_MAX = 2.5;
/** Warme Schicht in der Höhe: ab hier schmilzt Schnee an, ab der zweiten Schwelle vollständig. */
const MELT_PARTLY = 1.5, MELT_FULLY = 3;
/** Ab dieser Stundenmenge kühlt der Niederschlag die Luft bis zur Kühlgrenze ab. */
const COOLING_MM = 1;
/** Grössere Abweichungen sind Stationsfehler oder ein anderer Standort, keine Modellkorrektur. */
const MAX_BIAS = 5;
/** Messbasis bleibt über den ganzen Streifen erhalten; nur der Modelltrend verändert die Luftmasse. */
const MAX_HOURS = 8;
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
    if ([10, 11, 14, 15, 16, 30, 34].includes(base)) return 'snow';
    if ((base >= 17 && base <= 23) || base === 31) return 'sleet';
    return (base >= 6 && base <= 9) || [29, 32, 33].includes(base) ? 'rain' : null;
  }
  if (typeof code !== 'number' || !Number.isFinite(code)) return null;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  return (code >= 51 && code <= 55) || (code >= 61 && code <= 65) || (code >= 80 && code <= 82) ? 'rain' : null;
}

/** Messsäule für den Ort; ohne nahe, frische Tieflandstation auf ähnlicher Höhe gibt es keinen Abgleich. */
export function hourColumn(input: { lat: number; lon: number; now: number; stations: LayerStation[]; model: ModelLayer[] | null; elevation: number | null }): HourColumn | null {
  const column = temperatureColumn(input);
  if (!column || (input.elevation !== null && Math.abs(column.altitude - input.elevation) > MAX_HEIGHT_GAP)) return null;
  return { ground: column.ground, humidity: column.humidity, warm: column.warm, levels: column.levels };
}

/** Jede Modellstunde behält ihre eigene Höhenschichtung; fehlende Stunden werden nicht fortgeschrieben. */
export function modelColumnTimeline(doc: unknown): TimedColumn[] {
  const time = (doc as { hourly?: { time?: unknown } } | null)?.hourly?.time;
  if (!Array.isArray(time)) return [];
  return time.flatMap(value => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return [];
    const t = value * 1000, layers = parseModelLayers(doc, t);
    return layers ? [{ t, layers }] : [];
  });
}

/** Jede gemessene Höhenstufe folgt dem Trend ihrer nächsten Druckfläche, nicht dem Bodenmodell. */
export function projectedWarm(column: HourColumn, current: ModelLayer[] | null, future: ModelLayer[] | null): number | null {
  if (!column.levels?.length || !current?.length || !future?.length) return column.warm;
  const temperatures = column.levels.map(level => {
    const nearest = current.reduce((best, layer, i) => Math.abs(layer.altitude - level.altitude) < Math.abs((current[best]?.altitude ?? Infinity) - level.altitude) ? i : best, 0);
    const start = current[nearest];
    const end = start ? [...future].sort((a, b) => Math.abs(a.altitude - start.altitude) - Math.abs(b.altitude - start.altitude))[0] : undefined;
    if (!start || !end || typeof start.temperature !== 'number' || typeof end.temperature !== 'number') return level.temperature;
    if (Math.abs(end.altitude - start.altitude) > 400) return level.temperature;
    return level.temperature + end.temperature - start.temperature;
  });
  return Math.max(...temperatures);
}

/**
 * Eine Vorschau-Stunde: Temperatur um die gemessene Abweichung des Modells korrigiert, Phase aus Kühlgrenze und Säule.
 * `phase` ist nur gesetzt, wenn die Messung dem Modell widerspricht. Ohne Höhenangabe wird die Phase nur wärmer, nie kälter.
 */
export function adjustHour(input: { phase: HourPhase | null; temp: number; tempNow: number; precip: number | null; lead: number; column: HourColumn | null; warm?: number | null }): { temp: number; phase: HourPhase | null } {
  const { column, lead } = input;
  const bias = column ? column.ground - input.tempNow : 0;
  if (!column || !Number.isFinite(lead) || lead < 0 || lead > MAX_HOURS || !Number.isFinite(bias) || Math.abs(bias) > MAX_BIAS) return { temp: input.temp, phase: null };
  const temp = input.temp + bias;
  if (input.phase === null) return { temp, phase: null };

  // Verdunstung kühlt die Luft: kräftiger Niederschlag bis zur Kühlgrenze, schwacher nur halb.
  const cooled = column.humidity === null ? temp : wetBulb(temp, column.humidity);
  const felt = (input.precip ?? 0) >= COOLING_MM ? cooled : (temp + cooled) / 2;
  const byGround: HourPhase = felt <= SNOW_MAX ? 'snow' : felt <= SLEET_MAX ? 'sleet' : 'rain';
  // Ohne Höhenprognose bleibt die gemessene warme Schicht stehen; Bodenabkühlung darf sie nicht wegrechnen.
  const warm = input.warm === undefined ? column.warm : input.warm;
  const phase: HourPhase = warm !== null && warm >= MELT_FULLY ? 'rain'
    : warm !== null && warm >= MELT_PARTLY ? (byGround === 'snow' ? 'sleet' : byGround)
    : warm === null && WARMTH[byGround] < WARMTH[input.phase] ? input.phase
    : byGround;
  return { temp, phase: phase === input.phase ? null : phase };
}
