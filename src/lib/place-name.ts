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
const VILLAGE_REACH_M = 1500;

type NominatimResult = { lat?: string | number; lon?: string | number; addresstype?: string; address?: Record<string, unknown> } | null;

function addressText(data: unknown, key: string): string | null {
  const value = (data as NominatimResult)?.address?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function nodeDistance(data: unknown, lat: number, lon: number): number | null {
  const result = data as NominatimResult;
  const nodeLat = Number(result?.lat);
  const nodeLon = Number(result?.lon);
  return Number.isFinite(nodeLat) && Number.isFinite(nodeLon) ? distanceMeters(lat, lon, nodeLat, nodeLon) : null;
}

/** Stadt, Dorf oder Gemeinde der Adresse, ohne Weiler. */
export function nominatimLargerName(data: unknown): string | null {
  return addressText(data, 'city') ?? addressText(data, 'town') ?? addressText(data, 'village') ?? addressText(data, 'municipality');
}

/** Name aus einer Nominatim-Antwort (zoom 14). Ein Weiler zählt nur, wenn sein Ortspunkt wirklich nahe liegt. */
export function nominatimPlaceName(data: unknown, lat: number, lon: number): string | null {
  const larger = nominatimLargerName(data);
  const hamlet = addressText(data, 'hamlet');
  const distance = nodeDistance(data, lat, lon);
  if (hamlet && distance !== null && distance <= HAMLET_REACH_M) return withParent(hamlet, larger);
  return larger ?? addressText(data, 'suburb') ?? addressText(data, 'county');
}

/**
 * Die grobe Antwort (zoom 14) beschreibt den nächsten Ortspunkt, nicht die Position: liegt dieser Weiler oder
 * dieses Dorf zu weit weg, gehört auch das mitgelieferte grössere Dorf zu ihm und nicht zum Standort.
 */
export function nominatimNeedsFineLookup(data: unknown, lat: number, lon: number): boolean {
  const distance = nodeDistance(data, lat, lon);
  if (distance === null) return false;
  if (addressText(data, 'hamlet')) return distance > HAMLET_REACH_M;
  return (data as NominatimResult)?.addresstype === 'village' && distance > VILLAGE_REACH_M;
}

export function nominatimReverseUrl(lat: number, lon: number, zoom = 14): URL {
  const url = new URL('https://nominatim.openstreetmap.org/reverse');
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lon));
  url.searchParams.set('zoom', String(zoom));
  url.searchParams.set('accept-language', 'de');
  return url;
}

/** Kuratierte Region plus nachgeladene Umgebung; ohne Umgebungsliste bleibt die Region allein. */
async function knownPlaces(): Promise<Place[]> {
  try {
    const { SURROUNDING_PLACES } = await import('@/data/surrounding-places');
    return [...OBERTHURGAU_PLACES, ...SURROUNDING_PLACES];
  } catch { return OBERTHURGAU_PLACES; }
}

/**
 * Ortsname zu einer Position: Ortslisten ohne Anfrage, sonst OpenStreetMap. Zeigt die grobe Antwort auf einen
 * entfernten Nachbarort, entscheidet eine zweite, strassengenaue Anfrage über das Dorf des Standorts.
 */
export async function resolvePlaceName(lat: number, lon: number, signal?: AbortSignal): Promise<string | null> {
  const local = localPlaceName(lat, lon, await knownPlaces());
  if (local) return local;
  const init: RequestInit = signal ? { signal } : {};
  const coarseResponse = await fetch(nominatimReverseUrl(lat, lon), init);
  if (!coarseResponse.ok) return null;
  const coarse: unknown = await coarseResponse.json();
  const coarseName = nominatimPlaceName(coarse, lat, lon);
  if (!nominatimNeedsFineLookup(coarse, lat, lon)) return coarseName;
  try {
    const fineResponse = await fetch(nominatimReverseUrl(lat, lon, 16), init);
    if (fineResponse.ok) return nominatimLargerName(await fineResponse.json()) ?? coarseName;
  } catch { /* grobe Antwort bleibt */ }
  return coarseName;
}
