import { OBERTHURGAU_PLACES } from "@/data/oberthurgau-places";
import { haversineKm, type LatLon } from "./snowcast";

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