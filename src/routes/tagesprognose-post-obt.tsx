import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Suspense, useState } from "react";
import { ArrowLeft } from "lucide-react";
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

  // Helle Ansicht wie die bisherige Post-Seite: Karte links, Spendenhinweis rechts.
  return (
    <main className="min-h-svh bg-card text-foreground">
      <div className="mx-auto grid w-full max-w-[1600px] gap-8 px-4 py-6 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)] lg:gap-10">
        <section className="min-w-0">
          <h1 className="mb-4 inline-block rounded-sm bg-secondary px-2.5 py-1 text-xs font-semibold text-secondary-foreground shadow-xs">Wetter-Karte</h1>
          {selected ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:bg-secondary"
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  Zurück zur Karte
                </button>
                <span className="min-w-0 truncate text-sm font-semibold text-muted-foreground">{selected.name}</span>
              </div>
              <WeatherWidget
                compact
                initialExtended
                lockedLocation={{ name: selected.name, latitude: selected.lat, longitude: selected.lon }}
              />
            </div>
          ) : (
            <div className="min-h-[480px]">
              <Suspense fallback={<MapSkeleton />}>
                <LazyRegionMap onSelectSpot={setSelected} />
              </Suspense>
            </div>
          )}
        </section>

        <aside className="min-w-0 lg:pt-2">
          {note?.text.trim() && (
            <div className="mb-6 font-semibold text-accent [&_div]:space-y-4 [&_div]:text-sm [&_strong]:text-accent">
              <ContentBody body={note.text} />
            </div>
          )}
          <img
            src={twint.url}
            alt="TWINT-Spenden-QR-Code für Oberthurgauer Wetter"
            width={361}
            height={600}
            loading="lazy"
            className="w-44 max-w-full"
          />
        </aside>
      </div>
    </main>
  );
}
