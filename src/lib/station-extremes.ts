/** Tages-Extremwerte der regionalen Stationen (rein, getestet). */
export type ExtremeStat = "min" | "max" | "current" | "gust" | "rain" | "wind" | "rainRate";
export interface StationExtreme { id: string; name: string; lat: number; lon: number; min: number | null; max: number | null; current?: number | null; gust?: number | null; rain?: number | null;
  /** Aktueller Wind in km/h (Böe, sonst Mittelwind), Herkunftsrichtung in Grad, Regenrate in mm/h. */
  wind?: number | null; windDir?: number | null; rainRate?: number | null;
  /** Zeitpunkt der jüngsten gültigen Messung und Betreiber, für das Infofenster der Karte. */
  measuredAt?: string | null; source?: "own" | "meteoswiss" }

type ExtremeStation = Pick<StationExtreme, "id" | "name" | "lat" | "lon">;
export interface ExtremeDailyReading { station_id: string; temp_min: number | null; temp_max: number | null; wind_max_gust?: number | null; rain_sum?: number | null }
export interface StationLiveReading { station_id: string; measured_at: string; temperature: number | null; wind_speed?: number | null; wind_gust?: number | null; wind_dir?: number | null; rain_rate?: number | null }

export const STATION_STAT_LABELS: Record<ExtremeStat, string> = {
  min: "Tiefsttemperatur heute", max: "Höchsttemperatur heute", current: "Aktuelle Temperaturen",
  gust: "Stärkste Windböen heute", rain: "Gesamtniederschlag heute",
  wind: "Wind aktuell", rainRate: "Niederschlag aktuell",
};
export function formatStationValue(value: number, stat: ExtremeStat): string {
  return stat === "gust" || stat === "wind" ? `${Math.round(value)} km/h` : stat === "rainRate" ? `${value.toFixed(1)} mm/h` : stat === "rain" ? `${value.toFixed(1)} mm` : `${value.toFixed(1)}°`;
}

/** Dieselben Kennungen und Koordinaten wie im Weather Hub; nur für die Ticker-Extremwertkarten. */
export const EXTREME_REFERENCE_STATIONS: ExtremeStation[] = [
  { id: "22222222-2222-4222-8222-222222222222", name: "Sitterdorf-Bischofszell", lat: 47.5104, lon: 9.2607 },
  { id: "11111111-1111-4111-8111-111111111111", name: "Güttingen", lat: 47.6019, lon: 9.2789 },
];

export function stationExtremes(stations: ExtremeStation[], readings: ExtremeDailyReading[]): StationExtreme[] {
  const byId = new Map(readings.map((row) => [row.station_id, row]));
  return stations.map((station) => ({
    ...station,
    min: byId.get(station.id)?.temp_min ?? null,
    max: byId.get(station.id)?.temp_max ?? null,
  }));
}

/** Tageswerte sind keine Livewerte; fehlende Messungen bleiben fehlend. Böenquelle: m/s. */
export function stationReadings(stations: ExtremeStation[], daily: ExtremeDailyReading[], live: StationLiveReading[], now: number): StationExtreme[] {
  const byId = new Map(daily.map((r) => [r.station_id, r]));
  const latest = new Map<string, StationLiveReading>();
  for (const row of live) {
    const previous = latest.get(row.station_id);
    if (!previous || Date.parse(row.measured_at) > Date.parse(previous.measured_at)) latest.set(row.station_id, row);
  }
  const valid = (v: number | null | undefined) => typeof v === "number" && Number.isFinite(v) ? v : null;
  return stationExtremes(stations, daily).map((station) => {
    const row = byId.get(station.id), measurement = latest.get(station.id);
    const age = measurement ? now - Date.parse(measurement.measured_at) : Infinity;
    const gust = valid(row?.wind_max_gust), rain = valid(row?.rain_sum);
    const fresh = age >= 0 && age <= 30 * 60_000;
    // Wie die Live-Karte im Weather Hub: aktuelle Böe, sonst Mittelwind (Quelle m/s).
    const wind = fresh ? valid(measurement?.wind_gust) ?? valid(measurement?.wind_speed) : null;
    const rate = fresh ? valid(measurement?.rain_rate) : null;
    return { ...station, measuredAt: fresh ? measurement?.measured_at ?? null : null,
      source: EXTREME_REFERENCE_STATIONS.some((ref) => ref.id === station.id) ? "meteoswiss" as const : "own" as const,
      current: fresh ? valid(measurement?.temperature) : null,
      wind: wind !== null && wind >= 0 ? wind * 3.6 : null, windDir: fresh ? valid(measurement?.wind_dir) : null,
      rainRate: rate !== null && rate >= 0 ? rate : null,
      gust: gust !== null && gust >= 0 ? gust * 3.6 : null, rain: rain !== null && rain >= 0 ? rain : null };
  });
}

/** Manuelle Tagessummen ersetzen den gemessenen Tagesregen; eine Station ohne Tageszeile erhält eine nur mit dem Regenwert. */
export function withRainOverrides(daily: ExtremeDailyReading[], overrides: { station_id: string; rain_sum: unknown }[]): ExtremeDailyReading[] {
  const fixed = new Map<string, number>();
  for (const o of overrides) { const v = typeof o.rain_sum === "string" && o.rain_sum !== "" ? Number(o.rain_sum) : o.rain_sum; if (typeof v === "number" && Number.isFinite(v) && v >= 0) fixed.set(o.station_id, v); }
  if (!fixed.size) return daily;
  const seen = new Set(daily.map((row) => row.station_id));
  return [
    ...daily.map((row) => fixed.has(row.station_id) ? { ...row, rain_sum: fixed.get(row.station_id) ?? null } : row),
    ...[...fixed].filter(([id]) => !seen.has(id)).map(([station_id, rain_sum]) => ({ station_id, temp_min: null, temp_max: null, rain_sum })),
  ];
}

const COMPASS = ["N", "NNO", "NO", "ONO", "O", "OSO", "SO", "SSO", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
/** Himmelsrichtung, aus der der Wind kommt. */
export const compass = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16] ?? "N";

export const zurichDay = (ms: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);

/** Stationen mit gültigem Wert, sortiert: bei Min die kälteste zuerst, bei Max die wärmste. */
export function rankExtremes(rows: StationExtreme[], stat: ExtremeStat): StationExtreme[] {
  return rows
    .filter((r) => typeof r[stat] === "number" && Number.isFinite(r[stat]))
    .sort((a, b) => (stat === "min" ? (a[stat] ?? 0) - (b[stat] ?? 0) : (b[stat] ?? 0) - (a[stat] ?? 0)));
}

/** Jüngste Messzeit aller Stationen für die Stand-Angabe; ohne frische Messung null. */
export function latestMeasuredAt(rows: StationExtreme[]): string | null {
  let best: string | null = null;
  for (const row of rows) {
    const at = row.measuredAt;
    if (at && Number.isFinite(Date.parse(at)) && (!best || Date.parse(at) > Date.parse(best))) best = at;
  }
  return best;
}
export const formatMeasuredTime = (iso: string) =>
  new Intl.DateTimeFormat("de-CH", { timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export const parseStat = (v: unknown): ExtremeStat => (v === "max" || v === "current" || v === "gust" || v === "rain" ? v : "min");
