import { createFileRoute } from "@tanstack/react-router";
import { zodValidator, fallback } from "@tanstack/zod-adapter";
import { z } from "zod";
import { EmbedShell } from "@/components/embed-shell";
import { WeatherWidget } from "@/components/weather-widget";
import { setEmbedCacheHeaders } from "@/lib/embed-cache.functions";

const searchSchema = z.object({
  day: fallback(z.number().int().min(0).max(6).optional(), undefined).optional(),
  lat: fallback(z.number().optional(), undefined).optional(),
  lon: fallback(z.number().optional(), undefined).optional(),
  name: fallback(z.string().optional(), undefined).optional(),
});

export const Route = createFileRoute("/vorschau/lokalprognose")({
  staticData: { sitemap: false },
  component: EmbedLokalprognose,
  validateSearch: zodValidator(searchSchema),
  loader: () => {
    setEmbedCacheHeaders();
  },
  head: () => ({
    meta: [
      { name: "description", content: "Lokalprognose (Vorschau) für den Oberthurgau von Oberthurgauer Wetter." },
      { property: "og:title", content: "Lokalprognose (Vorschau) · Oberthurgauer Wetter" },
      { property: "og:description", content: "Lokalprognose (Vorschau) für den Oberthurgau von Oberthurgauer Wetter." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Lokalprognose (Vorschau) · Oberthurgauer Wetter" },
      { name: "robots", content: "noindex" },
    ],
  }),
});

function EmbedLokalprognose() {
  const { day, lat, lon, name } = Route.useSearch();
  const initialLocation =
    lat != null && lon != null && name
      ? { name, latitude: lat, longitude: lon }
      : undefined;
  return (
    <EmbedShell flush>
      <WeatherWidget
        initialDayIdx={day}
        initialLocation={initialLocation}
        compactAutoLocation
        transparent
      />
    </EmbedShell>
  );
}
