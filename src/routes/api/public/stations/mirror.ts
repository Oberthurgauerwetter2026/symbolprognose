import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

const When = z.string().max(40).refine((value) => Number.isFinite(Date.parse(value))).nullable();
// Ohne Inhalt: laufender Abgleich. Mit `from`: ältere Jahre ab einem festen Startpunkt nachholen.
const Body = z.object({ from: z.object({ readings: When, hourly: When, daily: When }), pages: z.number().int().min(1).max(20) }).optional();

// Zeitgesteuerter Abgleich der Stationswerte mit dem Weather Hub; nur der geplante Aufruf darf ihn auslösen.
export const Route = createFileRoute("/api/public/stations/mirror")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;
        try {
          const { mirrorStations } = await import("@/lib/station-mirror.server");
          const raw: unknown = await request.json().catch(() => ({}));
          const body = Body.safeParse(raw && typeof raw === "object" && "from" in raw ? raw : undefined);
          if (!body.success) return Response.json({ ok: false, error: "invalid body" }, { status: 400 });
          return Response.json({ ok: true, ...(await mirrorStations(body.data)) });
        } catch (error) {
          console.error("[station-mirror]", error instanceof Error ? error.message : error);
          return Response.json({ ok: false }, { status: 502 });
        }
      },
    },
  },
});
