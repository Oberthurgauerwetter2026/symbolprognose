import { createFileRoute } from "@tanstack/react-router";
import { zodValidator, fallback } from "@tanstack/zod-adapter";
import { z } from "zod";
import { DashboardLayout } from "@/components/dashboard-layout";
import { MapTabs } from "@/components/map-tabs";
import { WeatherWidget } from "@/components/weather-widget";
import { APP_MANIFEST_LINK } from "@/lib/pwa-links";
import { canonicalLink, ogUrl, logoShareMeta } from '@/lib/seo';

const searchSchema = z.object({
  day: fallback(z.number().int().min(0).max(6).optional(), undefined).optional(),
  lat: fallback(z.number().optional(), undefined).optional(),
  lon: fallback(z.number().optional(), undefined).optional(),
  name: fallback(z.string().optional(), undefined).optional(),
});

export const Route = createFileRoute("/karten/lokal")({
  staticData: { sitemap: true },
  ssr: false,
  component: KartenLokalPage,
  validateSearch: zodValidator(searchSchema),
  head: () => ({
    meta: [
      ...logoShareMeta(),
    ogUrl('/karten/lokal'),
      { property: "og:title", content: "Lokalprognose · 5-Tage · Oberthurgauer Wetter" },
      { property: "og:description", content: "Wetter, Temperatur, Niederschlag und Wind Stunde für Stunde für jeden Ort im Oberthurgau." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Lokalprognose · 5-Tage · Oberthurgauer Wetter" },
      {
        name: "description",
        content:
          "Lokalprognose für jeden Ort im Oberthurgau: Wetter, Temperatur, Niederschlag und Wind Stunde für Stunde und für die nächsten Tage.",
      },
    ],
    links: [canonicalLink('/karten/lokal'), APP_MANIFEST_LINK],
  }),
});

function KartenLokalPage() {
  const { day, lat, lon, name } = Route.useSearch();
  const initialLocation =
    lat != null && lon != null && name
      ? { name, latitude: lat, longitude: lon }
      : undefined;
  return (
    <DashboardLayout title="Lokalprognose" subtitle="5-Tage-Prognose · MeteoSchweiz local_forecast (OGD) · DWD-MOSMIX">
      <div className="mx-auto w-full max-w-6xl px-4 py-6">
        <MapTabs active="lokal" />
        <div className="local-forecast min-w-0" data-mobile-fit-grow>
          <WeatherWidget
            appView
            initialDayIdx={day}
            initialLocation={initialLocation}
            compactAutoLocation
          />
        </div>
      </div>
    </DashboardLayout>
  );
}
