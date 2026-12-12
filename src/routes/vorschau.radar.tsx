import { Suspense } from "react";
import { createFileRoute, ClientOnly } from "@tanstack/react-router";
import { setEmbedCacheHeaders } from "@/lib/embed-cache.functions";
import { EmbedShell } from "@/components/embed-shell";
import { LazyRadarMap, preloadRadarMap } from "@/components/maps/lazy-maps";
import { radarFramesQuery } from "@/lib/map-queries";

export const Route = createFileRoute("/vorschau/radar")({
  staticData: { sitemap: false },
  component: EmbedRadar,
  loader: ({ context }) => {
    setEmbedCacheHeaders();
    // Karten-Chunk und Radarframes parallel starten.
    if (typeof document !== "undefined") {
      preloadRadarMap();
      context.queryClient.prefetchQuery(radarFramesQuery());
    }
  },
  head: () => ({
    meta: [
      { title: "Oberthurgauer Wetter · Radar-Vorschau" },
      { name: "description", content: "Niederschlagsradar und Modellprognose für den Oberthurgau." },
      { property: "og:title", content: "Oberthurgauer Wetter · Radar-Vorschau" },
      { property: "og:description", content: "Niederschlagsradar und Modellprognose für den Oberthurgau." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
});

function EmbedRadar() {
  const fallback = (
    <div className="h-full min-h-[300px] w-full animate-pulse rounded-lg bg-muted" />
  );
  return (
    <EmbedShell fillViewport>
      <div className="flex min-h-0 flex-1 flex-col">
        <ClientOnly fallback={fallback}>
          <Suspense fallback={fallback}>
            <LazyRadarMap bare />
          </Suspense>
        </ClientOnly>
      </div>
    </EmbedShell>
  );
}
