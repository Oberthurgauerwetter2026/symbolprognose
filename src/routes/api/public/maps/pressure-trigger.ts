import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Taktgeber der Bodendruckkarte: der verwaltete Zeitplan ruft diese Adresse auf,
// weil GitHubs eigener Zeitplan Läufe verspätet oder gar nicht startet.
export const Route = createFileRoute("/api/public/maps/pressure-trigger")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { dispatchPressureMap } = await import("@/lib/pressure-map-dispatch.server");
        const result = await dispatchPressureMap();
        if (!result.ok) console.error(`[pressure-trigger] ${result.error}`);
        return Response.json(result, { status: result.ok ? (result.dispatched ? 202 : 200) : 502 });
      },
    },
  },
});
