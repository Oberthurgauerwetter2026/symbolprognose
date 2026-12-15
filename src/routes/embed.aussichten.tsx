import { ClientOnly, createFileRoute, type ErrorComponentProps } from "@tanstack/react-router";
import { Suspense } from "react";
import { EmbedShell } from "@/components/embed-shell";
import { LazySidebarRegionMap, preloadSidebarRegionMap } from "@/components/maps/lazy-maps";
import { setEmbedCacheHeaders } from "@/lib/embed-cache.functions";
import { sidebarRegionForecastQuery } from "@/lib/region-embed";

export const Route = createFileRoute("/embed/aussichten")({
  staticData: { sitemap: false },
  ssr: false,
  loader: ({ context }) => {
    setEmbedCacheHeaders();
    if (typeof document !== "undefined") {
      preloadSidebarRegionMap();
      context.queryClient.prefetchQuery(sidebarRegionForecastQuery());
    }
  },
  head: () => ({
    meta: [
      { title: "Regionskarte und Wetterprognose · Oberthurgauer Wetter" },
      { name: "description", content: "Regionskarte und Drei-Tage-Prognose für Amriswil in der schmalen Einbettung für oberthurgau.ch." },
      { property: "og:title", content: "Regionskarte und Wetterprognose · Oberthurgauer Wetter" },
      { property: "og:description", content: "Vier Orte auf der Regionskarte und die Prognose für Amriswil." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: EmbedOutlook,
  errorComponent: EmbedOutlookError,
  notFoundComponent: () => <p className="p-3 text-xs">Diese Regionsansicht gibt es nicht.</p>,
});

function EmbedOutlook() {
  const fallback = <div className="h-full min-h-0 w-full animate-pulse bg-muted" role="status" aria-label="Regionsprognose wird geladen" />;
  return (
    <EmbedShell fillViewport smallViewport>
      <ClientOnly fallback={fallback}>
        <Suspense fallback={fallback}>
          <LazySidebarRegionMap />
        </Suspense>
      </ClientOnly>
    </EmbedShell>
  );
}

function EmbedOutlookError({ error }: ErrorComponentProps) {
  console.error(error);
  return <p role="alert" className="grid h-svh place-items-center p-4 text-center text-xs">Regionsprognose ist momentan nicht erreichbar.</p>;
}
