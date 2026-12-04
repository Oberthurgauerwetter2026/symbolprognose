"""Baut src/data/surrounding-places.ts: OSM-Orte bis 10 km ausserhalb der Region (nur Ortserkennung).

Aufruf: python3 scripts/build_surrounding_places.py   (braucht shapely und Netz zu einer Overpass-Instanz)
"""
import json, math, re, urllib.parse, urllib.request
from pathlib import Path
from shapely.affinity import scale
from shapely.geometry import Point, shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
QUERY = '[out:json][timeout:60];node["place"~"^(city|town|village|hamlet)$"]["name"](47.36,9.02,47.75,9.66);out body;'
HOSTS = ["https://overpass.private.coffee/api/interpreter", "https://overpass-api.de/api/interpreter"]
MARGIN_KM = 10
KX, KY = math.cos(math.radians(47.55)) * 111.32, 110.57


def fetch():
    for host in HOSTS:
        try:
            req = urllib.request.Request(host, urllib.parse.urlencode({"data": QUERY}).encode(),
                                         {"User-Agent": "OberthurgauerWetter/1.0"})
            return json.load(urllib.request.urlopen(req, timeout=120))["elements"]
        except Exception as error:  # nächste Instanz versuchen
            print(host, error)
    raise SystemExit("Keine Overpass-Instanz erreichbar; bestehende Datei bleibt unverändert.")


def main():
    features = json.loads((ROOT / "src/data/region.json").read_text())["features"]
    region = scale(unary_union([shape(f["geometry"]).buffer(0) for f in features]), xfact=KX, yfact=KY, origin=(0, 0))
    rows = []
    for el in fetch():
        tags = el["tags"]
        d = region.distance(Point(el["lon"] * KX, el["lat"] * KY))
        if d == 0 or d > MARGIN_KM:  # innerhalb der Region gilt die kuratierte Liste
            continue
        population = int(re.sub(r"\D", "", tags.get("population", "0")) or 0)
        kind = tags["place"]
        tier = 10.5 if kind in ("city", "town") else (11.5 if population >= 2500 else 12) if kind == "village" else 13.5
        rows.append((tier, tags["name"].strip(), round(el["lat"], 5), round(el["lon"], 5)))
    rows.sort()
    lines = [
        "// Orte rund um den Oberthurgau (bis 10 km ausserhalb der Region), aus OSM place=city/town/village/hamlet.",
        "// Erzeugt mit scripts/build_surrounding_places.py. Nur für die Ortserkennung (lib/place-name.ts, nachgeladen),",
        "// nie für Kartenbeschriftungen: dort gilt weiterhin allein oberthurgau-places.ts.",
        "// Tier wie dort: Stadt 10.5 · grosses Dorf 11.5 · Dorf 12 · Weiler 13.5",
        "",
        "import type { Place } from './oberthurgau-places';",
        "",
        "export const SURROUNDING_PLACES: Place[] = [",
    ]
    lines += [f"  {{ name: {json.dumps(n, ensure_ascii=False)}, lat: {la}, lon: {lo}, minZoom: {t} }}," for t, n, la, lo in rows]
    (ROOT / "src/data/surrounding-places.ts").write_text("\n".join(lines + ["];", ""]))
    print(len(rows), "Orte geschrieben")


if __name__ == "__main__":
    main()
