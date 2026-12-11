import { createFileRoute } from "@tanstack/react-router";

// Keep the retired external address inert for older cron deployments.
const retired = () =>
  new Response("This forecast import has been retired", { status: 410 });

export const Route = createFileRoute("/api/public/arome/ingest-trigger")({
  staticData: { sitemap: false },
  server: {
    handlers: { GET: retired, POST: retired, OPTIONS: retired },
  },
});