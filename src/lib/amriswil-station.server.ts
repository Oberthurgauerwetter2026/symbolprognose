/**
 * Server-only Helper: aktueller Messwert der eigenen Station Amriswil aus der eigenen Datenbank
 * (für die feste Post-Einbettung).
 */

const STATION_ID = "69a6f29c-6603-43fe-90a7-c92796183531";
const CACHE_TTL_MS = 30_000;

export type StationCurrent = {
  temperature: number | null;
  rain_rate: number | null;
  measured_at: string | null;
};

let cache: { at: number; value: StationCurrent | null } | null = null;

export async function fetchAmriswilStation(): Promise<StationCurrent | null> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.value;
  let value: StationCurrent | null = null;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.from("stations").select("temperature,rain_rate,measured_at").eq("id", STATION_ID).maybeSingle();
    if (error) throw new Error(error.message);
    if (data) value = { temperature: data.temperature, rain_rate: data.rain_rate, measured_at: data.measured_at };
  } catch (err) {
    console.warn("[amriswil-station]", err instanceof Error ? err.message : err);
  }
  cache = { at: Date.now(), value };
  return value;
}
