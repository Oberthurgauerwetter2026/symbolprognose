"""Datenzugriff für den Vergleich ICON-CH1 (Hybrid) ↔ ICON-D2 (echte 15-Minuten-Felder).
ICON-D2: DWD-Originaldateien (GRIB2, natives Dreiecksgitter, volle Genauigkeit; nur ~24 h abrufbar)
oder das offene Open-Meteo-Archiv (gleiche Felder, auf 0.1 mm gerundet; ~1 Woche). ICON-CH1: Open-Meteo-Archiv."""
import os, time, numpy as np, requests
from datetime import datetime, timedelta, timezone
UTC = timezone.utc
BBOX = {"min_lat": 46.6, "max_lat": 48.6, "min_lon": 7.4, "max_lon": 11.6}
NLAT, NLON = map(int, os.environ.get("GRID", "66x96").split("x"))   # Standard: Raster der heutigen Live-Prognose (ICON-CH1)
LATS = np.linspace(BBOX["min_lat"], BBOX["max_lat"], NLAT); LONS = np.linspace(BBOX["min_lon"], BBOX["max_lon"], NLON)
DWD = "https://opendata.dwd.de/weather/nwp/v1/m/icon-d2/p"
S3 = "https://openmeteo.s3.amazonaws.com"
S = requests.Session()
def get(url, path):
    if os.path.exists(path): return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for k in range(5):
        try:
            r = S.get(url, timeout=120)
            if r.status_code == 200:
                open(path + ".part", "wb").write(r.content); os.replace(path + ".part", path); return path
            err = RuntimeError(f"{r.status_code} {url}")
            if r.status_code == 404: break
        except Exception as e: err = e
        time.sleep(2)
    raise err
def grib(path):
    import eccodes
    with open(path, "rb") as fh:
        h = eccodes.codes_grib_new_from_file(fh)
        try:
            eccodes.codes_set(h, "missingValue", -9999.0)
            v = np.asarray(eccodes.codes_get_values(h), dtype=np.float32)
        finally: eccodes.codes_release(h)
    v[v == -9999.0] = np.nan
    return v
def dwd(var, run, minutes):
    """run: datetime; minutes seit Laufbeginn."""
    step = f"PT{minutes // 60:03d}H{minutes % 60:02d}M"
    url = f"{DWD}/{var}/r/{run:%Y-%m-%dT%H}%3A00/s/{step}.grib2"
    return grib(get(url, f"dl/dwd/{run:%Y%m%dT%H}/{var}_{step}.grib2"))
def om(model, run, valid, var):
    import omfiles
    p = get(f"{S3}/data_spatial/{model}/{run:%Y/%m/%d/%H%M}Z/{valid:%Y-%m-%dT%H%M}.om", f"dl/om/{model}/{run:%Y%m%dT%H}/{valid:%Y%m%dT%H%M}.om")
    r = omfiles.OmFileReader(p).get_child_by_name(var)
    return np.asarray(r[...], dtype=np.float32).squeeze()
_idx = {}
def d2_cells():
    """Nächste ICON-D2-Zelle je Rasterpunkt (wie Open-Meteo: nächster Gitterpunkt)."""
    if "d2" not in _idx:
        from scipy.spatial import cKDTree
        import omfiles
        p = get(f"{S3}/data/dwd_icon_d2_native/static/coordinates.om", "dl/om/d2_coordinates.om"); r = omfiles.OmFileReader(p)
        la = np.asarray(r.get_child_by_name("lat")[...]).squeeze(); lo = np.asarray(r.get_child_by_name("lon")[...]).squeeze()
        c = np.cos(np.radians(47.6)); LA, LO = np.meshgrid(LATS, LONS, indexing="ij")
        _, i = cKDTree(np.c_[la, lo * c]).query(np.c_[LA.ravel(), LO.ravel() * c]); _idx["d2"] = i; _idx["d2ll"] = (la, lo)
    return _idx["d2"]
def ch1_cells():
    if "ch1" not in _idx:
        from scipy.spatial import cKDTree
        from pyproj import Transformer, CRS
        tr = Transformer.from_crs(CRS.from_proj4("+proj=ob_tran +o_proj=longlat +o_lon_p=0 +o_lat_p=43 +lon_0=10 +R=6371229 +no_defs"), "EPSG:4326", always_xy=True)
        X, Y = np.meshgrid(-6.46 + 0.01 * np.arange(1089), -4.06 + 0.01 * np.arange(705)); lo, la = tr.transform(X, Y)
        c = np.cos(np.radians(47.6)); LA, LO = np.meshgrid(LATS, LONS, indexing="ij")
        _, i = cKDTree(np.c_[la.ravel(), lo.ravel() * c]).query(np.c_[LA.ravel(), LO.ravel() * c]); _idx["ch1"] = i
    return _idx["ch1"]
def dew(t, rh):
    a, b = 17.625, 243.04; g = np.log(np.clip(rh, 1, 100) / 100) + a * t / (b + t); return b * g / (a - g)
