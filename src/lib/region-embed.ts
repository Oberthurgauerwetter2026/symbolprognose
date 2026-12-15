import { queryOptions } from "@tanstack/react-query";
import type { Spot } from "@/data/spots";
import { getAggregatedForecastBatch } from "@/lib/forecast-aggregated.functions";

export type SidebarSpot = Pick<
  Spot,
  "id" | "name" | "lat" | "lon" | "markerLatOffset" | "markerLonOffset"
>;

/** Vier Orte für die schmale Regionsansicht auf oberthurgau.ch. */
export const SIDEBAR_SPOTS: readonly SidebarSpot[] = [
  { id: "amriswil", name: "Amriswil", lat: 47.5428, lon: 9.2871 },
  { id: "romanshorn", name: "Romanshorn", lat: 47.5636, lon: 9.3569, markerLatOffset: 0.018, markerLonOffset: 0.008 },
  { id: "arbon", name: "Arbon", lat: 47.5167, lon: 9.4333, markerLatOffset: -0.014 },
  { id: "bischofszell", name: "Bischofszell", lat: 47.4957, lon: 9.2158, markerLatOffset: -0.01 },
] as const;

const SIDEBAR_POINTS = SIDEBAR_SPOTS.map((s) => ({ id: s.id, lat: s.lat, lon: s.lon }));

/** Separater Schlüssel: die schmale Auswahl verändert weder Cache noch Abfrage der App-Regionskarte. */
export const sidebarRegionForecastQuery = () =>
  queryOptions({
    queryKey: ["map-weather-batch", "sidebar-v1"],
    queryFn: () =>
      getAggregatedForecastBatch({
        data: { points: SIDEBAR_POINTS, v: "sidebar-v1" },
      }),
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
  });
