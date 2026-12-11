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
