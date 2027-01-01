import { createFileRoute } from "@tanstack/react-router";
import { isSatelliteFramePath } from "@/lib/satellite-cache";
import { fetchSatelliteObject } from "@/lib/satellite-cache.server";

/** Öffentliche Ausgabe der vorgeladenen Satellitenbilder (nur satellite/*.webp). */
export const Route = createFileRoute("/api/public/satellite/frame")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async ({ request }) => {
        const path = new URL(request.url).searchParams.get("path") ?? "";
        if (!isSatelliteFramePath(path)) return new Response("invalid path", { status: 400 });
        const res = await fetchSatelliteObject(path, 21_600);
        if (!res) {
          return new Response("Satellite frame unavailable", {
            status: 404,
            headers: { "Cache-Control": "no-store" },
          });
        }
        // Ein Zeitschritt ändert sich nie; der Browser darf ihn behalten.
        return new Response(res.body, {
          headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=21600, immutable" },
        });
      },
    },
  },
});
