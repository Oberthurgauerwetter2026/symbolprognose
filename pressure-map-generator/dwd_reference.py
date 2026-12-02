"""DWD surface analyses (Bodenanalyse Nordatlantik/Europa) as reference fronts.

The charts are published as PNG on DWD Open Data for about two days, four per
day (00, 06, 12, 18 UTC). They carry no coordinates: the projection (polar
stereographic, central meridian 10 E) was fitted once against the coastlines
and is checked on every chart, because a changed layout would silently shift
every reference front. Fronts are read by colour (red warm, blue cold, violet
occluded; alternating red and blue is a stationary front).

Source: Deutscher Wetterdienst, Open Data (GeoNutzV / CC BY 4.0).
Pure: `project`, `unproject`, `resolve_types`; the rest reads images or the web.
"""

from __future__ import annotations

import functools
import json
import os
import re
import urllib.request

import numpy as np

CHARTS = "https://opendata.dwd.de/weather/charts/analysis/"
PATTERN = re.compile(r'href="(Z__C_EDZW_(\d{14})_tka01(?:%2C|,)ana_bwkman_dwdna_O_000000_000000_(\d{12})_WV12\.png)"')
SOURCE = "Deutscher Wetterdienst, Bodenanalyse (DWD Open Data)"
SIZE = (4389, 3114)                                   # pixels of the chart the fit belongs to
PROJECTION = (2792.6495, -616.9530, 6618.1991, 10.0)   # pole x, pole y, scale, central meridian
CELL = 14              # px: coloured pixels are gathered per cell
MIN_PIXELS = 12        # coloured pixels a cell needs
MIN_SYSTEM = 8         # cells a connected group needs (drops letters and stray symbols)
MIN_AGREEMENT = 0.93   # share of test points whose land/sea state matches the chart
SYMBOL_PX = 10         # front symbols sit beside the line and pull the cell centre
HERE = os.path.dirname(os.path.abspath(__file__))


def project(lon, lat, p=PROJECTION):
    x0, y0, k, l0 = p
    rho = k * np.tan(np.pi / 4 - np.radians(lat) / 2)
    d = np.radians(np.asarray(lon, float) - l0)
    return x0 + rho * np.sin(d), y0 + rho * np.cos(d)


def unproject(x, y, p=PROJECTION):
    x0, y0, k, l0 = p
    dx, dy = np.asarray(x, float) - x0, np.asarray(y, float) - y0
    lat = 90 - 2 * np.degrees(np.arctan(np.hypot(dx, dy) / k))
    return l0 + np.degrees(np.arctan2(dx, dy)), lat


def km_per_px(lat=50.0):
    (x1, x2), (y1, y2) = project([10.0, 10.0], np.array([lat, lat + 1.0]))
    return 111.2 / float(np.hypot(x2 - x1, y2 - y1))


def inside_chart(lon, lat, margin_px=40):
    """True where a point lies on the chart sheet."""
    x, y = project(lon, lat)
    return (x >= margin_px) & (x < SIZE[0] - margin_px) & (y >= margin_px) & (y < SIZE[1] - margin_px)


def list_charts(html=None):
    """{term 'YYYYMMDDHH': (issued, url)}; the newest issue of a term wins."""
    if html is None:
        with urllib.request.urlopen(CHARTS, timeout=60) as res:
            html = res.read().decode("utf8", "replace")
    out = {}
    for name, issued, valid in PATTERN.findall(html):
        term = valid[:10]
        if term not in out or issued > out[term][0]:
            out[term] = (issued, CHARTS + name)
    return out


@functools.lru_cache(maxsize=1)
def _land_points():
    from matplotlib.path import Path
    with open(os.path.join(HERE, "data", "europe-countries.json"), encoding="utf8") as fh:
        data = json.load(fh)
    lon, lat = np.meshgrid(np.arange(-24, 44.01, 0.5), np.arange(31, 69.01, 0.5))
    pts = np.column_stack([lon.ravel(), lat.ravel()])
    land = np.zeros(len(pts), bool)
    for ft in data["features"]:
        g = ft["geometry"]
        for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
            ring = np.array(poly[0])
            if len(ring) < 4:
                continue
            box = ((pts[:, 0] >= ring[:, 0].min()) & (pts[:, 0] <= ring[:, 0].max())
                   & (pts[:, 1] >= ring[:, 1].min()) & (pts[:, 1] <= ring[:, 1].max()))
            if box.any():
                land[box] |= Path(ring).contains_points(pts[box])
    keep = inside_chart(pts[:, 0], pts[:, 1])
    return pts[keep], land[keep]


