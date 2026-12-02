import { createFileRoute } from "@tanstack/react-router";
import { ARCHIVE_CONFIG_KEY, storedArchiveConfig } from "@/lib/front-archive-config";

/**
 * Aufbewahrungsfristen und Speicherlimit des Frontenarchivs für die tägliche Bereinigung
 * (.github/workflows/front-archive.yml). Enthält nur diese Einstellungen, nichts Vertrauliches.
 * Ein Fehler beim Lesen antwortet mit 503: die Bereinigung löscht dann nichts.
 */
export const Route = createFileRoute("/api/public/fronts/archive-config")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async () => {
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data, error } = await supabaseAdmin.from("site_content").select("content").eq("key", ARCHIVE_CONFIG_KEY).maybeSingle();
          if (error) throw error;
          return Response.json(storedArchiveConfig(data?.content), { headers: { "Cache-Control": "no-store" } });
        } catch {
          return new Response("Einstellungen momentan nicht lesbar", { status: 503, headers: { "Cache-Control": "no-store" } });
        }
      },
    },
  },
});
