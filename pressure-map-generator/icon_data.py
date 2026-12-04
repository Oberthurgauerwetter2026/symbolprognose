"""ICON global fields for the front analysis, straight from DWD Open Data.

The native icosahedral cells (about 13 km) are averaged into boxes of the
analysis grid; nothing is interpolated. Wet-bulb potential temperature is
computed on the native cells and then averaged, because it is the conserved
quantity. Cells whose pressure level lies below the ground (surface pressure
lower than the level) are left out of the mean.

Only `box_index`, `box_mean` and `plan_runs` are pure; the rest
talks to opendata.dwd.de.
"""

from __future__ import annotations

import bz2
import datetime as dt
import hashlib
import os
import sys
import time
import urllib.error
import urllib.request

import numpy as np

BASE = "https://opendata.dwd.de/weather/nwp/v1/m/icon/p"
LEVELS = (925, 850, 700)
NATIVE_KM = 13.0
# Analysis grid: map extent plus a rim for smoothing and derivatives
# (the reference asks for nsmooth + 2 boxes around the area of interest).
GRID = {"west": -37.0, "east": 57.0, "south": 20.0, "north": 82.0, "step": 0.5}
# Grid of the published map: isobars, 850 hPa temperature and precipitation.
MAP_GRID = {"west": -25.0, "east": 45.0, "south": 30.0, "north": 70.0, "step": 1.25}
PRECIP_HALF_H = 3    # precipitation of the map: from this many hours before to after the valid time
MIN_SHARE = 0.5      # share of a box's cells that must lie above ground
MAX_STEP_H = 78      # hourly ICON global output ends here
RUN_HOURS = (0, 6, 12, 18)


def grid_axes(grid=GRID):
    cols = int(round((grid["east"] - grid["west"]) / grid["step"])) + 1
    rows = int(round((grid["north"] - grid["south"]) / grid["step"])) + 1
    lon = grid["west"] + grid["step"] * np.arange(cols)
    lat = grid["south"] + grid["step"] * np.arange(rows)
    return lon, lat


def box_index(clon, clat, grid=GRID):
    """Box number (row * cols + col, latitude ascending) per cell, -1 outside."""
    lon, lat = grid_axes(grid)
    cols, rows = len(lon), len(lat)
    c = np.floor((np.asarray(clon) - grid["west"]) / grid["step"] + 0.5).astype(int)
    r = np.floor((np.asarray(clat) - grid["south"]) / grid["step"] + 0.5).astype(int)
    inside = (c >= 0) & (c < cols) & (r >= 0) & (r < rows)
    return np.where(inside, r * cols + c, -1), (rows, cols)


def box_mean(values, index, shape, min_share=MIN_SHARE):
    """Mean of the valid cells per box; NaN where too few cells are valid."""
    n = shape[0] * shape[1]
    inside = index >= 0
    idx = index[inside]
    val = np.asarray(values, dtype=float)[inside]
    ok = np.isfinite(val)
    total = np.bincount(idx, minlength=n).astype(float)
    good = np.bincount(idx[ok], minlength=n).astype(float)
    summed = np.bincount(idx[ok], weights=val[ok], minlength=n)
    with np.errstate(invalid="ignore", divide="ignore"):
        mean = summed / good
        share = good / total
    mean[(total == 0) | (share < min_share)] = np.nan
    return mean.reshape(shape)


def plan_runs(valid: dt.datetime, now: dt.datetime, max_step=MAX_STEP_H):
    """Model runs that can hold `valid`, newest first, as (run time, step h)."""
    run = now.replace(minute=0, second=0, microsecond=0)
    run -= dt.timedelta(hours=run.hour % 6)
    out = []
    for _ in range(8):
        step = int(round((valid - run).total_seconds() / 3600))
        if 0 <= step <= max_step:
            out.append((run, step))
        run -= dt.timedelta(hours=6)
    return out


def _url(run: dt.datetime, step: int | None, var: str, level: int | None):
    # DWD v1: parameter first, WMO isobaric level type 100, pressure in Pa.
    # Geometry is time-invariant but supplied at step zero of each run.
    pressure = f"/lvt1/100/lv1/{level * 100}" if level is not None else ""
    stamp = run.strftime("%Y-%m-%dT%H%%3A00")
    hour = 0 if step is None else step
    return f"{BASE}/{var.upper()}{pressure}/r/{stamp}/s/PT{hour:03d}H00M.grib2"


def _cache_path(url: str, cache: str | None):
    # All v1 fields share the same basename; the complete URL identifies a field.
    return os.path.join(cache, hashlib.sha256(url.encode()).hexdigest() + ".grib2") if cache else None


def _download(url: str, cache: str | None, tries=3):
    path = _cache_path(url, cache)
    if path and os.path.exists(path):
        with open(path, "rb") as fh:
            return fh.read()
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=120) as res:
                body = res.read()
            break
        except urllib.error.HTTPError as err:
            if err.code == 404 or attempt == tries - 1:
                raise
        except OSError:
            if attempt == tries - 1:
                raise
        time.sleep(3 * (attempt + 1))
    if path:
        os.makedirs(cache, exist_ok=True)
        with open(path, "wb") as fh:
            fh.write(body)
    return body


PARALLEL = 8          # simultaneous downloads; one after the other took over seven minutes on the build runner