def check_georeference(rgb):
    """Does the fitted projection still put the coastlines where the chart draws them?

    Returns agreement (0..1) of land/sea at test points, the pixel shift that
    would fit best, and that shift in km: the positional uncertainty of the sheet.
    """
    h, w = rgb.shape[:2]
    if (w, h) != SIZE:
        return {"usable": False, "reason": f"Kartenformat {w}x{h} statt {SIZE[0]}x{SIZE[1]}", "agreement": None,
                "shift_px": None, "shift_km": None}
    sea = (rgb[..., 2].astype(int) - rgb[..., 0].astype(int)) > 15
    pts, land = _land_points()
    x, y = project(pts[:, 0], pts[:, 1])

    def score(dx, dy):
        xi, yi = np.round(x + dx).astype(int), np.round(y + dy).astype(int)
        ok = (xi >= 0) & (xi < w) & (yi >= 0) & (yi < h)
        return float(np.mean(sea[yi[ok], xi[ok]] != land[ok]))

    base = score(0, 0)
    best = max(((score(dx, dy), -abs(dx) - abs(dy), dx, dy) for dx in range(-12, 13, 3) for dy in range(-12, 13, 3)))
    shift = float(np.hypot(best[2], best[3]))
    usable = base >= MIN_AGREEMENT
    return {"usable": usable, "reason": None if usable else "Küstenlinien passen nicht zur Projektion",
            "agreement": round(base, 4), "shift_px": [int(best[2]), int(best[3])],
            "shift_km": round(shift * km_per_px(), 1)}


def resolve_types(lon, lat, colour, system, km=250.0):
    """Colour to front type: mixed red and blue along one system is a stationary front."""
    from front_analysis import gcd_km
    lon, lat = np.asarray(lon, float), np.asarray(lat, float)
    colour, system = np.asarray(colour, dtype=object), np.asarray(system)
    out = colour.copy()
    for i in range(len(lon)):
        if colour[i] == "occluded":
            continue
        near = (system == system[i]) & (colour != "occluded") & (gcd_km(lon[i], lat[i], lon, lat) <= km)
        share = np.mean(colour[near] == "warm")
        if 0.25 <= share <= 0.75:
            out[i] = "stationary"
    return out


def extract(rgb):
    """Reference front points: lon, lat, colour, type, system (connected line group)."""
    from scipy import ndimage as ndi
    a = rgb[..., :3].astype(int)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    masks = {"warm": (r > 170) & (g < 90) & (b < 90), "cold": (b > 170) & (r < 90) & (g < 110),
             "occluded": (r > 190) & (b > 190) & (g < 180) & (g > 60)}
    label, _ = ndi.label(ndi.binary_dilation(masks["warm"] | masks["cold"] | masks["occluded"], iterations=9))
    rows = []
    for name, m in masks.items():
        ys, xs = np.nonzero(m)
        key = (ys // CELL) * 100000 + xs // CELL
        order = np.argsort(key)
        key, ys, xs = key[order], ys[order], xs[order]
        _, start, count = np.unique(key, return_index=True, return_counts=True)
        for s, c in zip(start, count):
            if c >= MIN_PIXELS:
                y, x = ys[s:s + c].mean(), xs[s:s + c].mean()
                rows.append((x, y, name, int(label[int(y), int(x)])))
    sizes = {}
    for row in rows:
        sizes[row[3]] = sizes.get(row[3], 0) + 1
    rows = [row for row in rows if sizes[row[3]] >= MIN_SYSTEM]
    if not rows:
        return {"lon": np.zeros(0), "lat": np.zeros(0), "colour": np.zeros(0, object), "type": np.zeros(0, object),
                "system": np.zeros(0, int)}
    lon, lat = unproject(np.array([q[0] for q in rows]), np.array([q[1] for q in rows]))
    colour = np.array([q[2] for q in rows], dtype=object)
    system = np.array([q[3] for q in rows])
    return {"lon": lon, "lat": lat, "colour": colour, "type": resolve_types(lon, lat, colour, system), "system": system}


def uncertainty_km(georef):
    """Positional uncertainty of a reference point: cell size, symbol offset and sheet shift."""
    px = float(np.hypot(CELL / 2, SYMBOL_PX))
    return round(px * km_per_px() + (georef.get("shift_km") or 0.0), 1)


def to_geojson(ref, meta):
    feats = []
    for system in np.unique(ref["system"]):
        for kind in ("cold", "warm", "stationary", "occluded"):
            m = (ref["system"] == system) & (ref["type"] == kind)
            if m.any():
                feats.append({"type": "Feature", "properties": {"type": kind, "system": int(system)},
                              "geometry": {"type": "MultiPoint", "coordinates": [
                                  [round(float(a), 3), round(float(b), 3)] for a, b in zip(ref["lon"][m], ref["lat"][m])]}})
    return {"type": "FeatureCollection", "properties": {"source": SOURCE, **meta}, "features": feats}


def from_geojson(geo):
    lon, lat, kind, system = [], [], [], []
    for ft in geo["features"]:
        for a, b in ft["geometry"]["coordinates"]:
            lon.append(a), lat.append(b), kind.append(ft["properties"]["type"]), system.append(ft["properties"]["system"])
    return {"lon": np.array(lon, float), "lat": np.array(lat, float), "type": np.array(kind, dtype=object),
            "system": np.array(system, int)}


def read_png(body: bytes):
    import io
    from PIL import Image
    return np.asarray(Image.open(io.BytesIO(body)).convert("RGB"))
