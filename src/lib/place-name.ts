import { OBERTHURGAU_PLACES, type Place } from '@/data/oberthurgau-places';

/**
 * Ortsname zu einer Geräteposition. Zuerst die kuratierte Oberthurgauer Ortsliste (ohne Netzwerk),
 * dann OpenStreetMap. Erkannt werden Städte, Dörfer und echte Weiler – keine Quartiere, Höfe oder Fluren.
 */

/** Einzugsradius in Metern je Stufe der Ortsliste; Stufen 13 (Quartier) und 14 (Hof/Flur) zählen nie. */
function reach(place: Place): number {
  const tier = place.minZoom ?? 99;
  if (tier <= 10.5) return 2000;
  if (tier <= 11.5) return 1200;
  if (tier <= 12.5) return 800;
  if (tier === 13.5) return 300;
  return 0;
}

export function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const x = (lon2 - lon1) * rad * Math.cos(((lat1 + lat2) / 2) * rad);
  const y = (lat2 - lat1) * rad;
  return Math.sqrt(x * x + y * y) * 6371000;
}

/** «Hagenwil b. Amriswil» → «Hagenwil», «Freidorf TG» → «Freidorf». */
function plainName(name: string): string {
  return name.replace(/\s+b\.\s.*$/, '').replace(/\s+[A-Z]{2}$/, '').trim();
}

export function withParent(hamlet: string, parent: string | null | undefined): string {
  const base = hamlet.trim();
  const larger = parent ? plainName(parent) : '';
  if (!larger || /\sb\.\s/.test(base) || plainName(base).toLowerCase() === larger.toLowerCase()) return base;
  return `${base} b. ${larger}`;
}

/** Nächster Ort der Liste, in dessen Einzugsradius die Position liegt; null ausserhalb aller Orte. */
export function localPlaceName(lat: number, lon: number, places: Place[] = OBERTHURGAU_PLACES): string | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best: Place | null = null;
  let bestScore = 1;
  for (const place of places) {
    const radius = reach(place);
    if (!radius) continue;
    // Anteil am Einzugsradius: ein Weiler gewinnt nur in seiner unmittelbaren Nähe gegen das grössere Dorf.
    const score = distanceMeters(lat, lon, place.lat, place.lon) / radius;
    if (score <= bestScore) { best = place; bestScore = score; }
  }
  if (!best) return null;
  if (best.minZoom !== 13.5) return best.name;
  let parent: Place | null = null;
  let parentDistance = Infinity;
  for (const place of places) {
    if ((place.minZoom ?? 99) > 12) continue;
    const d = distanceMeters(best.lat, best.lon, place.lat, place.lon);
    if (d < parentDistance) { parent = place; parentDistance = d; }
  }
  return withParent(best.name, parent?.name);
}

const HAMLET_REACH_M = 400;

/** Name aus einer Nominatim-Antwort (zoom 14). Ein Weiler zählt nur, wenn sein Ortspunkt wirklich nahe liegt. */
export function nominatimPlaceName(data: unknown, lat: number, lon: number): string | null {
  const result = data as { lat?: string | number; lon?: string | number; address?: Record<string, unknown> } | null;
  const address = result?.address ?? {};
  const text = (key: string) => {
    const value = address[key];
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  };
  const larger = text('city') ?? text('town') ?? text('village') ?? text('municipality');
  const hamlet = text('hamlet');
  const nodeLat = Number(result?.lat);
  const nodeLon = Number(result?.lon);
  if (hamlet && Number.isFinite(nodeLat) && Number.isFinite(nodeLon) &&
    distanceMeters(lat, lon, nodeLat, nodeLon) <= HAMLET_REACH_M) return withParent(hamlet, larger);
  return larger ?? text('suburb') ?? text('county');
}

export function nominatimReverseUrl(lat: number, lon: number): URL {
  const url = new URL('https://nominatim.openstreetmap.org/reverse');
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lon));
  url.searchParams.set('zoom', '14');
  url.searchParams.set('accept-language', 'de');
  return url;
}
