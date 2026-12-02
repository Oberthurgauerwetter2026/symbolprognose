import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Suspense, useState } from "react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PublicWeatherLayout } from "@/components/public-weather-layout";
import { WeatherWidget } from "@/components/weather-widget";
import { ContentBody } from "@/components/site/content-body";
import { HeaderWarningButton } from "@/components/warnings/header-warning-button";
import { LazyRegionMap, preloadRegionMap } from "@/components/maps/lazy-maps";
import { MapSkeleton } from "@/components/maps/map-skeleton";
import { regionForecastQuery, warningsQuery } from "@/lib/map-queries";
import { pageTextQuery } from "@/lib/site-content.functions";
import twint from "@/assets/twint.png.asset.json";

// Feste Adresse für die Post CH AG: Pfad nie umbenennen oder weiterleiten.
export const Route = createFileRoute("/tagesprognose-post-obt")({
  staticData: { sitemap: false },
  ssr: false,
  loader: ({ context }) => {
    // Karte und Daten gleichzeitig starten; der Hinweistext darf die Karte nie aufhalten.
    preloadRegionMap();
    context.queryClient.prefetchQuery(regionForecastQuery());
    context.queryClient.prefetchQuery(warningsQuery());
    context.queryClient.prefetchQuery(pageTextQuery("post"));
  },
  component: PostForecastPage,
  head: () => ({
    meta: [
      { title: "Tagesprognose Post · Oberthurgauer Wetter" },
      { name: "description", content: "Tagesprognose für den Oberthurgau mit Symbolkarte, Temperatur und Wind von Oberthurgauer Wetter." },
      { property: "og:title", content: "Tagesprognose Post · Oberthurgauer Wetter" },
      { property: "og:description", content: "Tagesprognose für den Oberthurgau mit Symbolkarte, Temperatur und Wind." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
});

type Spot = { name: string; lat: number; lon: number };

function PostForecastPage() {
  const [selected, setSelected] = useState<Spot | null>(null);
  const { data: note } = useQuery(pageTextQuery("post"));
  // Long-lived Post displays recover after temporary data failures and stay current.
  const { data: forecasts, isError, isFetching, refetch } = useQuery({
    ...regionForecastQuery(),
    refetchInterval: (query) => query.state.data ? 5 * 60_000 : 30_000,
  });

  // Aufbau wie die bisherige Post-Seite (Karte links, Spendenhinweis rechts), im Erscheinungsbild der App.
  return (
    <PublicWeatherLayout home showNavigation={false} headerAction={<HeaderWarningButton />}>
      <div className="mx-auto grid w-full max-w-7xl gap-8 px-4 pb-6 pt-3 sm:px-8 sm:pt-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,20rem)] lg:gap-10">
        <section className="min-w-0">
          <h1 className="sr-only">Wetter-Karte</h1>
          {selected ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:bg-accent"
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  Zurück zur Karte
                </button>
                <span className="min-w-0 truncate text-sm font-semibold">{selected.name}</span>
              </div>
              <WeatherWidget
                initialExtended
                lockedLocation={{ name: selected.name, latitude: selected.lat, longitude: selected.lon }}
              />
            </div>
          ) : !forecasts ? (
            isError ? (
              <div role="status" className="flex min-h-64 flex-col items-center justify-center gap-4 text-center">
                <p>Die Wetterdaten sind vorübergehend nicht verfügbar.</p>
                <Button variant="secondary" onClick={() => void refetch()} disabled={isFetching}>
                  <RefreshCw className="size-4" aria-hidden="true" />
                  Erneut laden
                </Button>
              </div>
            ) : <MapSkeleton regionHeight />
          ) : (
            <Suspense fallback={<MapSkeleton regionHeight />}>
              <LazyRegionMap tightTop timeControls={false} showWarnBanner={false} onSelectSpot={setSelected} />
            </Suspense>
          )}
        </section>

        <aside className="min-w-0">
          {note?.text.trim() && (
            <div className="mb-6 font-semibold [&_div]:space-y-4 [&_div]:text-sm">
              <ContentBody body={note.text} />
            </div>
          )}
          <img
            src={twint.url}
            alt="TWINT-Spenden-QR-Code für Oberthurgauer Wetter"
            width={361}
            height={600}
            loading="lazy"
            className="w-44 max-w-full rounded-md"
          />
        </aside>
      </div>
    </PublicWeatherLayout>
  );
}
