/**
 * Zentral vorgeladene Satellitenbilder (scripts/ingest_satellite.py): ein Bild je
 * Zeitschritt und Ausschnitt statt vieler Live-Kacheln bei EUMETSAT.
 */
export type SatelliteVariant = "wide" | "compact";
/** [West, Süd, Ost, Nord] in Grad. */
export type SatelliteBounds = [number, number, number, number];
export type SatelliteImageBounds = Record<SatelliteVariant, SatelliteBounds>;
export type SatelliteImages = Record<SatelliteVariant, string>;

export interface CachedSatelliteRegion {
  bounds: SatelliteImageBounds;
  frames: { time: string; images: SatelliteImages }[];
}

const FRAME_PATH = /^satellite\/(alpen-ch|europa-geocolour|europa-ir)\/(wide|compact)\/\d{8}T\d{4}Z\.webp$/;
/** Älter als das ⇒ Import steht, lieber live laden als veraltete Bilder zeigen. */
const MAX_LAG_MS = 30 * 60_000;

export function isSatelliteFramePath(path: string): boolean {
  return FRAME_PATH.test(path);
}

export function satelliteFrameUrl(path: string): string {
  return `/api/public/satellite/frame?path=${encodeURIComponent(path)}`;
}

function parseBounds(value: unknown): SatelliteBounds | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  if (!value.every((v) => typeof v === "number" && Number.isFinite(v))) return null;
  return value as SatelliteBounds;
}

export function parseSatelliteRegion(json: unknown, region: string): CachedSatelliteRegion | null {
  const entry = (json as { regions?: Record<string, unknown> } | null)?.regions?.[region] as
    | { bounds?: Record<string, unknown>; frames?: unknown }
    | undefined;
  if (!entry || !Array.isArray(entry.frames)) return null;
  const wide = parseBounds(entry.bounds?.["wide"]);
  const compact = parseBounds(entry.bounds?.["compact"]);
  if (!wide || !compact) return null;
  const frames: CachedSatelliteRegion["frames"] = [];
  for (const raw of entry.frames as Record<string, unknown>[]) {
    const time = raw?.["time"], w = raw?.["wide"], c = raw?.["compact"];
    if (typeof time !== "string" || !Number.isFinite(Date.parse(time))) continue;
    if (typeof w !== "string" || typeof c !== "string" || !isSatelliteFramePath(w) || !isSatelliteFramePath(c)) continue;
    frames.push({ time, images: { wide: w, compact: c } });
  }
  return { bounds: { wide, compact }, frames };
}

/**
 * Gespeicherte Zeitschritte passend zur erwarteten Zeitachse (älteste zuerst).
 * `null`, wenn der Speicher zu lückenhaft oder veraltet ist.
 */
export function usableSatelliteFrames(
  cached: CachedSatelliteRegion,
  expectedTimes: string[],
): CachedSatelliteRegion["frames"] | null {
  const first = expectedTimes[0], last = expectedTimes.at(-1);
  if (!first || !last) return null;
  const from = Date.parse(first) - MAX_LAG_MS;
  const frames = cached.frames
    .filter((f) => Date.parse(f.time) >= from && Date.parse(f.time) <= Date.parse(last))
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
    .slice(-expectedTimes.length);
  const newest = frames.at(-1);
  if (!newest || Date.parse(last) - Date.parse(newest.time) > MAX_LAG_MS) return null;
  if (frames.length < Math.ceil(expectedTimes.length / 2)) return null;
  return frames;
}

/** Leichte Fassung, solange sie den sichtbaren Ausschnitt ganz abdeckt. */
export function satelliteImageVariant(view: SatelliteBounds, compact: SatelliteBounds): SatelliteVariant {
  const inside = view[0] >= compact[0] && view[1] >= compact[1] && view[2] <= compact[2] && view[3] <= compact[3];
  return inside ? "compact" : "wide";
}

/** Reihenfolge des Nachladens: sichtbarer Zeitschritt, dann in Abspielrichtung und zurück. */
export function satelliteLoadOrder(count: number, active: number): number[] {
  if (count <= 0) return [];
  const start = Math.min(Math.max(active, 0), count - 1);
  const order = [start];
  for (let d = 1; order.length < count; d++) {
    for (const i of [(start + d) % count, (start - d + count) % count]) {
      if (!order.includes(i)) order.push(i);
    }
  }
  return order;
}
