import { createFileRoute } from "@tanstack/react-router";
import { logoShareMeta } from "@/lib/seo";
import { DashboardLayout } from "@/components/dashboard-layout";
import { MapTabs } from "@/components/map-tabs";
import { Suspense as __WarnSuspense, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { markWarningsSeen } from "@/lib/warning-seen";
import { LazyWarnMap } from "@/components/maps/lazy-maps";
import { warningsQuery } from "@/lib/map-queries";
import { getMap } from "@/lib/maps-config";
import { APP_MANIFEST_LINK } from "@/lib/pwa-links";

export const Route = createFileRoute("/karten/warnungen")({
  staticData: { sitemap: true },
  validateSearch: (search: Record<string, unknown>): { gemeinde?: string; warnung?: string } => {
    const gemeinde = search["gemeinde"];
    const warnung = search["warnung"];
    return {
      ...(typeof gemeinde === "string" && gemeinde ? { gemeinde } : {}),
      ...(typeof warnung === "string" && warnung ? { warnung } : {}),
    };
  },
  ssr: false,
  loader: ({ context }) => {
    context.queryClient.prefetchQuery(warningsQuery(true));
  },
  component: KartenWarnungenPage,
  head: () => ({
    meta: [
      ...logoShareMeta(),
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
  const { gemeinde, warnung } = Route.useSearch();
  // Wer die Warnkarte öffnet, hat die aktiven Warnungen gesehen: Punkt und Zahl auf der Startseite verschwinden.
  const { data } = useQuery(warningsQuery(true));
  useEffect(() => {
    if (data && !data.warning) markWarningsSeen(data.warnings.map(item => item.id));
  }, [data]);
  return (
    <DashboardLayout title={def.label}>
      <div className="mx-auto w-full max-w-6xl px-4 py-3 sm:py-6">
        <MapTabs active="warnungen" />
        <__WarnSuspense fallback={null}><LazyWarnMap tall mobileSheet initialRegionId={gemeinde ?? null} focusWarningId={warnung ?? null} /></__WarnSuspense>
      </div>
    </DashboardLayout>
  );
}
