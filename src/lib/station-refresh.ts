/** Direkter Bezug der MeteoSchweiz-Stationen und Zeitfenster der Stunden-/Tageswerte (rein, getestet). */
import { zurichDay } from "./rain-overrides";

/** Feste Kennungen der beiden MeteoSchweiz-Stationen in der eigenen Datenbank und ihr Kürzel im Messnetz. */
export const MCH_STATIONS = [
  { id: "11111111-1111-4111-8111-111111111111", code: "gut" },
  { id: "22222222-2222-4222-8222-222222222222", code: "biz" },
] as const;

export const smnUrl = (code: string) => `https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/${code}/ogd-smn_${code}_t_now.csv`;

export interface SmnReading {
  station_id: string; measured_at: string;
  temperature: number | null; dew_point: number | null; humidity: number | null; pressure: number | null;
  rain_rate: number | null; rain_inc: number | null;
  wind_speed: number | null; wind_gust: number | null; wind_dir: number | null;
}

function num(value: string | undefined): number | null {
  const text = value?.trim() ?? "";
  if (text === "" || text === "-") return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/** «03.12.2026 16:10» ist UTC. */
function stamp(value: string | undefined): number | null {
  const m = value?.trim().match(/^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})$/);
  if (!m) return null;
  const t = Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4]), Number(m[5]));
  return Number.isFinite(t) ? t : null;
}

const VALUES = ["temperature", "dew_point", "humidity", "pressure", "rain_inc", "wind_speed", "wind_gust", "wind_dir"] as const;

/**
 * 10-Minuten-Zeilen der MeteoSchweiz-Datei ab `sinceMs`, jede unter ihrem eigenen Messzeitpunkt.
 * Zeilen ohne jeden Wert und Zeitpunkte in der Zukunft entfallen; Wind wird von km/h in m/s umgerechnet.
 */
export function parseSmn(csv: string, stationId: string, sinceMs: number, nowMs: number): SmnReading[] {
  const lines = csv.trim().split(/\r?\n/).map((line) => line.split(";"));
  const head = lines[0] ?? [];
  const at = (name: string) => head.indexOf(name);
  const time = at("reference_timestamp");
  if (time < 0) return [];
  const col = { temperature: at("tre200s0"), dew_point: at("tde200s0"), humidity: at("ure200s0"), pressure: at("prestas0"), rain_inc: at("rre150z0"), wind_speed: at("fu3010z0"), wind_gust: at("fu3010z1"), wind_dir: at("dkl010z0") };
  const out: SmnReading[] = [];
  for (const cells of lines.slice(1)) {
    const t = stamp(cells[time]);
    if (t === null || t < sinceMs || t > nowMs) continue;
    const get = (key: keyof typeof col) => (col[key] >= 0 ? num(cells[col[key]]) : null);
    const wind = get("wind_speed"), gust = get("wind_gust"), rain = get("rain_inc");
    const row: SmnReading = {
      station_id: stationId, measured_at: new Date(t).toISOString(),
      temperature: get("temperature"), dew_point: get("dew_point"), humidity: get("humidity"), pressure: get("pressure"),
      rain_rate: rain === null ? null : rain * 6, rain_inc: rain,
      wind_speed: wind === null ? null : wind / 3.6, wind_gust: gust === null ? null : gust / 3.6, wind_dir: get("wind_dir"),
    };
    if (VALUES.some((key) => row[key] !== null)) out.push(row);
  }
  return out;
}

/** Schweizer Mitternacht eines Kalendertags als Zeitpunkt; gilt auch an Tagen mit Zeitumstellung. */
export function zurichMidnight(day: string): number {
  for (const offset of ["+01:00", "+02:00"]) {
    const t = Date.parse(`${day}T00:00:00${offset}`);
    if (zurichDay(t) === day && zurichDay(t - 1) !== day) return t;
  }
  throw new Error(`Kein Tagesbeginn für ${day}`);
}

/**
 * Ab wann Stunden- und Tageswerte neu gerechnet werden: immer ab einer vollen Stunde bzw. ab Schweizer
 * Mitternacht des Vortags, damit nie eine angeschnittene Stunde oder ein halber Tag einen vollständigen Wert ersetzt.
 */
export function aggregateSince(nowMs: number): { hourly: string; daily: string } {
  const hour = Math.floor(nowMs / 3_600_000) * 3_600_000 - 3 * 3_600_000;
  return { hourly: new Date(hour).toISOString(), daily: new Date(zurichMidnight(zurichDay(nowMs - 86_400_000))).toISOString() };
}
