import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import {
  parseSatelliteRegion,
  satelliteFrameUrl,
  usableSatelliteFrames,
  type SatelliteImageBounds,
  type SatelliteImages,
} from "@/lib/satellite-cache";
import { fetchSatelliteObject } from "@/lib/satellite-cache.server";

/**
 * Satellitenbild-Animation auf Basis des offenen EUMETView WMS-Service.
 * Datenquelle: https://view.eumetsat.int/geoserver/wms (kein API-Key).
 * Bilder kommen vorgeladen aus dem eigenen Speicher (scripts/ingest_satellite.py);
 * fehlt er oder ist er veraltet, liefert die Zeitachse Live-Kacheln von EUMETSAT.
 */

export type SatelliteRegionId =
  | "alpen-ch"
  | "alpen-ch-hd"
  | "europa-geocolour"
  | "europa-ir";

export type SatelliteProvider = "eumetsat-wms" | "gibs-wmts";

export interface SatelliteRegion {
  id: SatelliteRegionId;
  label: string;
  shortLabel: string;
  layer: string;
  fallbackLayer?: string;
  provider?: SatelliteProvider;
  /** Nur für GIBS: WMTS TileMatrixSet */
  tileMatrixSet?: string;
  center: [number, number];
  zoom: number;
  stepMinutes: number;
  latencyMinutes: number;
  /** Quellen-/Sensor-Bezeichnung für UI-Badge */
  source: string;
  description: string;
}

export const SATELLITE_REGIONS: SatelliteRegion[] = [
  {
    id: "alpen-ch",
    label: "Schweiz & Alpen",
    shortLabel: "Schweiz & Alpen",
    // EUMETView hat den `mtg_hrfi:`-Namensraum entfernt (LayerNotDefined);
    // verfügbar ist nur noch `mtg_fd:*`.
    layer: "mtg_fd:rgb_geocolour",
    fallbackLayer: "mtg_fd:rgb_truecolour",
    center: [46.7, 8.5],
    zoom: 7,
    stepMinutes: 10,
    latencyMinutes: 30,
    source: "EUMETSAT · Meteosat-12 (MTG-FCI) GeoColour",
    description: "MTG FCI GeoColour über Schweiz und Alpen — Tag/Nacht",
  },
  {
    id: "europa-geocolour",
    label: "Europa GeoColour",
    shortLabel: "Europa Geo",
    layer: "mtg_fd:rgb_geocolour",
    fallbackLayer: "mtg_fd:rgb_truecolour",
    center: [50, 10],
    zoom: 4,
    stepMinutes: 15,
    latencyMinutes: 35,
    source: "EUMETSAT · Meteosat-12 (MTG-FCI) GeoColour",
    description: "GeoColour-Komposit über Europa (Tag/Nacht)",
  },
  {
    id: "europa-ir",
    label: "Europa Infrarot",
    shortLabel: "Europa IR",
    layer: "mtg_fd:ir105_hrfi",
    fallbackLayer: "mtg_fd:mtg_fd_ir105_hrfi_grayscale",
    center: [50, 10],
    // Der IR-Layer antwortet deutlich langsamer — gröberer Takt entlastet ihn.
    stepMinutes: 20,
    zoom: 4,
    latencyMinutes: 35,
    source: "EUMETSAT · Meteosat-12 (MTG-FCI) IR 10.5 µm",
    description: "10.5 µm Infrarot — Wolkentemperatur",
  },
];


export function getRegion(id: SatelliteRegionId): SatelliteRegion {
  const r = SATELLITE_REGIONS.find((x) => x.id === id);
  if (!r) throw new Error(`Unknown satellite region: ${id}`);
  return r;
}

export interface SatelliteFrame {
  time: string;
  label: string;
  /** Vorgeladenes Bild je Ausschnittgrösse; fehlt bei Live-Kacheln. */
  images?: SatelliteImages;
}

export interface SatelliteManifest {
  region: SatelliteRegionId;
  provider: SatelliteProvider;
  layer: string;
  fallbackLayer?: string;
  tileMatrixSet?: string;
  source: string;
  frames: SatelliteFrame[];
  updatedAt: string;
  imageBounds?: SatelliteImageBounds;
}

function totalHoursFor(_region: SatelliteRegion): number {
  return 3;
}

function floorToStep(date: Date, stepMin: number): Date {
  const ms = stepMin * 60_000;
  return new Date(Math.floor(date.getTime() / ms) * ms);
}

function timeLabel(t: Date): string {
  return `${String(t.getUTCHours()).padStart(2, "0")}:${String(t.getUTCMinutes()).padStart(2, "0")}`;
}

async function cachedFrames(
  region: SatelliteRegionId,
  live: SatelliteFrame[],
): Promise<Pick<SatelliteManifest, "frames" | "imageBounds"> | null> {
  const res = await fetchSatelliteObject("satellite/manifest.json", 30);
  if (!res) return null;
  const cached = parseSatelliteRegion(await res.json().catch(() => null), region);
  if (!cached) return null;
  const frames = usableSatelliteFrames(cached, live.map((f) => f.time));
  if (!frames) return null;
  return {
    imageBounds: cached.bounds,
    frames: frames.map((f) => ({
      time: f.time,
      label: timeLabel(new Date(f.time)),
      images: { wide: satelliteFrameUrl(f.images.wide), compact: satelliteFrameUrl(f.images.compact) },
    })),
  };
}

function buildFrames(region: SatelliteRegion, now: Date): SatelliteFrame[] {
  const provider = region.provider ?? "eumetsat-wms";

  if (provider === "gibs-wmts") {
    // GIBS: 5 tägliche Frames (Vortag zurück 5 Tage). TIME = YYYY-MM-DD.
    const frames: SatelliteFrame[] = [];
    const latest = new Date(now.getTime() - region.latencyMinutes * 60_000);
    latest.setUTCHours(0, 0, 0, 0);
    for (let i = 4; i >= 0; i--) {
      const d = new Date(latest.getTime() - i * 86_400_000);
      const yyyy = d.getUTCFullYear();
      const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
      const dd = String(d.getUTCDate()).padStart(2, "0");
      frames.push({ time: `${yyyy}-${mm}-${dd}`, label: `${dd}.${mm}.` });
    }
    return frames;
  }

  const latestMs = now.getTime() - region.latencyMinutes * 60_000;
  const latest = floorToStep(new Date(latestMs), region.stepMinutes);
  const count = Math.floor((totalHoursFor(region) * 60) / region.stepMinutes);
  const frames: SatelliteFrame[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const t = new Date(latest.getTime() - i * region.stepMinutes * 60_000);
    frames.push({ time: t.toISOString(), label: timeLabel(t) });
  }
  return frames;
}

export const getSatelliteManifest = createServerFn({ method: "GET" })
  .inputValidator((data: { region: SatelliteRegionId }) => data)
  .handler(async ({ data }): Promise<SatelliteManifest> => {
    const region = getRegion(data.region);
    const now = new Date();
    setResponseHeader("Cache-Control", "public, max-age=60");
    const live = buildFrames(region, now);
    const cached = await cachedFrames(region.id, live);
    return {
      region: region.id,
      provider: region.provider ?? "eumetsat-wms",
      layer: region.layer,
      fallbackLayer: region.fallbackLayer,
      tileMatrixSet: region.tileMatrixSet,
      source: region.source,
      frames: live,
      ...cached,
      updatedAt: now.toISOString(),
    };
  });
