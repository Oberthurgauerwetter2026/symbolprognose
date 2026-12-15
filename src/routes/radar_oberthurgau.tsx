import { createFileRoute, redirect } from "@tanstack/react-router";

/** Der Router verkürzt den historischen …/index.html-Pfad zunächst auf dieses Verzeichnis. */
export const Route = createFileRoute("/radar_oberthurgau")({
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
