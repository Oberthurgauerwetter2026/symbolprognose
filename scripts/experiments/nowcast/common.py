import sys, os, io, json, time
sys.path.insert(0, '/dev-server/scripts')
import numpy as np, requests
from datetime import datetime, timedelta, timezone
import ingest_radar as ir
STAC = "https://data.geo.admin.ch/api/stac/v1/collections/ch.meteoschweiz.ogd-radar-precip/items"
_items = {}
global_items = _items
def day_assets(day):
    if day not in _items:
        f = requests.get(f"{STAC}/{day}-ch", timeout=30).json()
        m = {}
        for k, a in f["assets"].items():
            if k.lower().startswith("rzc"):
                ts = ir.parse_ts_from_filename(k)
                if ts: m[ts] = a["href"]
        _items[day] = m
    return _items[day]
def radar(ts):
    """mm/h im Raster 200x420 (Zeile 0 = Norden)."""
    p = f"cache/{ts:%Y%m%d%H%M}.npy"
    if os.path.exists(p): return np.load(p)
    href = day_assets(ts.strftime("%Y%m%d")).get(ts)
    if not href: return None
    for a in range(3):
        try:
            buf = requests.get(href, timeout=40).content; break
        except Exception: time.sleep(1)
    vals, meta = ir.read_h5_grid(buf)
    mm, _ = ir._to_mmh(vals, meta, "precip")
    g = ir.sample_to_bbox(mm, meta).astype(np.float32)
    g = np.nan_to_num(g, nan=0.0); g[g < 0] = 0
    os.makedirs("cache", exist_ok=True); np.save(p, g)
    return g
