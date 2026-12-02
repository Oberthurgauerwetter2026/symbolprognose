/**
 * Plausibilitätsprüfung der Stationswerte (rein, getestet): Sensorfehler wie überlaufende Zähler
 * (21 Mio. °C) werden zu «kein Wert», der Rest der Zeile bleibt erhalten.
 */
import type { RawValues } from "./station-ingest";

type Range = readonly [number, number];
/** Grenzen weit ausserhalb des hiesigen Klimas; Wind in m/s, Regen in mm, Druck auf Meereshöhe in hPa. */
export const LIMITS = {
  temperature: [-45, 50],
  dewPoint: [-60, 40],
  humidity: [1, 100],
  pressure: [850, 1090],
  rainRate: [0, 500],
  rain10min: [0, 100],
  rainHour: [0, 200],
  rainDay: [0, 500],
  wind: [0, 75],
  direction: [-180, 360],
} as const satisfies Record<string, Range>;

export function plausible(value: unknown, [min, max]: Range): boolean {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
}

/** Spalte → Grenze und, wo vorhanden, der zugehörige Zeitpunkt, der mit dem Wert verschwindet. */
type Rules = Record<string, { range: Range; at?: string }>;
const AGGREGATE: Rules = {
  temp_avg: { range: LIMITS.temperature },
  temp_min: { range: LIMITS.temperature, at: "temp_min_at" },
  temp_max: { range: LIMITS.temperature, at: "temp_max_at" },
  dew_point_avg: { range: LIMITS.dewPoint },
  humidity_avg: { range: LIMITS.humidity },
  pressure_avg: { range: LIMITS.pressure },
  wind_avg: { range: LIMITS.wind },
  wind_max_gust: { range: LIMITS.wind, at: "wind_max_gust_at" },
  wind_dir_avg: { range: LIMITS.direction },
};
export const ROW_RULES: Record<"readings" | "hourly" | "daily", Rules> = {
  readings: {
    temperature: { range: LIMITS.temperature },
    dew_point: { range: LIMITS.dewPoint },
    humidity: { range: LIMITS.humidity },
    pressure: { range: LIMITS.pressure },
    rain_rate: { range: LIMITS.rainRate },
    rain_inc: { range: LIMITS.rain10min },
    wind_speed: { range: LIMITS.wind },
    wind_gust: { range: LIMITS.wind },
    wind_dir: { range: LIMITS.direction },
  },
  hourly: { ...AGGREGATE, rain_sum: { range: LIMITS.rainHour } },
  daily: { ...AGGREGATE, rain_sum: { range: LIMITS.rainDay } },
};

/** Leert unplausible Felder einer Tabellenzeile; `dropped` nennt sie. Fehlende Werte bleiben unberührt. */
export function cleanRow<T extends Record<string, unknown>>(row: T, table: keyof typeof ROW_RULES): { row: T; dropped: string[] } {
  const out: Record<string, unknown> = { ...row };
  const dropped: string[] = [];
  for (const [column, rule] of Object.entries(ROW_RULES[table])) {
    const value = out[column];
    if (value === null || value === undefined || plausible(value, rule.range)) continue;
    out[column] = null;
    if (rule.at && rule.at in out) out[rule.at] = null;
    dropped.push(column);
  }
  return { row: out as T, dropped };
}

const RAW_RULES: Record<keyof RawValues, Range> = {
  temp: LIMITS.temperature, dewpt: LIMITS.dewPoint, hum: LIMITS.humidity, press: LIMITS.pressure,
  rain_rate: LIMITS.rainRate, rain_day: LIMITS.rainDay,
  wind: LIMITS.wind, gust: LIMITS.wind, gust_day: LIMITS.wind, dir: LIMITS.direction,
};
/** Messpaket einer Meteobridge: unplausible Werte gelten als nicht gesendet. */
export function cleanRaw(values: RawValues): { values: RawValues; dropped: string[] } {
  const out = { ...values };
  const dropped: string[] = [];
  for (const key of Object.keys(RAW_RULES) as (keyof RawValues)[]) {
    if (out[key] === null || plausible(out[key], RAW_RULES[key])) continue;
    out[key] = null;
    dropped.push(key);
  }
  return { values: out, dropped };
}
