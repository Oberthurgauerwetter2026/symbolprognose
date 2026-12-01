import { createFileRoute } from "@tanstack/react-router";
import { zodValidator, fallback } from "@tanstack/zod-adapter";
import { z } from "zod";
import { EmbedShell } from "@/components/embed-shell";
import { EmbedErrorBoundary } from "@/components/embed-error-boundary";
import { setEmbedCacheHeaders } from "@/lib/embed-cache.functions";
import { buildLokalNoscriptData } from "@/lib/embed-noscript.server";

import { WeatherWidget } from "@/components/weather-widget";
import { LokalNoscript } from "@/components/embeds/lokal-noscript";

const searchSchema = z.object({
  day: fallback(z.number().int().min(0).max(6).optional(), undefined).optional(),
});

export const Route = createFileRoute("/embed/lokal")({
  staticData: { sitemap: false },
  component: EmbedLokal,
  validateSearch: zodValidator(searchSchema),
  loader: async () => {
    setEmbedCacheHeaders();
    const noscript = await buildLokalNoscriptData({
      name: "Amriswil",
      lat: 47.5469,
      lon: 9.2986,
    });
    return { noscript };
  },
  head: () => ({
    meta: [
      { name: "description", content: "Lokalprognose kompakt für den Oberthurgau von Oberthurgauer Wetter." },
      { property: "og:title", content: "Lokalprognose kompakt · Oberthurgauer Wetter" },
      { property: "og:description", content: "Lokalprognose kompakt für den Oberthurgau von Oberthurgauer Wetter." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Lokalprognose kompakt · Oberthurgauer Wetter" },
      { name: "robots", content: "noindex" },
    ],
  }),
});

function EmbedLokal() {
  const { day } = Route.useSearch();
  const { noscript } = Route.useLoaderData();
  return (
    <>
      <div className="embed-fallback">
        <LokalNoscript data={noscript} />
      </div>
      <div className="embed-live">
        <EmbedErrorBoundary>
          <EmbedShell>
            <WeatherWidget
              initialDayIdx={day}
              detailOnly
              compact
              lockedLocation={{ name: "Amriswil", latitude: 47.5469, longitude: 9.2986 }}
            />
          </EmbedShell>
        </EmbedErrorBoundary>
      </div>
    </>
  );
}
