import { createFileRoute } from "@tanstack/react-router";

// Öffentliche Temperatur- und Taupunktreihen der eigenen Stationen (letzte 8 h) für den Radar-Datenlauf.
// Dieselben Werte stehen in den öffentlichen Stationsgrafiken; die Stationsliste und das Zeitfenster sind fest.
export const Route = createFileRoute("/api/public/stations/recent")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async () => {
        try {
          const { loadRecentOwn } = await import("@/lib/own-stations.server");
          return Response.json({ stations: await loadRecentOwn(Date.now()) }, { headers: { "cache-control": "public, max-age=120" } });
        } catch (error) {
          console.error("[stations-recent]", error instanceof Error ? error.message : error);
          return Response.json({ stations: {} }, { status: 502, headers: { "cache-control": "no-store" } });
        }
      },
    },
  },
});
