import { createFileRoute, redirect } from "@tanstack/react-router";

/** Alter Radar-Pfad von amriswilerwetter.ch: nach einem reinen Domainwechsel weiterhin gültig. */
export const Route = createFileRoute("/radar_oberthurgau/index.html")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: () => new Response(null, { status: 301, headers: { location: "/embed/radar" } }),
      HEAD: () => new Response(null, { status: 301, headers: { location: "/embed/radar" } }),
    },
  },
  beforeLoad: () => {
    throw redirect({ to: "/embed/radar", statusCode: 301 });
  },
});
