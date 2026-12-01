/** Verarbeitung eines Meteobridge-Messpakets (rein, getestet); gleiche Regeln wie der bisherige Empfang im Weather Hub. */

export interface RawValues {
  temp: number | null; dewpt: number | null; hum: number | null; press: number | null;
  rain_rate: number | null; rain_day: number | null;
  wind: number | null; gust: number | null; gust_day: number | null; dir: number | null;
}

export interface StationCurrent {
  rain_daily: number | null;
  wind_gust_daily: number | null;
  measured_at: string | null;
}

export interface ReadingValues {
  temperature: number | null; dew_point: number | null; humidity: number | null; pressure: number | null;
  rain_rate: number | null; rain_inc: number | null;
  wind_speed: number | null; wind_gust: number | null; wind_dir: number | null;
}

export const RAW_KEYS = ["temp", "dewpt", "hum", "press", "rain_rate", "rain_day", "wind", "gust", "gust_day", "dir"] as const;
const BUCKET_MS = 10 * 60 * 1000;

/** Leere Felder, «---» und nicht aufgelöste Platzhalter wie `[th0temp-act]` sind kein Messwert. */
export function parseNum(value: string | null | undefined): number | null {
  if (value == null || value.trim() === "" || value === "---") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function hasAnyValue(values: RawValues): boolean {
  return RAW_KEYS.some((key) => values[key] !== null);
}

export function zurichDay(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export interface IngestPlan {
  /** Spalten der Station, die sich ändern. */
  update: Record<string, string | number | null>;
  /** Regenzuwachs seit dem letzten Paket; null, wenn die Station keine Tagessumme meldet. */
  rainInc: number | null;
  /** Beginn des 10-Minuten-Fensters, in dem das Paket landet. */
  bucketIso: string;
}

export function planIngest(prev: StationCurrent, values: RawValues, now: Date): IngestPlan {
  const sameDay = prev.measured_at ? zurichDay(new Date(prev.measured_at)) === zurichDay(now) : false;

  let gustDaily = prev.wind_gust_daily;
  const touchesGust = values.gust_day !== null || values.gust !== null;
  if (values.gust_day !== null) gustDaily = values.gust_day;
  else if (values.gust !== null) gustDaily = !sameDay || gustDaily === null ? values.gust : Math.max(gustDaily, values.gust);

  let rainInc: number | null = null;
  if (values.rain_day !== null) {
    // Die Tagessumme beginnt um Mitternacht neu; ein Rücksprung am selben Tag zählt nie negativ.
    if (!sameDay) rainInc = values.rain_day;
    else if (prev.rain_daily !== null) rainInc = Math.max(0, values.rain_day - prev.rain_daily);
    else rainInc = 0;
  }

  const update: Record<string, string | number | null> = { measured_at: now.toISOString() };
  if (values.temp !== null) update["temperature"] = values.temp;
  if (values.dewpt !== null) update["dew_point"] = values.dewpt;
  if (values.hum !== null) update["humidity"] = values.hum;
  if (values.press !== null) update["pressure"] = values.press;
  if (values.rain_rate !== null) update["rain_rate"] = values.rain_rate;
  if (values.rain_day !== null) update["rain_daily"] = values.rain_day;
  if (values.wind !== null) update["wind_speed"] = values.wind;
  if (values.gust !== null) update["wind_gust"] = values.gust;
  if (touchesGust) update["wind_gust_daily"] = gustDaily;
  if (values.dir !== null) update["wind_dir"] = values.dir;

  return { update, rainInc, bucketIso: new Date(Math.floor(now.getTime() / BUCKET_MS) * BUCKET_MS).toISOString() };
}

/** Mehrere Pakete im selben 10-Minuten-Fenster: neue Werte ersetzen, fehlende bleiben, Regen summiert sich. */
export function mergeReading(existing: ReadingValues | null, values: RawValues, rainInc: number | null): ReadingValues {
  return {
    temperature: values.temp ?? existing?.temperature ?? null,
    dew_point: values.dewpt ?? existing?.dew_point ?? null,
    humidity: values.hum ?? existing?.humidity ?? null,
    pressure: values.press ?? existing?.pressure ?? null,
    rain_rate: values.rain_rate ?? existing?.rain_rate ?? null,
    rain_inc: rainInc === null ? existing?.rain_inc ?? null : (existing?.rain_inc ?? 0) + rainInc,
    wind_speed: values.wind ?? existing?.wind_speed ?? null,
    wind_gust: values.gust ?? existing?.wind_gust ?? null,
    wind_dir: values.dir ?? existing?.wind_dir ?? null,
  };
}

/** Sendeadresse für die Meteobridge; die Platzhalter in eckigen Klammern füllt das Gerät selbst. */
export function pushLink(origin: string, token: string): string {
  return `${origin}/api/public/meteobridge?token=${token}` +
    "&temp=[th0temp-act]&dewpt=[th0dew-act]&hum=[th0hum-act]&press=[thb0seapress-act]" +
    "&rain_rate=[rain0rate-act]&rain_day=[rain0total-daysum]" +
    "&wind=[wind0wind-act]&gust=[wind0wind-max10]&gust_day=[wind0gust-dmax]&dir=[wind0dir-act]";
}
