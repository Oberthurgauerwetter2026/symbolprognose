import { createFileRoute } from "@tanstack/react-router";

// Frühere Adresse des Abgleichs mit dem Weather Hub. Sie führt dieselbe eigene Pflege aus wie /refresh,
// damit ein noch auf diese Adresse zeigender Zeitplan vor und nach einer Veröffentlichung weiterarbeitet.
export const Route = createFileRoute("/api/public/stations/mirror")({
  staticData: { sitemap: false },
  server: { handlers: { POST: async ({ request }) => (await import("@/lib/station-refresh.server")).handleStationRefresh(request) } },
});
