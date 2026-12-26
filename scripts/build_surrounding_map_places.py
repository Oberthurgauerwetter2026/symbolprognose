"""Baut src/data/surrounding-map-places.py: OSM-Orte bis 20 km ausserhalb der Region, nur fuer Kartenbeschriftungen.

Aufruf: python3 scripts/build_surrounding_map_places.py   (braucht Netz zu einer Overpass-Instanz)
"""
import json, math, re, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BBOX = (47.25, 8.75, 47.85, 9.75)
QUERY = ('[out:json][timeout:90];node["place"~"^(city|town|village)$"]["name"]'
         f'({BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]});out body;')
HOSTS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"]
MARGIN_KM = 20
KX, KY = math.cos(math.radians(47.55)) * 111.32, 110.57

# Vom Nutzer ausdruecklich gestrichen: Konstanz, und die kleinen Kur- und Bezirksorte der deutschen Seite.
EXCLUDED = ("Konstanz", "Wangen", "Isny", "Biberach", "Sigmaringen", "Pfullendorf",
            "Stockach", "Waldshut", "Lindau", "Ueberlingen", "Überlingen")

# Tier wie in oberthurgau-places.ts: Stadt 10.5 · grosses Dorf 11.5 · Dorf 12 · Weiler 13.5
def tier_for(kind: str, population: int) -> float:
    if kind in ("city", "town"):
        return 10.5
    if kind == "village":
        return 11.5 if population >= 2500 else 12
    return 13.5


def fetch():
    for host in HOSTS:
        try:
            req = urllib.request.Request(host, urllib.parse.urlencode({"data": QUERY}).encode(),
                                         {"User-Agent": "OberthurgauerWetter/1.0"})
            return json.load(urllib.request.urlopen(req, timeout=180))["elements"]
        except Exception as error:  # naechste Instanz versuchen
            print(host, error)
    raise SystemExit("Keine Overpass-Instanz erreichbar; bestehende Datei bleibt unveraendert.")


def to_km(lon, lat):
    return lon * KX, lat * KY


def polygon_rings(features):
    """[(aussenring, [loechern])] in km-Koordinaten."""
    out = []
    for f in features:
        geom = f["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        for poly in polys:
            rings = [[to_km(*pt[:2]) for pt in ring] for ring in poly]
            out.append((rings[0], rings[1:]))
    return out


def in_ring(point, ring):
    x, y = point
    hit = False
    for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1]):
        if (y0 > y) != (y1 > y):
            hit ^= x < (x1 - x0) * (y - y0) / (y1 - y0) + x0
    return hit


def inside(point, polygons):
    return any(in_ring(point, ext) and not any(in_ring(point, hole) for hole in holes)
               for ext, holes in polygons)


def ring_distance(point, ring):
    px, py = point
    best = math.inf
    for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1]):
        dx, dy = x1 - x0, y1 - y0
        length = dx * dx + dy * dy
        t = 0 if length == 0 else max(0, min(1, ((px - x0) * dx + (py - y0) * dy) / length))
        best = min(best, math.hypot(px - (x0 + t * dx), py - (y0 + t * dy)))
    return best


def distance(point, polygons):
    return min(ring_distance(point, ext) for ext, _ in polygons)


def main():
    features = json.loads((ROOT / "src/data/region.json").read_text())["features"]
    polygons = polygon_rings(features)

    best = {}
    for el in fetch():
        tags = el["tags"]
        name = tags["name"].strip()
        if not name or name.startswith(EXCLUDED):
            continue
        point = to_km(el["lon"], el["lat"])
        if inside(point, polygons):
            continue  # innerhalb der Region gilt die kuratierte Liste
        d = distance(point, polygons)
        if d == 0 or d > MARGIN_KM:
            continue
        population = int(re.sub(r"\D", "", tags.get("population", "0")) or 0)
        row = (tier_for(tags["place"], population), name, round(el["lat"], 5), round(el["lon"], 5), -population)
        # gleicher Name: den bevoelkerungsreichsten Ort behalten
        if name not in best or row < best[name]:
            best[name] = row

    rows = sorted((t, n, la, lo) for t, n, la, lo, _ in best.values())
    lines = [
        f"// Orte rund um den Oberthurgau (bis {MARGIN_KM} km ausserhalb der Region), aus OSM place=city/town/village.",
        "// Erzeugt mit scripts/build_surrounding_map_places.py. Nur fuer Kartenbeschriftungen beim Hineinzoomen",
        "// (components/maps/city-markers.tsx); die Ortserkennung nutzt weiterhin surrounding-places.ts.",
        "// Tier wie dort: Stadt 10.5 · grosses Dorf 11.5 · Dorf 12",
        "",
        "import type { Place } from './oberthurgau-places';",
        "",
        "export const SURROUNDING_MAP_PLACES: Place[] = [",
    ]
    lines += [f"  {{ name: {json.dumps(n, ensure_ascii=False)}, lat: {la}, lon: {lo}, minZoom: {t} }}," for t, n, la, lo in rows]
    (ROOT / "src/data/surrounding-map-places.ts").write_text("\n".join(lines + ["];", ""]))
    print(len(rows), "Orte geschrieben")
    for t in sorted({r[0] for r in rows}):
        print(" ", t, sum(1 for r in rows if r[0] == t))


if __name__ == "__main__":
    main()
