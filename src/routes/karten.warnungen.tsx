import { createFileRoute } from "@tanstack/react-router";
import { DashboardLayout } from "@/components/dashboard-layout";
import { MapTabs } from "@/components/map-tabs";
import { Suspense as __WarnSuspense } from "react";
import { LazyWarnMap } from "@/components/maps/lazy-maps";
import { warningsQuery } from "@/lib/map-queries";
import { getMap } from "@/lib/maps-config";
import { APP_MANIFEST_LINK } from "@/lib/pwa-links";

export const Route = createFileRoute("/karten/warnungen")({
  staticData: { sitemap: true },
  ssr: false,
  loader: ({ context }) => {
    context.queryClient.prefetchQuery(warningsQuery(true));
  },
  component: KartenWarnungenPage,
  head: () => ({
    meta: [
      { title: "Wetterwarnungen Oberthurgau · Warnkarte" },
      { name: "description", content: getMap("warnungen").description },
      { property: "og:title", content: "Wetterwarnungen Oberthurgau · Warnkarte" },
      { property: "og:description", content: getMap("warnungen").description },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://oberthurgauerwetter.ch/karten/warnungen" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "canonical", href: "https://oberthurgauerwetter.ch/karten/warnungen" },
      APP_MANIFEST_LINK,
    ],
  }),

});

function KartenWarnungenPage() {
  const def = getMap("warnungen");
  return (
    <DashboardLayout title={def.label}>
      <div className="mx-auto w-full max-w-6xl px-4 py-3 sm:py-6">
        <MapTabs active="warnungen" />
        <__WarnSuspense fallback={null}><LazyWarnMap tall mobileSheet /></__WarnSuspense>
      </div>
    </DashboardLayout>
  );
}
