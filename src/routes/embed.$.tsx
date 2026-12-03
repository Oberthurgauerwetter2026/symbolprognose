import { createFileRoute, redirect } from "@tanstack/react-router";

// Frühere WordPress-Einbettungen gibt es nicht mehr: alte Adressen führen auf die passende Seite der Webseite.
const TARGETS = {
  lokal: "/karten/lokal",
  "lokal-suche": "/karten/lokal",
  "region-lokal": "/karten/region",
  satellit: "/karten/satellit",
  ticker: "/ticker",
  "widget-radar": "/karten/radar",
  "widget-warnungen": "/karten/warnungen",
  "widget-wind": "/karten/wind",
} as const;

export const Route = createFileRoute("/embed/$")({
  staticData: { sitemap: false },
  beforeLoad: ({ params }) => {
    const key = (params._splat ?? "").replace(/\/+$/, "");
    throw redirect({ to: key in TARGETS ? TARGETS[key as keyof typeof TARGETS] : "/", statusCode: 301 });
  },
});
