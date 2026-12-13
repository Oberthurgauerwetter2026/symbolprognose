import { createFileRoute } from "@tanstack/react-router";

import { DashboardLayout } from "@/components/dashboard-layout";
import { MapTabs } from "@/components/map-tabs";
import { preloadPrecipAccumMap } from "@/components/maps/lazy-maps";
import { PastSumsView } from "@/components/maps/past-sums-view";
import { pastPrecipQuery } from "@/lib/map-queries";
import { getMap } from "@/lib/maps-config";
import { APP_MANIFEST_LINK } from "@/lib/pwa-links";
import { canonicalLink, ogUrl, logoShareMeta } from '@/lib/seo';

export const Route = createFileRoute("/karten/niederschlag")({
  staticData: { sitemap: true },
  ssr: false,
  loader: ({ context }) => {
    preloadPrecipAccumMap();
    context.queryClient.prefetchQuery(pastPrecipQuery());
  },
  component: KartenNiederschlagPage,
  head: () => ({
    meta: [
      ...logoShareMeta(),
    ogUrl('/karten/niederschlag'),
      { title: "Niederschlag und Neuschnee: Rückblick & Prognose | Oberthurgauer Wetter" },
      { name: "description", content: "Niederschlags- und Neuschneesummen im Oberthurgau für 12, 24, 48 und 72 Stunden: Rückblick und ICON-CH1/CH2-Prognose." },
      { property: "og:title", content: "Niederschlags- und Neuschneesummen Oberthurgau" },
      { property: "og:description", content: "Niederschlag und modellierter Neuschnee: Rückblick und Prognose für 12 bis 72 Stunden als Farbkarte." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [canonicalLink('/karten/niederschlag'), APP_MANIFEST_LINK],
  }),
});

function KartenNiederschlagPage() {
  const def = getMap("niederschlag");
  return (
    <DashboardLayout title={def.label} subtitle={def.description}>
      <div data-precip-product className="mx-auto w-full max-w-6xl px-4 py-6">
        <MapTabs active="niederschlag" />
        <PastSumsView />
      </div>
    </DashboardLayout>
  );
}

