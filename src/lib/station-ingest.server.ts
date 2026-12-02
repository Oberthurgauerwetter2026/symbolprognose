/** Schreibt ein Meteobridge-Messpaket in die Station (aktueller Wert) und in das 10-Minuten-Fenster. */
import { hasAnyValue, mergeReading, planIngest, type RawValues } from "./station-ingest";
import { cleanRaw } from "./station-plausibility";

export type IngestResult = { status: 200 | 401 | 403 | 500; text: string };
const READING_COLUMNS = "temperature,dew_point,humidity,pressure,rain_rate,rain_inc,wind_speed,wind_gust,wind_dir";

export async function ingestByToken(token: string, sent: RawValues): Promise<IngestResult> {
  // Sensorfehler (z. B. Zählerüberlauf) gelten als nicht gesendet und überschreiben nichts.
  const { values, dropped } = cleanRaw(sent);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: station, error } = await supabaseAdmin
    .from("stations")
    .select("id,push_enabled,rain_daily,wind_gust_daily,measured_at")
    .eq("push_token", token)
    .maybeSingle();
  if (error) return { status: 500, text: "server error" };
  if (!station) return { status: 401, text: "invalid token" };
  if (!station.push_enabled) return { status: 403, text: "push disabled" };
  if (dropped.length) console.warn("[meteobridge] unplausible Werte verworfen", station.id, dropped.join(","));
  if (!hasAnyValue(values)) return { status: 200, text: "no weather values" };

  const plan = planIngest(station, values, new Date());
  const updated = await supabaseAdmin.from("stations").update(plan.update as never).eq("id", station.id);
  if (updated.error) { console.error("[meteobridge] station", station.id, updated.error.message); return { status: 500, text: "ingest failed" }; }

  const existing = await supabaseAdmin.from("readings").select(READING_COLUMNS).eq("station_id", station.id).eq("measured_at", plan.bucketIso).maybeSingle();
  if (existing.error) { console.error("[meteobridge] lookup", station.id, existing.error.message); return { status: 500, text: "ingest failed" }; }

  const saved = await supabaseAdmin.from("readings").upsert(
    { station_id: station.id, measured_at: plan.bucketIso, ...mergeReading(existing.data, values, plan.rainInc) },
    { onConflict: "station_id,measured_at" },
  );
  if (saved.error) { console.error("[meteobridge] reading", station.id, saved.error.message); return { status: 500, text: "ingest failed" }; }
  return { status: 200, text: "ok" };
}
