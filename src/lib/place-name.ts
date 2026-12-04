import { OBERTHURGAU_PLACES, type Place } from '@/data/oberthurgau-places';

/**
 * Ortsname zu einer Geräteposition: amtliche swisstopo-Flächen, bestätigt und verfeinert durch die Ortslisten,
 * ausserhalb der Schweiz Ortslisten und OpenStreetMap. Erkannt werden Städte, Dörfer und echte Weiler – keine
 * Stadtquartiere, Höfe oder Fluren.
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

export interface LocalPlace { name: string; place: Place }

/** Nächster Ort der Liste samt Anzeigename, in dessen Einzugsradius die Position liegt; null ausserhalb aller Orte. */
export function localPlace(lat: number, lon: number, places: Place[] = OBERTHURGAU_PLACES): LocalPlace | null {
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
  if (best.minZoom !== 13.5) return { name: best.name, place: best };
  let parent: Place | null = null;
  let parentDistance = Infinity;
  for (const place of places) {
    if ((place.minZoom ?? 99) > 12) continue;
    const d = distanceMeters(best.lat, best.lon, place.lat, place.lon);
    if (d < parentDistance) { parent = place; parentDistance = d; }
  }
  return { name: withParent(best.name, parent?.name), place: best };
}

export function localPlaceName(lat: number, lon: number, places: Place[] = OBERTHURGAU_PLACES): string | null {
  return localPlace(lat, lon, places)?.name ?? null;
}

/** Amtliche Namen, deren Fläche die Position enthält (swisstopo). */
export interface OfficialPlace {
  /** Siedlungen aus swissNAMES3D (Dörfer und Weiler mit eigener Siedlungsfläche). */
  settlements: string[];
  /** Ortsteile und Quartiere aus swissNAMES3D an derselben Stelle. */
  parts: string[];
  /** Ortschaft des amtlichen Ortschaftenverzeichnisses. */
  locality: string | null;
}

export const SWISSTOPO_NAMES = 'swisstopo swissNAMES3D';
export const SWISSTOPO_LOCALITY = 'swisstopo Ortschaftenverzeichnis';
export const LIST_PROVIDER = 'Ortsliste (OpenStreetMap)';
export const NOMINATIM_PROVIDER = 'OpenStreetMap Nominatim';
export interface ResolvedPlace { name: string; provider: string }

const NAMES_LAYER = 'ch.swisstopo.swissnames3d';
const LOCALITY_LAYER = 'ch.swisstopo-vd.ortschaftenverzeichnis_plz';

/** Punktabfrage bei geo.admin.ch: nur Flächen, die die Position enthalten, ohne Geometrie. */
export function swisstopoIdentifyUrl(lat: number, lon: number): URL {
  const url = new URL('https://api3.geo.admin.ch/rest/services/api/MapServer/identify');
  const point = `${lon},${lat}`;
  url.searchParams.set('geometryType', 'esriGeometryPoint');
  url.searchParams.set('geometry', point);
  url.searchParams.set('sr', '4326');
  // Ausdehnung null: die Namensebene antwortet sonst je nach Massstab gar nicht.
  url.searchParams.set('imageDisplay', '1,1,96');
  url.searchParams.set('mapExtent', `${point},${point}`);
  url.searchParams.set('tolerance', '0');
  url.searchParams.set('layers', `all:${NAMES_LAYER},${LOCALITY_LAYER}`);
  url.searchParams.set('returnGeometry', 'false');
  return url;
}

function cleanName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name && !name.includes('|') ? name : null;
}

