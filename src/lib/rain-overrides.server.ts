/** Regenkorrekturen aus der Redaktion dieser Webseite (eigene Tabelle); sie ergänzen die Korrekturen des Weather Hub. */
import type { OverrideRow } from "./rain-overrides";

/** Soft-Fail: ohne Antwort der Datenbank gelten die Werte der Quelle unverändert. */
export async function editorOverrides(stationIds: string[], from: string, to: string): Promise<OverrideRow[]> {
  if (!stationIds.length) return [];
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.from("rain_daily_overrides").select("station_id,day,rain_sum")
      .eq("origin", "editor").in("station_id", stationIds).gte("day", from).lte("day", to).limit(1000);
    if (error) throw new Error(error.message);
    return data ?? [];
  } catch (error) {
    console.warn("[rain-overrides]", error instanceof Error ? error.message : error);
    return [];
  }
}
