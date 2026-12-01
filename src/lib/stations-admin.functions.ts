import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export interface AdminStation {
  id: string; name: string; kind: string; pushEnabled: boolean; pushToken: string;
  measuredAt: string | null; temperature: number | null; readings: number;
}

/** Redaktion: Stationen mit letztem Messwert und persönlichem Sendeschlüssel. */
export const listAdminStations = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ password: z.string().max(200) }).parse(input))
  .handler(async ({ data }): Promise<AdminStation[]> => {
    const { assertAdmin } = await import("./warnings.server");
    assertAdmin(data.password);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin.from("stations").select("id,name,kind,push_enabled,push_token,measured_at,temperature").order("kind", { ascending: false }).order("name");
    if (error) throw new Error("Die Stationen konnten nicht geladen werden.");
    const counts = await Promise.all((rows ?? []).map((row) => supabaseAdmin.from("readings").select("id", { count: "exact", head: true }).eq("station_id", row.id)));
    return (rows ?? []).map((row, i) => ({
      id: row.id, name: row.name, kind: row.kind, pushEnabled: row.push_enabled, pushToken: row.push_token,
      measuredAt: row.measured_at, temperature: row.temperature, readings: counts[i]?.count ?? 0,
    }));
  });
