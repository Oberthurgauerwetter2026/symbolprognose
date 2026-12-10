/**
 * Gemeinsame Query-Definitionen für alle Kartenrouten.
 *
 * Wichtig: Loader (prefetch) und Komponente müssen denselben Query-Key und
 * dieselbe queryFn benutzen, sonst wird zweimal geladen.
 */

import { queryOptions } from "@tanstack/react-query";

import { SPOTS } from "@/data/spots";
import { getAggregatedForecastBatch } from "@/lib/forecast-aggregated.functions";
import { getRadarFrames } from "@/lib/radar.functions";
import { getAdvectFrames, getD2Frames } from "@/lib/radar-advect.functions";
import { getPastPrecipSums, getSumsPreview, type PastSums } from "@/lib/precip-past.functions";
import type { SumsSurface } from "@/lib/sums-preview";
import { unpackDeep } from "@/lib/sums-pack";
import {
  getSatelliteManifest,
  type SatelliteRegionId,
} from "@/lib/satellite.functions";
import { listWarnings } from "@/lib/warnings.functions";
import { getWindFrames } from "@/lib/wind.functions";

/** Query-Key-Präfixe, die über Seitenneuladen hinweg gespeichert werden. */
export const PERSISTED_QUERY_PREFIXES = [
  "map-weather-batch",
  "warnings",
  "radar-frames",
  "radar-frames-accum",
  "wind-frames",
  "satellite-manifest",
  "past-precip-sums",
] as const;

const FORECAST_BATCH_VERSION = "v10";

const FORECAST_POINTS = SPOTS.map((s) => ({ id: s.id, lat: s.lat, lon: s.lon }));

/** Symbolprognose für alle Spots der Regionskarte (ein Batch-Request). */
export const regionForecastQuery = () =>
  queryOptions({
    queryKey: ["map-weather-batch", FORECAST_BATCH_VERSION],
    queryFn: () =>
      getAggregatedForecastBatch({
        data: { points: FORECAST_POINTS, v: FORECAST_BATCH_VERSION },
      }),
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
  });

/**
 * Aktive Warnungen (Warnkarte, Regionskarte, Lokalprognose).
 * Kurzer staleTime, damit ein frisch geladenes Embed nicht sofort
 * doppelt lädt; Änderungen kommen zusätzlich per Realtime.
 */
export const warningsQuery = (includeTest = false) =>
  queryOptions({
    // Einbettungen behalten ihren bisherigen Schlüssel und sehen nie Testwarnungen.
    queryKey: includeTest ? ["warnings", "with-test"] : ["warnings"],
    queryFn: () => (includeTest ? listWarnings({ data: { includeTest: true } }) : listWarnings()),
    staleTime: 30_000,
    gcTime: 30 * 60_000,
  });

/**
 * Radarframes (Messung + Prognose).
 * Radar liefert im 5-min-Takt: kurzer staleTime, Auto-Refetch und
 * `refetchOnMount: "always"`, damit ein Embed nach dem Neuladen nie auf
 * einem alten Messframe stehen bleibt.
 */
export const radarFramesQuery = () =>
  queryOptions({
    queryKey: ["radar-frames"],
    queryFn: () => getRadarFrames(),
    staleTime: 30_000,
    gcTime: 30 * 60_000,
    refetchInterval: 60_000,
    refetchOnMount: "always" as const,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

/** Testbildfolge «Natürlich – Advektion Test»; nur geladen, wenn die Testvariante gewählt ist. */
export const advectFramesQuery = (variant: "standard" | "local" = "standard") =>
  queryOptions({
    queryKey: ["radar-advect-frames", variant],
    queryFn: () => getAdvectFrames({ data: { variant } }),
    staleTime: 60_000,
    gcTime: 30 * 60_000,
    refetchInterval: 120_000,
  });

/** Bildfolge der Testvariante «ICON-D2 – 15 Minuten (Test)». */
export const d2FramesQuery = () =>
  queryOptions({
    queryKey: ["radar-d2-frames"],
    queryFn: () => getD2Frames(),
    staleTime: 60_000,
    gcTime: 30 * 60_000,
    refetchInterval: 120_000,
  });

/** Radarframes mit erweitertem Horizont für die Niederschlagssummen. */
export const radarAccumQuery = () =>
  queryOptions({
    queryKey: ["radar-frames-accum", "extended"],
    queryFn: () => getRadarFrames({ data: { extended: true } }),
    staleTime: 30 * 60_000,
    gcTime: 60 * 60_000,
  });

/** Windfelder. */
export const windFramesQuery = () =>
  queryOptions({
    queryKey: ["wind-frames"],
    queryFn: () => getWindFrames(),
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
  });

/** Satellitenmanifest je Region. */
export const satelliteManifestQuery = (region: SatelliteRegionId) =>
  queryOptions({
    queryKey: ["satellite-manifest", region],
    queryFn: () => getSatelliteManifest({ data: { region } }),
    staleTime: 60_000,
    gcTime: 30 * 60_000,
  });

// Stabile Referenz, damit React Query das Entpacken memoisiert.
const unpackPastSums = (d: { packed: string }) => unpackDeep<PastSums>(JSON.parse(d.packed));

export const pastPrecipQuery = () =>
  queryOptions({
    // Cache/Gerätespeicher halten die kompakte Form; entpackt wird per select.
    queryKey: ["past-precip-sums", 7],
    queryFn: () => getPastPrecipSums(),
    select: unpackPastSums,
    staleTime: 15 * 60_000,
  });

const unpackSumsPreview = (d: { packed: string }) => unpackDeep<SumsSurface>(JSON.parse(d.packed));

/** Zugeschnittene 12-h-Regenfläche für das Kachel-Standbild der Startseite. */
export const sumsPreviewQuery = () =>
  queryOptions({
    queryKey: ["sums-preview", 1],
    queryFn: () => getSumsPreview(),
    select: unpackSumsPreview,
    staleTime: 15 * 60_000,
  });
