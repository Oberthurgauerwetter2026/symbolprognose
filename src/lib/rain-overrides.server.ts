/** Regenkorrekturen der eigenen Tabelle: früher aus dem Weather Hub übernommene und die der Redaktion, je Station und Tag genau eine. */
import type { OverrideRow } from "./rain-overrides";

/** Soft-Fail: ohne Antwort der Datenbank gelten die Werte der Quelle unverändert. */
export async function storedOverrides(stationIds: string[], from: string, to: string): Promise<OverrideRow[]> {
  if (!stationIds.length) return [];
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.from("rain_daily_overrides").select("station_id,day,rain_sum")
      .in("station_id", stationIds).gte("day", from).lte("day", to).limit(1000);
    if (error) throw new Error(error.message);
    return data ?? [];
  } catch (error) {
    console.warn("[rain-overrides]", error instanceof Error ? error.message : error);
    return [];
  }
}