def _prefetch(urls, cache):
    """Downloads several files at once; returns {url: bytes}. The first error is raised."""
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=PARALLEL) as pool:
        return dict(zip(urls, pool.map(lambda u: _download(u, cache), urls)))


def _values(url: str, cache: str | None, body: bytes | None = None):
    import eccodes
    raw = body if body is not None else _download(url, cache)
    # v1 publishes raw GRIB2; retained legacy compressed files remain readable.
    gid = eccodes.codes_new_from_message(bz2.decompress(raw) if raw.startswith(b"BZh") else raw)
    try:
        return eccodes.codes_get_values(gid)
    finally:
        eccodes.codes_release(gid)


def _exists(run, step):
    # The last file a run publishes for a step: 700 hPa wind.
    req = urllib.request.Request(_url(run, step, "v", 700), method="HEAD")
    try:
        with urllib.request.urlopen(req, timeout=30):
            return True
    except OSError:
        return False


class IconSource:
    """Binned ICON fields per valid time; cell geometry is read once."""

    def __init__(self, now=None, cache=None, grid=GRID):
        self.now = now or dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
        self.cache, self.grid = cache, grid
        self.index = self.shape = None
        self.map_index = self.map_shape = None

    def _geometry(self, run):
        if self.index is None:
            clon = _values(_url(run, None, "clon", None), self.cache)
            clat = _values(_url(run, None, "clat", None), self.cache)
            self.index, self.shape = box_index(clon, clat, self.grid)
            self.map_index, self.map_shape = box_index(clon, clat, MAP_GRID)

    def fields(self, valid: dt.datetime, surface=(), run=None):
        """{'run', 'step', 'levels': {hPa: {'thetaw','u','v'}}} or None.

        surface: extra single-level fields (e.g. 'pmsl') under 'surface'."""
        from front_analysis import theta_w
        plan = plan_runs(valid, self.now)
        if run is not None:      # same run as another field of the map, or nothing
            plan = [(r, st) for r, st in plan if r == run]
        for run, step in plan:
            if not _exists(run, step):
                continue
            try:
                got = self._load(run, step, valid, theta_w)
                got["surface"] = {var: box_mean(_values(_url(run, step, var, None), self.cache), self.index, self.shape, 0.0)
                                  for var in surface}
                return got
            except urllib.error.HTTPError as err:
                if err.code != 404:     # a run still being published: take the one before
                    raise
        return None

    def _load(self, run, step, valid, theta_w):
        self._geometry(run)
        urls = [_url(run, step, "ps", None)] + [_url(run, step, var, lev) for lev in LEVELS for var in ("t", "relhum", "u", "v")]
        started = time.time()
        got = _prefetch(urls, self.cache)
        loaded = time.time()

        def read(var, lev=None):
            url = _url(run, step, var, lev)
            return _values(url, self.cache, got.pop(url))

        ps = read("ps") / 100.0
        levels = {}
        for lev in LEVELS:
            above = ps >= lev
            t = read("t", lev) - 273.15
            rh = read("relhum", lev)
            tw = np.where(above, theta_w(t, rh, float(lev)), np.nan)
            u = np.where(above, read("u", lev), np.nan)
            v = np.where(above, read("v", lev), np.nan)
            levels[lev] = {k: box_mean(a, self.index, self.shape) for k, a in (("thetaw", tw), ("u", u), ("v", v))}
        # Where the time goes decides whether the step fits its limit on the build runner.
        print(f"[icon] {run:%d.%m. %H} UTC +{step} h: Laden {loaded - started:.0f} s, Rechnen {time.time() - loaded:.0f} s", file=sys.stderr)
        return {"run": run, "step": step, "valid": valid, "levels": levels}

    def map_grids(self, run: dt.datetime, step: int):
        """Sea-level pressure (hPa), 850 hPa temperature (deg C) and the precipitation sum
        (mm) from PRECIP_HALF_H hours before to after the valid time, all from one run,
        as box means on the map grid, rows from north to south. None if the run cannot
        give the full precipitation window."""
        lo, hi = step - PRECIP_HALF_H, step + PRECIP_HALF_H
        if lo < 0 or hi > MAX_STEP_H:
            return None
        self._geometry(run)
        urls = {"pmsl": _url(run, step, "pmsl", None), "t": _url(run, step, "t", 850),
                "lo": _url(run, lo, "tot_prec", None), "hi": _url(run, hi, "tot_prec", None)}
        got = _prefetch(list(urls.values()), self.cache)
        raw = {k: _values(u, self.cache, got[u]) for k, u in urls.items()}

        def grid(values):
            mean = box_mean(values, self.map_index, self.map_shape, 0.0)[::-1]
            return {"values": [None if not np.isfinite(v) else round(float(v), 2) for v in mean.ravel()],
                    "cols": int(self.map_shape[1]), "rows": int(self.map_shape[0])}

        valid = run + dt.timedelta(hours=step)
        return {"model": "ICON global (DWD Open Data)", "run": run.isoformat(), "step_h": step, "valid": valid.isoformat(),
                "precip_from": (valid - dt.timedelta(hours=PRECIP_HALF_H)).isoformat(),
                "precip_to": (valid + dt.timedelta(hours=PRECIP_HALF_H)).isoformat(),
                "pressure": grid(raw["pmsl"] / 100.0), "t850": grid(raw["t"] - 273.15),
                # tot_prec is accumulated since the start of the run: the difference is the window's sum.
                "precip": grid(np.maximum(raw["hi"] - raw["lo"], 0.0))}
