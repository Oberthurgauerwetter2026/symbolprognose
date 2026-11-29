/** Was vom Radar-Niederschlag am Boden ankommt: Temperatursäule Boden–1500 m aus Stationen und Modell, Glatteis nur bei kaltem Untergrund. */
import type { LayerStation, ModelLayer } from './dry-layer';
import type { PrecipPhase } from './point-nowcast';
import { distanceKm } from './weather-overview';

export interface SoilReading { lat: number; lon: number; value: number; t: number }
export interface GroundPhase { phase: PrecipPhase; ice: boolean }

const MINUTE = 60_000, HOUR = 3_600_000;
/** Boden: bis hier fällt Schnee, bis zur zweiten Schwelle Schneeregen. */
const SNOW_MAX = 1, SLEET_MAX = 2.5;
/** Warme Schicht in der Höhe: ab hier schmilzt Schnee an, ab der zweiten Schwelle vollständig. */
const MELT_PARTLY = 1.5, MELT_FULLY = 3;
/** So lange muss es vorab gefroren haben, damit der Untergrund sicher kalt ist. */
const FROST_HOURS = 3;
/** Ab dieser 5-cm-Bodentemperatur liefert der Untergrund noch Wärme nach. */
const SOIL_WARM = 1.5;
const WARMTH: Partial<Record<PrecipPhase, number>> = { snow: 0, sleet: 1, rain: 2 };

/** Zusammenhängende Froststunden bis jetzt aus Stundenhöchstwerten; eine Lücke oder alte Daten beenden die Aussage. */
export function frostHours(rows: { t: number; max: number }[], now: number): number | null {
  const sorted = rows.filter(r => Number.isFinite(r.t) && Number.isFinite(r.max) && r.t <= now).sort((a, b) => b.t - a.t);
  const newest = sorted[0];
  if (!newest || now - newest.t > 2 * HOUR) return null;
  let start: number | null = null, previous = newest.t + HOUR;
  for (const row of sorted) {
    if (row.max > 0 || previous - row.t > 1.5 * HOUR) break;
    start = previous = row.t;
  }
  return start === null ? 0 : Math.round((now - start) / HOUR * 10) / 10;
}

/** 5-cm-Bodentemperatur aus der letzten Zeile mit Wert einer MeteoSchweiz-Stationsdatei (Zeit in UTC). */
export function parseSoil(csv: string, place: { lat: number; lon: number }): SoilReading | null {
  const lines = csv.trim().split(/\r?\n/);
  const header = lines[0]?.split(';') ?? [];
  const timeAt = header.indexOf('reference_timestamp'), soilAt = header.indexOf('tso005s0');
  if (timeAt < 0 || soilAt < 0) return null;
  for (let i = lines.length - 1; i > 0; i--) {
    const cells = lines[i]?.split(';') ?? [];
    const raw = cells[soilAt], stamp = cells[timeAt]?.match(/^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})$/);
    if (!raw || !stamp) continue;
    const value = Number(raw), t = Date.UTC(Number(stamp[3]), Number(stamp[2]) - 1, Number(stamp[1]), Number(stamp[4]), Number(stamp[5]));
    if (Number.isFinite(value) && Number.isFinite(t)) return { ...place, value, t };
  }
  return null;
}

/**
 * Gemessene Temperatursäule am Ort: nächste frische Tieflandstation als Boden, Stationen ab 650 m und Modellschichten
 * (nur wo keine Station misst) für die wärmste Schicht bis 1800 m. Ohne Bodenstation keine Aussage.
 */
export function temperatureColumn(input: { lat: number; lon: number; now: number; stations: LayerStation[]; model: ModelLayer[] | null }) {
  const near = input.stations
    .filter(s => input.now - s.t >= 0 && input.now - s.t <= 30 * MINUTE && s.altitude <= 1800)
    .map(station => ({ station, distance: distanceKm(input.lat, input.lon, station) }))
    .filter(entry => entry.distance <= (entry.station.altitude >= 650 ? 45 : 20))
    .sort((a, b) => a.distance - b.distance);
  const lowland = near.filter(entry => entry.station.altitude < 650);
  const base = lowland.find(entry => typeof entry.station.temperature === 'number')?.station;
  const ground = base?.temperature;
  if (!base || typeof ground !== 'number') return null;

  const levels = near.flatMap(entry => entry.station.altitude >= 650 && typeof entry.station.temperature === 'number' ? [{ altitude: entry.station.altitude, temperature: entry.station.temperature }] : []);
  const measured = levels.map(level => level.altitude);
  for (const layer of input.model ?? []) {
    if (typeof layer.temperature === 'number' && layer.altitude >= 600 && layer.altitude <= 1800 && measured.every(altitude => Math.abs(altitude - layer.altitude) > 250)) levels.push({ altitude: layer.altitude, temperature: layer.temperature });
  }
  return { lowland, ground, humidity: Number.isFinite(base.humidity) ? base.humidity : null, altitude: base.altitude, levels, warm: levels.length ? Math.max(...levels.map(level => level.temperature)) : null };
}

/**
 * Messung vor Modell. Ohne Bodenstation in der Nähe bleibt die Radarphase.
 * Warme Schicht in der Höhe schliesst Schnee aus; trifft der Regen auf Frost am Boden, entscheidet die Vorgeschichte
 * (Froststunden, 5-cm-Boden), ob es gefrierender Regen ist oder nur «Glatteis lokal möglich» (ice).
 */
export function groundPhase(input: { phase: PrecipPhase; lat: number; lon: number; now: number; stations: LayerStation[]; model: ModelLayer[] | null; soil: SoilReading | null }): GroundPhase {
  const keep = { phase: input.phase, ice: false };
  if (input.phase === 'dry') return keep;
  const column = temperatureColumn(input);
  if (!column) return keep;
  const { lowland, ground, warm } = column;
  const byGround: PrecipPhase = ground <= SNOW_MAX ? 'snow' : ground <= SLEET_MAX ? 'sleet' : 'rain';

  // Vollständig geschmolzen (warme Schicht) oder vom Radar als gefrierender Regen erkannt: am Boden Regen, bei Frost Glatteis.
  if ((warm !== null && warm >= MELT_FULLY) || input.phase === 'freezing-rain') {
    if (ground > (input.phase === 'freezing-rain' ? SNOW_MAX : 0)) return { phase: 'rain', ice: false };
    const history = lowland.find(entry => typeof entry.station.frostHours === 'number')?.station.frostHours;
    const soil = input.soil && input.now - input.soil.t >= 0 && input.now - input.soil.t <= 90 * MINUTE && distanceKm(input.lat, input.lon, input.soil) <= 20 ? input.soil.value : null;
    const frozen = soil !== null && soil <= 0 ? true
      : soil !== null && soil >= SOIL_WARM ? false
      : typeof history === 'number' ? history >= FROST_HOURS
      // Ohne Vorgeschichte bleibt nur eine Radar-Erkennung bestehen.
      : input.phase === 'freezing-rain';
    return frozen ? { phase: 'freezing-rain', ice: false } : { phase: 'rain', ice: true };
  }
  if (warm !== null && warm >= MELT_PARTLY) return { phase: ground <= SLEET_MAX ? 'sleet' : 'rain', ice: false };
  // Kalte Säule: der Boden entscheidet. Ohne Höhenangabe darf die Bodentemperatur die Radarphase nur wärmer machen.
  if (warm === null && (WARMTH[byGround] ?? 0) < (WARMTH[input.phase] ?? 0)) return keep;
  return { phase: byGround, ice: false };
}
