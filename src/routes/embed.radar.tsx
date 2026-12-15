import { ClientOnly, createFileRoute, type ErrorComponentProps } from "@tanstack/react-router";
import { Suspense } from "react";
import { EmbedShell } from "@/components/embed-shell";
import { LazyRadarMap, preloadRadarMap } from "@/components/maps/lazy-maps";
import { setEmbedCacheHeaders } from "@/lib/embed-cache.functions";
import { radarFramesQuery } from "@/lib/map-queries";

export const Route = createFileRoute("/embed/radar")({
  staticData: { sitemap: false },
  ssr: false,
  loader: ({ context }) => {
    setEmbedCacheHeaders();
    if (typeof document !== "undefined") {
      preloadRadarMap();
      context.queryClient.prefetchQuery(radarFramesQuery());
    }
  },
  head: () => ({
    meta: [
      { title: "Radarloop Oberthurgau · Oberthurgauer Wetter" },
      { name: "description", content: "Gemessener Niederschlagsradar der letzten zwei Stunden als kompakter Loop für den Oberthurgau." },
      { property: "og:title", content: "Radarloop Oberthurgau · Oberthurgauer Wetter" },
      { property: "og:description", content: "Aktueller Niederschlagsradar als schmale Einbettung für oberthurgau.ch." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: EmbedRadarLoop,
  errorComponent: EmbedRadarError,
  notFoundComponent: () => <p className="p-3 text-xs">Diese Radaransicht gibt es nicht.</p>,
});

function EmbedRadarLoop() {
  const fallback = <div className="h-full min-h-0 w-full animate-pulse bg-muted" role="status" aria-label="Radar wird geladen" />;
  return (
    <EmbedShell fillViewport smallViewport>
      <div className="flex min-h-0 flex-1 flex-col">
        <ClientOnly fallback={fallback}>
          <Suspense fallback={fallback}>
            <LazyRadarMap bare measurementLoop />
          </Suspense>
        </ClientOnly>
      </div>
    </EmbedShell>
  );
}

function EmbedRadarError({ error }: ErrorComponentProps) {
  console.error(error);
  return <p role="alert" className="grid h-svh place-items-center p-4 text-center text-xs">Radarloop ist momentan nicht erreichbar.</p>;
}
