/**
 * Klimamonitor, Regionsübersicht: Bilanz jeder Station und die mittlere Station (Median) der Region.
 * Rein und getestet. Nur Stationen mit ausreichender Abdeckung zählen; unter REGION_MIN_STATIONS
 * bleibt die Region ohne Einordnung, weil ein oder zwei Standorte keine Region vertreten.
 */
import { climateDeviation, rateRain, rateTemperature, type ClimateAssessment } from './climate-appearance';
import type { ClimateReport } from './climate-monitor';

export const REGION_MIN_STATIONS = 3;
export interface StationBalance { id: string; name: string; lat: number; lon: number; meanTemp: number | null; tempDev: number | null; rainSum: number | null; rainRatio: number | null; temperature: ClimateAssessment; rain: ClimateAssessment }
export interface RegionBalance { tempDev: number | null; tempStations: number; rainRatio: number | null; rainStations: number; temperature: ClimateAssessment; rain: ClimateAssessment }

export function stationBalance(def: { id: string; name: string; lat: number; lon: number }, r: ClimateReport): StationBalance {
  const d = climateDeviation(r);
  return { id: def.id, name: def.name, lat: def.lat, lon: def.lon, meanTemp: r.meanTemp?.value ?? null, tempDev: d.tempDev, rainSum: r.rainSum?.value ?? null, rainRatio: d.rainRatio, temperature: rateTemperature(d.tempDev), rain: rateRain(d.rainRatio) };
}

/** Median: ein einzelner abweichender Sensor verschiebt die Regionsbilanz nicht. */
export function median(values: number[]): number | null {
  const v = [...values].sort((a, b) => a - b), mid = v.length >> 1;
  const hi = v[mid], lo = v[mid - 1];
  if (hi === undefined) return null;
  return v.length % 2 || lo === undefined ? hi : (lo + hi) / 2;
}

export function regionBalance(stations: StationBalance[]): RegionBalance {
  const temps = stations.flatMap(s => s.tempDev === null ? [] : [s.tempDev]), rains = stations.flatMap(s => s.rainRatio === null ? [] : [s.rainRatio]);
  const tempDev = temps.length >= REGION_MIN_STATIONS ? median(temps) : null, rainRatio = rains.length >= REGION_MIN_STATIONS ? median(rains) : null;
  return { tempDev, tempStations: temps.length, rainRatio, rainStations: rains.length, temperature: rateTemperature(tempDev), rain: rateRain(rainRatio) };
}

const de = (v: number, digits: number) => { const f = Math.abs(v).toFixed(digits); return `${v < 0 && Number(f) !== 0 ? '−' : ''}${f.replace('.', ',')}`; };
/**
 * Ein Satz zum Wetterjahr der Region aus dem Median der Stationen, mit denselben Schwellen wie die Einordnung.
 * Ohne bewertbare Region (zu wenige Stationen) gibt es keinen Satz.
 */
export function regionSummary(region: RegionBalance, year: number, running: boolean): string | null {
  const d = region.tempDev, q = region.rainRatio;
  if (d === null && q === null) return null;
  const temp = d === null ? null : `${d >= 1.5 ? 'deutlich wärmer als' : d >= 0.5 ? 'wärmer als' : d <= -1.5 ? 'deutlich kälter als' : d <= -0.5 ? 'kälter als' : 'etwa so warm wie'} im langjährigen Schnitt (${Number(Math.abs(d).toFixed(1)) === 0 ? '±0' : `${d > 0 ? '+' : ''}${de(d, 1)}`} °C)`;
  const rain = q === null ? null : `${q >= 1.15 ? 'nasser als üblich' : q <= 0.85 ? 'trockener als üblich' : 'beim Niederschlag im üblichen Bereich'} (${de(q * 100, 0)} % der üblichen Menge)`;
  const lead = running ? `Das Jahr ${year} ist im Oberthurgau bisher` : `Das Jahr ${year} war im Oberthurgau`;
  return `${lead} ${[temp, rain].filter(Boolean).join(' und ')}.`;
}
