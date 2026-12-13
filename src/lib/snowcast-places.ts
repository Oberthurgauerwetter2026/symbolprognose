import { OBERTHURGAU_PLACES } from "@/data/oberthurgau-places";
import { REFERENCE_PEAKS } from "@/data/reference-cities";
import { haversineKm, type LatLon, type Sample } from "./snowcast";

// Keep town and larger/medium village tiers only. Oberaach is explicitly
// requested for orientation although the map puts it in its smaller tier.
const SNOWCAST_VILLAGES = OBERTHURGAU_PLACES.filter((place) => (place.minZoom ?? Infinity) <= 11.5 || place.name === "Oberaach");

/** Orientation only: nearby villages do not change the route or model samples. */
export function nearbySnowcastPlace(point: LatLon, stops: LatLon[]): string | null {
  let name: string | null = null, distance = 2.5;
  for (const place of [...stops, ...SNOWCAST_VILLAGES]) {
    if (!place.name) continue;
    const d = haversineKm(point, place);
    if (d < distance) { distance = d; name = place.name; }
  }
  return name;
}

/** Project known peaks onto the route, never invent peaks from terrain bumps.
 * A nearby summit stays explicitly lateral; its elevation is not route terrain. */
export function snowcastPeaks(samples: Sample[]) {
  return REFERENCE_PEAKS.flatMap((peak) => {
    let best: { km: number; distance: number } | null = null;
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1]!, b = samples[i]!;
      const scale = Math.cos(peak.lat * Math.PI / 180);
      const dx = (b.lon - a.lon) * scale, dy = b.lat - a.lat;
      const length2 = dx * dx + dy * dy;
      if (!length2) continue;
      const f = ((peak.lon - a.lon) * scale * dx + (peak.lat - a.lat) * dy) / length2;
      if (f < 0 || f > 1) continue;
      const distance = haversineKm(peak, { lat: a.lat + dy * f, lon: a.lon + (b.lon - a.lon) * f });
      if (distance <= 2.5 && (!best || distance < best.distance)) best = { km: a.km + (b.km - a.km) * f, distance };
    }
    return best ? [{ name: peak.name, elev: peak.elev, ...best, lateral: best.distance > 0.5 }] : [];
  }).sort((a, b) => a.km - b.km);
}