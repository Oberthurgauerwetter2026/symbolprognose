import { createFileRoute, redirect } from "@tanstack/react-router";

/** Alter Prognose-Pfad von amriswilerwetter.ch: nach einem reinen Domainwechsel weiterhin gültig. */
export const Route = createFileRoute("/aussichten-frames2/")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: () => new Response(null, { status: 301, headers: { location: "/embed/aussichten" } }),
      HEAD: () => new Response(null, { status: 301, headers: { location: "/embed/aussichten" } }),
    },
  },
  beforeLoad: () => {
    throw redirect({ to: "/embed/aussichten", statusCode: 301 });
  },
});
