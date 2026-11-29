import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Suspense, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { PublicWeatherLayout } from "@/components/public-weather-layout";
import { WeatherWidget } from "@/components/weather-widget";
import { ContentBody } from "@/components/site/content-body";
import { LazyRegionMap, preloadRegionMap } from "@/components/maps/lazy-maps";
import { MapSkeleton } from "@/components/maps/map-skeleton";
import { regionForecastQuery, warningsQuery } from "@/lib/map-queries";
import { pageTextQuery } from "@/lib/site-content.functions";
import twint from "@/assets/twint.png.asset.json";

// Feste Adresse für die Post CH AG: Pfad nie umbenennen oder weiterleiten.
export const Route = createFileRoute("/tagesprognose-post-obt")({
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

  return (
    <PublicWeatherLayout home>
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-8">
        <h1 className="mb-4 font-display text-xl font-semibold sm:text-2xl">Tagesprognose</h1>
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
        ) : (
          <Suspense fallback={<MapSkeleton regionHeight />}>
            <LazyRegionMap filmstrip onSelectSpot={setSelected} />
          </Suspense>
        )}

        {note?.text.trim() && (
          <section className="mt-8 max-w-3xl">
            <ContentBody body={note.text} />
          </section>
        )}

        <section className="mt-10 flex flex-wrap items-center gap-6 border-t border-border pt-8">
          <img
            src={twint.url}
            alt="TWINT-Spenden-QR-Code für Oberthurgauer Wetter"
            width={361}
            height={600}
            loading="lazy"
            className="w-36 max-w-full rounded-md"
          />
          <div className="min-w-0 max-w-md">
            <h2 className="text-lg font-semibold">Danke für deine Unterstützung</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Mit einem Beitrag per TWINT unterstützt du Oberthurgauer Wetter und das Wetterangebot für unsere Region.
            </p>
          </div>
        </section>
      </div>
    </PublicWeatherLayout>
  );
}
