import { createFileRoute } from "@tanstack/react-router";
import { Suspense } from "react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { MapTabs } from "@/components/map-tabs";
import { HeaderWarningButton } from "@/components/warnings/header-warning-button";
import { LazyRegionMap, preloadRegionMap } from "@/components/maps/lazy-maps";
import { MapSkeleton } from "@/components/maps/map-skeleton";
import { regionForecastQuery, warningsQuery } from "@/lib/map-queries";
import { APP_MANIFEST_LINK } from "@/lib/pwa-links";
import { canonicalLink, ogUrl, logoShareMeta } from '@/lib/seo';

export const Route = createFileRoute("/karten/region")({
  staticData: { sitemap: true },
  ssr: false,
  loader: ({ context }) => {
    // Chunk und Daten gleichzeitig starten (kein Wasserfall).
    preloadRegionMap();
    context.queryClient.prefetchQuery(regionForecastQuery());
    context.queryClient.prefetchQuery(warningsQuery(true));
  },
  component: KartenRegionPage,
  head: () => ({
    meta: [
      ...logoShareMeta(),
    ogUrl('/karten/region'),
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Wetterkarte Region · Symbolprognose · Oberthurgauer Wetter" },
      {
        name: "description",
        content:
          "Interaktive Karte mit Symbolprognose, Temperatur und Wind für Horn, Amriswil, Sitterdorf und Münsterlingen.",
      },
      { property: "og:title", content: "Wetterkarte Region · Symbolprognose" },
      {
        property: "og:description",
        content:
          "Interaktive Karte mit aktueller Symbolprognose an vier Standorten der Region Oberthurgau.",
      },
    ],
    links: [canonicalLink('/karten/region'), APP_MANIFEST_LINK],
  }),
});

function KartenRegionPage() {
  return (
    <DashboardLayout title="Wetterkarte Region" subtitle="Symbolprognose · aktualisiert jede Stunde" headerAction={<HeaderWarningButton />}>
      <div className="mx-auto w-full max-w-6xl px-4 py-6">
        <MapTabs active="region" />
        <Suspense fallback={<MapSkeleton regionHeight />}>
          <LazyRegionMap filmstrip showWarnBanner={false} />
        </Suspense>
      </div>
    </DashboardLayout>
  );
}
