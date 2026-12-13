import { OBERTHURGAU_PLACES } from "@/data/oberthurgau-places";
import { haversineKm, type LatLon } from "./snowcast";

/** Orientation only: nearby villages do not change the route or model samples. */
export function nearbySnowcastPlace(point: LatLon, stops: LatLon[]): string | null {
  let name: string | null = null, distance = 2.5;
  for (const place of [...stops, ...OBERTHURGAU_PLACES]) {
    if (!place.name) continue;
    const d = haversineKm(point, place);
    if (d < distance) { distance = d; name = place.name; }
  }
  return name;
}