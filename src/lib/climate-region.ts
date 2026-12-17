/**
 * Klimamonitor, Regionsübersicht: Bilanz jeder Station und der Median der Region.
 * Rein und getestet. Nur Stationen mit ausreichender Abdeckung zählen; unter REGION_MIN_STATIONS
 * bleibt die Region ohne Einordnung, weil ein oder zwei Standorte keine Region vertreten.
 */
import { climateDeviation, rateRain, rateTemperature, type ClimateAssessment } from './climate-appearance';
import { CLIMATE_MAX_MISSING_SHARE, type ClimateMonth, type ClimateReport } from './climate-monitor';

export const REGION_MIN_STATIONS = 3;
export interface StationBalance {
  id: string; name: string; lat: number; lon: number;
  meanTemp: number | null; tempNorm: number | null; tempDev: number | null;
  rainSum: number | null; rainNorm: number | null; rainRatio: number | null;
  temperature: ClimateAssessment; rain: ClimateAssessment;
}
export interface RegionBalance {
  tempDev: number | null; tempStations: number; meanTemp: number | null; tempNorm: number | null;
  rainRatio: number | null; rainStations: number; rainSum: number | null; rainNorm: number | null;
  temperature: ClimateAssessment; rain: ClimateAssessment;
}

export function stationBalance(def: { id: string; name: string; lat: number; lon: number }, r: ClimateReport): StationBalance {
  const d = climateDeviation(r);
  return {
    id: def.id, name: def.name, lat: def.lat, lon: def.lon,
    meanTemp: r.meanTemp?.value ?? null, tempNorm: r.meanTemp?.norm ?? null, tempDev: d.tempDev,
    rainSum: r.rainSum?.value ?? null, rainNorm: r.rainSum?.norm ?? null, rainRatio: d.rainRatio,
    temperature: rateTemperature(d.tempDev), rain: rateRain(d.rainRatio),
  };
}

/** Erwartete Kalendertage eines Monats bis zum letzten abgeschlossenen Tag; zukünftige Monate haben null. */
export function monthExpectedDays(year: number, month: number, lastDay: string): number {
  if (!Number.isInteger(month) || month < 0 || month > 11) return 0;
  const start = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const end = new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);
  if (lastDay < start) return 0;
  return lastDay >= end ? new Date(Date.UTC(year, month + 1, 0)).getUTCDate() : Number(lastDay.slice(8, 10));
}

/** Monatsbilanz einer Station mit derselben 95-%-Vollständigkeitshürde wie die Jahresbilanz. */
export function stationMonthBalance(def: { id: string; name: string; lat: number; lon: number }, r: ClimateReport, month: number, lastDay: string): StationBalance {
  const m = r.months.find(x => x.month === month);
  const expected = monthExpectedDays(r.year, month, lastDay);
  const enough = (days: number) => expected > 0 && days >= expected * (1 - CLIMATE_MAX_MISSING_SHARE);
  const tempDev = m && enough(m.tempDays) && m.tavg !== null && m.tavgNorm !== null ? m.tavg - m.tavgNorm : null;
  const rainRatio = m && enough(m.rainDays) && m.rain !== null && m.rainNorm !== null && m.rainNorm > 0 ? m.rain / m.rainNorm : null;
  return {
    id: def.id, name: def.name, lat: def.lat, lon: def.lon,
    meanTemp: m?.tavg ?? null, tempNorm: m?.tavgNorm ?? null, tempDev,
    rainSum: m?.rain ?? null, rainNorm: m?.rainNorm ?? null, rainRatio,
    temperature: rateTemperature(tempDev), rain: rateRain(rainRatio),
  };
}

/** Median: ein einzelner abweichender Sensor verschiebt die Regionsbilanz nicht. */
export function median(values: number[]): number | null {
  const v = [...values].sort((a, b) => a - b), mid = v.length >> 1;
  const hi = v[mid], lo = v[mid - 1];
  if (hi === undefined) return null;
  return v.length % 2 || lo === undefined ? hi : (lo + hi) / 2;
}

const regionMedian = (stations: StationBalance[], value: (s: StationBalance) => number | null) => {
  const values = stations.flatMap(s => { const v = value(s); return v === null ? [] : [v]; });
  return values.length >= REGION_MIN_STATIONS ? median(values) : null;
};

export function regionBalance(stations: StationBalance[]): RegionBalance {
  const tempValid = stations.filter(s => s.tempDev !== null), rainValid = stations.filter(s => s.rainRatio !== null);
  const temps = tempValid.flatMap(s => s.tempDev === null ? [] : [s.tempDev]), rains = rainValid.flatMap(s => s.rainRatio === null ? [] : [s.rainRatio]);
  const tempDev = temps.length >= REGION_MIN_STATIONS ? median(temps) : null, rainRatio = rains.length >= REGION_MIN_STATIONS ? median(rains) : null;
  return {
    tempDev, tempStations: temps.length,
    meanTemp: tempDev === null ? null : regionMedian(tempValid, s => s.meanTemp),
    tempNorm: tempDev === null ? null : regionMedian(tempValid, s => s.tempNorm),
    rainRatio, rainStations: rains.length,
    rainSum: rainRatio === null ? null : regionMedian(rainValid, s => s.rainSum),
    rainNorm: rainRatio === null ? null : regionMedian(rainValid, s => s.rainNorm),
    temperature: rateTemperature(tempDev), rain: rateRain(rainRatio),
  };
}

const de = (v: number, digits: number) => { const f = Math.abs(v).toFixed(digits); return `${v < 0 && Number(f) !== 0 ? '−' : ''}${f.replace('.', ',')}`; };
/** Ein Satz zur Region aus dem Median der Stationen, mit denselben Schwellen wie die Einordnung. */
function summary(region: RegionBalance, lead: string): string | null {
  const d = region.tempDev, q = region.rainRatio;
  if (d === null && q === null) return null;
  const temp = d === null ? null : `${d >= 1.5 ? 'deutlich wärmer als' : d >= 0.5 ? 'wärmer als' : d <= -1.5 ? 'deutlich kälter als' : d <= -0.5 ? 'kälter als' : 'etwa so warm wie'} im langjährigen Schnitt (${Number(Math.abs(d).toFixed(1)) === 0 ? '±0' : `${d > 0 ? '+' : ''}${de(d, 1)}`} °C)`;
  const rain = q === null ? null : `${q >= 1.15 ? 'nasser als üblich' : q <= 0.85 ? 'trockener als üblich' : 'beim Niederschlag im üblichen Bereich'} (${de(q * 100, 0)} % der üblichen Menge)`;
  return `${lead} ${[temp, rain].filter(Boolean).join(' und ')}.`;
}

export function regionSummary(region: RegionBalance, year: number, running: boolean): string | null {
  return summary(region, running ? `Das Jahr ${year} ist im Oberthurgau bisher` : `Das Jahr ${year} war im Oberthurgau`);
}

const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export function regionMonthSummary(region: RegionBalance, year: number, month: number): string | null {
  const name = MONTH_NAMES[month];
  return name ? summary(region, `Der ${name} ${year} war im Oberthurgau`) : null;
}