/** Liest die swisstopo-Antwort; null, wenn sie keine Ortschaft und keine Siedlung nennt (Ausland, See). */
export function parseSwisstopoPlace(data: unknown): OfficialPlace | null {
  const results = (data as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return null;
  const settlements: string[] = [];
  const foreign: string[] = [];
  const parts: string[] = [];
  let locality: string | null = null;
  for (const entry of results as { layerBodId?: unknown; attributes?: Record<string, unknown> }[]) {
    const attributes = entry?.attributes;
    if (!attributes) continue;
    if (entry.layerBodId === LOCALITY_LAYER) { locality ??= cleanName(attributes['langtext']); continue; }
    if (entry.layerBodId !== NAMES_LAYER || attributes['objektklasse'] !== 'TLM_SIEDLUNGSNAME') continue;
    const name = cleanName(attributes['name']);
    if (!name) continue;
    const kind = attributes['objektart'];
    const list = kind === 'Ort' ? (attributes['namen_typ'] === 'Exonym' ? foreign : settlements) : parts;
    if (!list.includes(name)) list.push(name);
  }
  if (!settlements.length) settlements.push(...foreign);
  return locality || settlements.length ? { settlements, parts, locality } : null;
}

function sameName(a: string, b: string): boolean {
  return plainName(a).toLowerCase() === plainName(b).toLowerCase();
}

/**
 * Ortsname aus den amtlichen Flächen. Ein Ort der Liste zählt nur, wenn swisstopo ihn an dieser Stelle bestätigt
 * (als Siedlung, Ortsteil/Quartier oder Ortschaft) oder wenn die Position in keiner benannten Siedlung liegt und
 * ein Weiler unmittelbar daneben steht – der Einzugsradius eines Nachbardorfs entscheidet nie allein.
 */
export function officialPlaceName(official: OfficialPlace, candidate: LocalPlace | null): ResolvedPlace | null {
  const settlement = official.settlements.find(name => official.locality !== null && sameName(name, official.locality)) ?? official.settlements[0] ?? null;
  if (candidate) {
    const own = plainName(candidate.place.name);
    const confirmed = [...official.parts, ...official.settlements, ...(official.locality ? [official.locality] : [])].find(name => sameName(name, own));
    if (confirmed) {
      // Die Liste kennt den Zusatz («b. Amriswil», «TG») nicht immer: der amtliche Name der Siedlung geht vor.
      const name = official.parts.includes(confirmed) ? candidate.name : confirmed;
      const source = official.parts.includes(confirmed) || official.settlements.includes(confirmed) ? SWISSTOPO_NAMES : SWISSTOPO_LOCALITY;
      return { name, provider: `${source} + ${LIST_PROVIDER}` };
    }
    if (!settlement && candidate.place.minZoom === 13.5) return { name: candidate.name, provider: LIST_PROVIDER };
  }
  if (settlement) return { name: settlement, provider: SWISSTOPO_NAMES };
  return official.locality ? { name: official.locality, provider: SWISSTOPO_LOCALITY } : null;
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

const SWISSTOPO_TIMEOUT_MS = 2500;

/** Amtliche Namen an der Position; null bei Ausfall, Zeitüberschreitung oder ausserhalb der Schweiz. */
async function fetchOfficialPlace(lat: number, lon: number, signal?: AbortSignal): Promise<OfficialPlace | null> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, SWISSTOPO_TIMEOUT_MS);
  signal?.addEventListener('abort', abort);
  try {
    const response = await fetch(swisstopoIdentifyUrl(lat, lon), { signal: controller.signal });
    return response.ok ? parseSwisstopoPlace(await response.json()) : null;
  } catch { return null; }
  finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}

/**
 * Ortsname zu einer Position. In der Schweiz entscheiden die amtlichen Flächen von swisstopo (Siedlung, sonst
 * Ortschaft), verfeinert um bestätigte Dörfer und Weiler der Ortslisten. Ohne swisstopo-Antwort (Ausland, See,
 * Ausfall) gelten die Ortslisten und danach OpenStreetMap wie bisher.
 */
export async function resolvePlace(lat: number, lon: number, signal?: AbortSignal): Promise<ResolvedPlace | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const [official, places] = await Promise.all([fetchOfficialPlace(lat, lon, signal), knownPlaces()]);
  const candidate = localPlace(lat, lon, places);
  if (official) {
    const named = officialPlaceName(official, candidate);
    if (named) return named;
  }
  if (candidate) return { name: candidate.name, provider: LIST_PROVIDER };
  const init: RequestInit = signal ? { signal } : {};
  const coarseResponse = await fetch(nominatimReverseUrl(lat, lon), init);
  if (!coarseResponse.ok) return null;
  const coarse: unknown = await coarseResponse.json();
  const coarseName = nominatimPlaceName(coarse, lat, lon);
  const named = (name: string | null): ResolvedPlace | null => name ? { name, provider: NOMINATIM_PROVIDER } : null;
  if (!nominatimNeedsFineLookup(coarse, lat, lon)) return named(coarseName);
  try {
    const fineResponse = await fetch(nominatimReverseUrl(lat, lon, 16), init);
    if (fineResponse.ok) return named(nominatimLargerName(await fineResponse.json()) ?? coarseName);
  } catch { /* grobe Antwort bleibt */ }
  return named(coarseName);
}

export async function resolvePlaceName(lat: number, lon: number, signal?: AbortSignal): Promise<string | null> {
  return (await resolvePlace(lat, lon, signal))?.name ?? null;
}
