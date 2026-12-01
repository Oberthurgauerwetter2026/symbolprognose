/** Redaktion: Regen-Tagessummen korrigieren. Schreibt nur Zeilen mit Herkunft «editor»; der laufende Abgleich lässt sie stehen. */
import { HUB_KEY, HUB_URL } from "./own-stations.server";
import { checkCorrection } from "./rain-overrides";
import { zurichDay } from "./station-extremes";
import { SERIES_STATIONS } from "./station-series.server";

export interface RainCorrection { stationId: string; station: string; day: string; value: number; origin: "hub" | "editor"; updatedAt: string }
export interface RainDay { stationId: string; day: string; measured: number | null; correction: { value: number; origin: "hub" | "editor" } | null }
export interface RainCorrections { stations: { id: string; name: string }[]; list: RainCorrection[]; day: RainDay | null }

const origin = (value: string): "hub" | "editor" => (value === "editor" ? "editor" : "hub");
const known = (stationId: string) => SERIES_STATIONS.some((s) => s.id === stationId);
const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

/** Gemessene Tagessumme, wie sie die Webseite zeigt (Quelle: Weather Hub); ohne Antwort unbekannt. */
async function measuredRain(stationId: string, day: string): Promise<number | null> {
  try {
    const res = await fetch(`${HUB_URL}/rest/v1/readings_daily?select=rain_sum&station_id=eq.${stationId}&day=eq.${day}&limit=1`, { headers: { apikey: HUB_KEY, accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const rows = await res.json() as { rain_sum: number | string | null }[];
    const value = rows[0]?.rain_sum;
    return value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value);
  } catch { return null; }
}

export async function loadRainCorrections(stationId?: string, day?: string): Promise<RainCorrections> {
  const sb = await admin();
  const { data, error } = await sb.from("rain_daily_overrides").select("station_id,day,rain_sum,origin,updated_at").order("day", { ascending: false }).limit(60);
  if (error) throw new Error("Die Korrekturen konnten nicht geladen werden.");
  const name = (id: string) => SERIES_STATIONS.find((s) => s.id === id)?.name ?? "Station";
  const list = (data ?? []).filter((row) => known(row.station_id)).map((row) => ({ stationId: row.station_id, station: name(row.station_id), day: String(row.day).slice(0, 10), value: row.rain_sum, origin: origin(row.origin), updatedAt: row.updated_at }));
  let info: RainDay | null = null;
  if (stationId && day && known(stationId)) {
    const [measured, current] = await Promise.all([
      measuredRain(stationId, day),
      sb.from("rain_daily_overrides").select("rain_sum,origin").eq("station_id", stationId).eq("day", day).maybeSingle(),
    ]);
    if (current.error) throw new Error("Die Korrektur konnte nicht geladen werden.");
    info = { stationId, day, measured, correction: current.data ? { value: current.data.rain_sum, origin: origin(current.data.origin) } : null };
  }
  return { stations: SERIES_STATIONS.map((s) => ({ id: s.id, name: s.name })), list, day: info };
}

export async function saveRainCorrection(stationId: string, day: string, value: number): Promise<{ value: number }> {
  if (!known(stationId)) throw new Error("Unbekannte Station.");
  const checked = checkCorrection(day, value, zurichDay(Date.now()));
  if (!checked.ok) throw new Error(checked.error);
  const sb = await admin();
  const { error } = await sb.from("rain_daily_overrides").upsert({ station_id: stationId, day, rain_sum: checked.value, origin: "editor", updated_at: new Date().toISOString() }, { onConflict: "station_id,day" });
  if (error) throw new Error("Die Korrektur konnte nicht gespeichert werden.");
  return { value: checked.value };
}

/** Entfernt nur eine Korrektur aus der Redaktion; eine aus dem Weather Hub übernommene bleibt, solange sie dort besteht. */
export async function removeRainCorrection(stationId: string, day: string): Promise<void> {
  const sb = await admin();
  const { error } = await sb.from("rain_daily_overrides").delete().eq("station_id", stationId).eq("day", day).eq("origin", "editor");
  if (error) throw new Error("Die Korrektur konnte nicht entfernt werden.");
}
