import { createFileRoute } from "@tanstack/react-router";

// Zeitgesteuerte Pflege der Stationswerte (MeteoSchweiz direkt, Stunden- und Tageswerte); nur der geplante Aufruf darf sie auslösen.
export const Route = createFileRoute("/api/public/stations/refresh")({
  staticData: { sitemap: false },
  server: { handlers: { POST: async ({ request }) => (await import("@/lib/station-refresh.server")).handleStationRefresh(request) } },
});
