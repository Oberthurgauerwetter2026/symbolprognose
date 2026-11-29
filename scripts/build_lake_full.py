"""Erzeugt src/data/lake-full.json: der ganze Bodensee (Obersee + Untersee,
swisstopo/BAFU VECTOR25) vereinigt mit der bisherigen Seefläche lake.json,
als eine einzige Fläche für die App-Karten.

    python3 scripts/build_lake_full.py   (benötigt shapely)
"""
import json, urllib.parse, urllib.request
from pathlib import Path
from shapely.geometry import shape, mapping
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
API = "https://api3.geo.admin.ch/rest/services/api/MapServer/find"

def lake(name):
    q = urllib.parse.urlencode({"layer": "ch.bafu.vec25-seen", "searchText": name, "searchField": "name",
                                "returnGeometry": "true", "sr": "4326", "geometryFormat": "geojson"})
    with urllib.request.urlopen(f"{API}?{q}", timeout=60) as r:
        res = json.load(r)["results"]
    return [shape(f["geometry"]).buffer(0) for f in res if f["properties"]["name"] == name]

parts = lake("Bodensee") + lake("Untersee")
old = json.loads((ROOT / "src/data/lake.json").read_text())
parts += [shape(f["geometry"]).buffer(0) for f in old["features"]]
# Kleiner Puffer schliesst Haarspalten zwischen den Quellen, dann wieder zurück.
merged = unary_union([p.buffer(0.0004) for p in parts]).buffer(-0.0004).simplify(0.00012, preserve_topology=True)
geo = json.loads(json.dumps(mapping(merged)))
def rnd(c):
    return [round(c[0], 5), round(c[1], 5)] if isinstance(c[0], (int, float)) else [rnd(x) for x in c]
geo["coordinates"] = rnd(geo["coordinates"])
out = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"name": "Bodensee"}, "geometry": geo}]}
(ROOT / "src/data/lake-full.json").write_text(json.dumps(out, separators=(",", ":")))
print(geo["type"], len(json.dumps(geo)), "bytes", merged.bounds, "parts", len(getattr(merged, "geoms", [merged])))
