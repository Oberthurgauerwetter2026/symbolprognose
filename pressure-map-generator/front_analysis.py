"""Objective front analysis for the Europe pressure map.

Method: Hewson (1998) as implemented by Sansom & Catto (2024, GMD 17, 6137)
in https://github.com/phil-sansom/front_id (MIT licence). The steps and their
order follow that reference code:

  1. wet-bulb potential temperature at 850 hPa (Bolton 1980, Davies-Jones 2008)
  2. n passes of a five-point smoother on theta-w and the wind
  3. gradient |grad theta-w|, thermal front parameter
     TFP = grad(theta-w) . grad|grad theta-w| / |grad theta-w|
     and the front locator TFL = laplacian |grad theta-w|
  4. zero contours of the locator over the whole field ("line first")
  5. masking along the lines with TFP < K1 and |grad theta-w| (+ adjustment)
     > K2, short breaks bridged within the search radius, short lines dropped
  6. type from the wind component along grad|grad theta-w| (front speed)

Additions for the chart (not part of the reference): 850 hPa below the terrain
is masked and filled from its surroundings, very short stretches of one type
join their longer neighbour, and a front must already exist near the same
place three hours earlier. Occlusions are not analysed.

Everything except `main` is pure so it can be tested with synthetic fields.
"""

from __future__ import annotations

import argparse
import json
import math
import sys

import numpy as np

RADIUS = 6371000.0  # m, as in the reference

# Reference calibration (ERA-Interim, 0.75 degree grid).
REF_STEP_DEG = 0.75
REF_NSMOOTH = 8

DEFAULTS = {
    "thresh_t": -1.5e-11,   # K m-2, thermal front parameter (reference default)
    "thresh_g": 7.3e-6,     # K m-1, adjusted gradient (reference default)
    "minlength": 500.0,     # km; the reference uses 250, a chart shows synoptic fronts
    "searchrad": 170.0,     # km (reference default)
    "speed": 1.5,           # m s-1 front speed that separates stationary fronts
    "min_part_km": 400.0,   # shortest stretch of one type within a front
    "max_elevation": 1300.0,  # m; 850 hPa lies below ground above this
    "edge_cells": 2,        # rim of the grid without usable second derivatives
    "hook_km": 150.0,       # an end piece this long that bends away by more than hook_deg is cut
    "hook_deg": 60.0,
    "duplicate_km": 250.0,  # a weaker line running this close alongside a stronger one is dropped
    "duplicate_share": 0.5,
    "persist_km": 300.0,    # a front point is persistent this close to an earlier front
    "persist_share": 0.5,   # share of persistent points a front needs
    "nsmooth": None,        # None: scaled from the grid spacing
}


def nsmooth_for(step_deg: float) -> int:
    """Passes that give the same physical smoothing length as the reference."""
    return max(1, round(REF_NSMOOTH * (REF_STEP_DEG / step_deg) ** 2))


def theta_w(t_c, rh_pct, p_hpa: float = 850.0):
    """Wet-bulb potential temperature (K), same formulae as the reference."""
    t = np.asarray(t_c, dtype=float) + 273.15
    rh = np.clip(np.asarray(rh_pct, dtype=float), 1.0, 100.0)
    c, a, b, es_c = 273.15, 17.67, 243.5, 6.112
    kappa = 287.04 / 1005.7
    es = es_c * np.exp(a * (t - c) / (t - c + b))
    e = rh / 100.0 * es
    ln = np.log(e / es_c)
    td = c + b * ln / (a - ln)
    r = 0.622 * e / (p_hpa - e)
    tl = 1.0 / (1.0 / (td - 56.0) + np.log(t / td) / 800.0) + 56.0
    theta_l = t * (1000.0 / (p_hpa - e)) ** kappa * (t / tl) ** (0.28 * r)
    theta_e = theta_l * np.exp((3036.0 / tl - 1.78) * r * (1.0 + 0.448 * r))
    x = theta_e / c
    num = 7.101574 - 20.68208 * x + 16.11182 * x**2 + 2.574631 * x**3 - 5.205688 * x**4
    den = 1.0 - 3.552497 * x + 3.781782 * x**2 - 0.6899655 * x**3 - 0.5929340 * x**4
    return theta_e - np.exp(num / den)


def smooth_2d(z, n: int):
    """n passes of the five-point mean; edges use the neighbours that exist."""
    z = np.asarray(z, dtype=float).copy()
    count = np.full(z.shape, 5.0)
    count[0, :] -= 1
    count[-1, :] -= 1
    count[:, 0] -= 1
    count[:, -1] -= 1
    for _ in range(n):
        p = np.pad(z, 1)
        z = (p[1:-1, 1:-1] + p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / count
    return z


def fill_missing(z):
    """Fills NaN cells from their surroundings (masked terrain, data gaps)."""
    z = np.asarray(z, dtype=float).copy()
    for _ in range(max(z.shape)):
        nan = np.isnan(z)
        if not nan.any():
            break
        p = np.pad(z, 1, constant_values=np.nan)
        stack = np.stack([p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]])
        ok = ~np.isnan(stack)
        cnt = ok.sum(axis=0)
        mean = np.where(ok, stack, 0.0).sum(axis=0) / np.maximum(cnt, 1)
        fill = nan & (cnt > 0)
        if not fill.any():
            break
        z[fill] = mean[fill]
    return z


def _d1(f, axis, h):
    return np.gradient(f, h, axis=axis)


def _d2(f, axis, h):
    f = np.moveaxis(f, axis, 0)
    out = np.empty_like(f)
    out[1:-1] = (f[2:] - 2.0 * f[1:-1] + f[:-2]) / h**2
    out[0], out[-1] = out[1], out[-2]
    return np.moveaxis(out, 0, axis)


def thermal_fields(lon, lat, thetaw, u, v, nsmooth: int):
    """Fields on a grid [lat ascending, lon ascending]; SI units (K, m, s)."""
    lon, lat = np.asarray(lon, float), np.asarray(lat, float)
    dd = math.pi / 180.0
    dlon, dlat = lon[1] - lon[0], lat[1] - lat[0]
    dy = RADIUS * dd                                   # m per degree latitude
    dx = (RADIUS * np.cos(dd * lat) * dd)[:, None]     # m per degree longitude

    tw = smooth_2d(thetaw, nsmooth)
    us, vs = smooth_2d(u, nsmooth), smooth_2d(v, nsmooth)

    dtdx = _d1(tw, 1, dlon) / dx
    dtdy = _d1(tw, 0, dlat) / dy
    mag = np.hypot(dtdx, dtdy)
    mag_safe = np.where(mag == 0, np.nan, mag)

    dmdx = _d1(mag, 1, dlon) / dx
    dmdy = _d1(mag, 0, dlat) / dy
    tfp = (dtdx * dmdx + dtdy * dmdy) / mag_safe
    tfl = _d2(mag, 1, dlon) / dx**2 + _d2(mag, 0, dlat) / dy**2

    magmag = np.hypot(dmdx, dmdy)
    magmag_safe = np.where(magmag == 0, np.nan, magmag)
    # Gradient inside the baroclinic zone (Hewson 1998), with the reference's
    # length of one degree of longitude.
    maggrad = mag + (1.0 / math.sqrt(2.0)) * dx * magmag
    # Positive: the wind blows from the warm edge into the baroclinic zone.
    frspeed = (us * dmdx + vs * dmdy) / magmag_safe
    return {"thetaw": tw, "dtdx": dtdx, "dtdy": dtdy, "grad": mag, "tfp": tfp,
            "tfl": tfl, "maggrad": maggrad, "frspeed": frspeed}


def gcd_km(lon1, lat1, lon2, lat2):
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dl = np.radians(np.asarray(lon2) - np.asarray(lon1))
    a = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2) ** 2
    return 2 * RADIUS / 1000.0 * np.arcsin(np.sqrt(np.clip(a, 0, 1)))


def line_km(x, y):
    return float(gcd_km(x[:-1], y[:-1], x[1:], y[1:]).sum()) if len(x) > 1 else 0.0


def zero_contours(lon, lat, tfl):
    from contourpy import contour_generator
    return [(l[:, 0], l[:, 1]) for l in contour_generator(x=lon, y=lat, z=tfl).lines(0.0) if len(l) > 1]


def sampler(lon, lat, field):
    """Bilinear interpolation at (lon, lat) points."""
    from scipy.interpolate import RegularGridInterpolator
    f = RegularGridInterpolator((lat, lon), field, bounds_error=False, fill_value=np.nan)
    return lambda x, y: f(np.column_stack([y, x]))


def extract_fronts(contours, sample, opts, usable=None):
    """Masks the locator lines and bridges short breaks (reference extract_fronts).

    Returns (fronts, rejected); each entry holds x, y and the sampled fields.
    """
    fronts, rejected = [], []
    for x, y in contours:
        vals = {k: s(x, y) for k, s in sample.items()}
        ok = (vals["tfp"] < opts["thresh_t"]) & (vals["maggrad"] > opts["thresh_g"])
        if usable is not None:
            ok &= usable(x, y)
        idx = np.flatnonzero(ok)
        if len(idx) == 0:
            rejected.append({"x": x, "y": y, "reason": "schwach"})
            continue
        groups, cur = [], [idx[0]]
        for a, b in zip(idx[:-1], idx[1:]):
            if b == a + 1:
                cur.append(b)
                continue
            gap = np.arange(a + 1, b + 1)
            if np.all(gcd_km(x[a], y[a], x[gap], y[gap]) <= opts["searchrad"]):
                cur.extend(gap.tolist())      # break ignored, line continues
            else:
                groups.append(cur)
                rejected.append({"x": x[a:b + 1], "y": y[a:b + 1], "reason": "schwach"})
                cur = [b]
        groups.append(cur)
        for g in groups:
            g = np.asarray(g)
            lo, hi = trim_hooks(x[g], y[g], opts["hook_km"], opts["hook_deg"])
            g = g[lo:hi + 1]
            f = {"x": x[g], "y": y[g], **{k: v[g] for k, v in vals.items()}}
            if line_km(f["x"], f["y"]) < opts["minlength"]:
                rejected.append({"x": f["x"], "y": f["y"], "reason": "kurz"})
            else:
                fronts.append(f)
    return fronts, rejected


def trim_hooks(x, y, hook_km, hook_deg):
    """Index range without end pieces that hook away from the line."""
    lo, hi = 0, len(x) - 1

    def bearing(a, b):
        return math.atan2(y[b] - y[a], (x[b] - x[a]) * math.cos(math.radians((y[a] + y[b]) / 2)))

    def walk(start, step, km):
        i, d = start, 0.0
        while lo <= i + step <= hi and d < km:
            d += float(gcd_km(x[i], y[i], x[i + step], y[i + step]))
            i += step
        return i if d >= km else None

    for step in (1, -1):
        for _ in range(6):
            end = lo if step == 1 else hi
            mid = walk(end, step, hook_km)
            far = None if mid is None else walk(mid, step, 2 * hook_km)
            if far is None:
                break
            diff = abs(bearing(end, mid) - bearing(mid, far))
            diff = min(diff, 2 * math.pi - diff)
            if math.degrees(diff) <= hook_deg:
                break
            if step == 1:
                lo = mid
            else:
                hi = mid
    return lo, hi


def merge_short_runs(types, cum_km, min_km):
    """Stretches shorter than min_km take the type of their longer neighbour."""
    out = list(types)
    for _ in range(len(out)):
        runs, i = [], 0
        while i < len(out):
            j = i
            while j + 1 < len(out) and out[j + 1] == out[i]:
                j += 1
            runs.append((i, j, cum_km[min(len(out) - 1, j + 1)] - cum_km[i]))
            i = j + 1
        short = [k for k, r in enumerate(runs) if r[2] < min_km]
        if len(runs) < 2 or not short:
            break
        k = min(short, key=lambda q: runs[q][2])
        prev = runs[k - 1] if k > 0 else None
        nxt = runs[k + 1] if k + 1 < len(runs) else None
        into = nxt if prev is None else prev if nxt is None else (prev if prev[2] >= nxt[2] else nxt)
        for q in range(runs[k][0], runs[k][1] + 1):
            out[q] = out[into[0]]
    return out


def classify(front, opts):
    """Splits a front into cold / warm / stationary parts by its front speed."""
    x, y, sp = front["x"], front["y"], front["frspeed"]
    cum = np.concatenate([[0.0], np.cumsum(gcd_km(x[:-1], y[:-1], x[1:], y[1:]))])
    # Running mean over about 300 km keeps single points from flipping the type.
    sm = np.array([np.nanmean(sp[np.abs(cum - c) <= 150.0]) for c in cum])
    sm = np.where(np.isnan(sm), 0.0, sm)
    types = ["cold" if s < -opts["speed"] else "warm" if s > opts["speed"] else "stationary" for s in sm]
    types = merge_short_runs(types, cum, opts["min_part_km"])
    # Warm air to the left (+1) or right (-1) of the line direction.
    tx = np.gradient(x) * np.cos(np.radians(y))
    ty = np.gradient(y)
    warm_left = tx * front["dtdy"] - ty * front["dtdx"]
    parts, i = [], 0
    while i < len(types):
        j = i
        while j + 1 < len(types) and types[j + 1] == types[i]:
            j += 1
        to = min(len(types) - 1, j + 1)   # share the joint with the next part
        warm = 1 if np.nansum(warm_left[i:j + 1]) >= 0 else -1
        # Symbols point the way the front moves: cold fronts into the warm air,
        # warm fronts into the cold air; stationary: triangles on the warm side.
        side = -warm if types[i] == "warm" else warm
        parts.append({
            "type": types[i], "side": side,
            "points": [[round(float(a), 3), round(float(b), 3)] for a, b in zip(x[i:to + 1], y[i:to + 1])],
            "speed": round(float(np.mean(sm[i:j + 1])), 2),
            "gradient": round(float(np.nanmean(front["maggrad"][i:j + 1]) * 1e5), 2),
            "length_km": round(float(cum[to] - cum[i])),
        })
        i = j + 1
    return parts


def persistent_share(front, earlier, radius_km):
    if not earlier:
        return 0.0
    ex = np.concatenate([e["x"] for e in earlier])
    ey = np.concatenate([e["y"] for e in earlier])
    near = [np.min(gcd_km(px, py, ex, ey)) <= radius_km for px, py in zip(front["x"], front["y"])]
    return float(np.mean(near))


def drop_duplicates(fronts, opts):
    """Keeps the stronger of two lines that run alongside each other."""
    def weight(f):
        return line_km(f["x"], f["y"]) * float(np.nanmean(f["maggrad"]))
    kept, dropped = [], []
    for f in sorted(fronts, key=weight, reverse=True):
        if kept and persistent_share(f, kept, opts["duplicate_km"]) > opts["duplicate_share"]:
            dropped.append(f)
        else:
            kept.append(f)
    return kept, dropped


def _grid(g, cols, rows):
    a = np.array([np.nan if v is None else v for v in g["values"]], dtype=float).reshape(rows, cols)
    return a[::-1]  # north-first rows -> ascending latitude


def _candidates(grids, key, opts):
    cols, rows = grids["t850"]["cols"], grids["t850"]["rows"]
    west, north, step = grids["west"], grids["north"], grids["step"]
    lon = west + step * np.arange(cols)
    lat = (north - step * np.arange(rows))[::-1]
    src = grids if key is None else grids[key]
    t, rh = _grid(src["t850"], cols, rows), _grid(src["rh850"], cols, rows)
    u, v = _grid(src["u850"], cols, rows), _grid(src["v850"], cols, rows)
    for a in (t, rh, u, v):
        if np.isfinite(a).mean() < 0.9:
            raise ValueError("zu wenige 850-hPa-Werte")
    below = np.zeros(t.shape, bool)
    if grids.get("elevation") is not None:
        elev = _grid(grids["elevation"], cols, rows)
        if np.isfinite(elev).mean() >= 0.9:
            below = smooth_2d(fill_missing(elev), 1) > opts["max_elevation"]
    tw = theta_w(t, rh)
    tw[below] = np.nan
    u, v = u.copy(), v.copy()
    u[below] = np.nan
    v[below] = np.nan
    n = opts["nsmooth"] or nsmooth_for(step)
    fields = thermal_fields(lon, lat, fill_missing(tw), fill_missing(u), fill_missing(v), n)
    e = opts["edge_cells"]
    tfl = fields["tfl"].copy()
    tfl[:e], tfl[-e:], tfl[:, :e], tfl[:, -e:] = np.nan, np.nan, np.nan, np.nan
    contours = zero_contours(lon, lat, tfl)
    sample = {k: sampler(lon, lat, fields[k]) for k in ("tfp", "maggrad", "frspeed", "dtdx", "dtdy")}
    fronts, rejected = extract_fronts(contours, sample, opts)
    return {"lon": lon, "lat": lat, "fields": fields, "tfl": tfl, "contours": contours,
            "fronts": fronts, "rejected": rejected, "nsmooth": n, "below": below}


def analyse(grids, options=None):
    """grids: the generator's JSON (north-first rows). Returns (geojson, debug)."""
    opts = {**DEFAULTS, **(options or {})}
    now = _candidates(grids, None, opts)
    fronts = now["fronts"]
    if grids.get("earlier"):
        try:
            before = _candidates(grids, "earlier", {**opts, "minlength": opts["minlength"] / 2})["fronts"]
            kept = []
            for f in fronts:
                if persistent_share(f, before, opts["persist_km"]) >= opts["persist_share"]:
                    kept.append(f)
                else:
                    now["rejected"].append({"x": f["x"], "y": f["y"], "reason": "nicht beständig"})
            fronts = kept
        except ValueError:
            pass  # no usable earlier fields: keep the analysis of the valid time
    fronts, doubles = drop_duplicates(fronts, opts)
    now["rejected"] += [{"x": f["x"], "y": f["y"], "reason": "doppelt"} for f in doubles]
    features = []
    for f in fronts:
        for p in classify(f, opts):
            pts = p.pop("points")
            features.append({"type": "Feature", "properties": p,
                             "geometry": {"type": "LineString", "coordinates": pts}})
    geo = {"type": "FeatureCollection", "features": features,
           "properties": {"method": "Hewson 1998; Sansom & Catto 2024", "nsmooth": now["nsmooth"],
                          "thresh_t": opts["thresh_t"], "thresh_g": opts["thresh_g"]}}
    now["final"] = features
    return geo, now


def write_debug(debug, out_dir):
    """One PNG per analysis layer, so every decision can be followed."""
    import os
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    os.makedirs(out_dir, exist_ok=True)
    lon, lat, f = debug["lon"], debug["lat"], debug["fields"]
    colors = {"cold": "#0b63ce", "warm": "#d41414", "stationary": "#7a3fb0"}

    def panel(name, title, field=None, cmap="RdBu_r", sym=False, draw=None):
        fig, ax = plt.subplots(figsize=(12, 7))
        if field is not None:
            lim = np.nanpercentile(np.abs(field), 98) if sym else None
            m = ax.pcolormesh(lon, lat, field, cmap=cmap, shading="auto",
                              vmin=-lim if sym else None, vmax=lim)
            fig.colorbar(m, ax=ax, shrink=0.8)
        if draw:
            draw(ax)
        ax.set_title(title)
        ax.set_xlim(lon[0], lon[-1])
        ax.set_ylim(lat[0], lat[-1])
        fig.savefig(os.path.join(out_dir, name), dpi=80, bbox_inches="tight")
        plt.close(fig)

    def finals(ax):
        for ft in debug["final"]:
            c = np.array(ft["geometry"]["coordinates"])
            ax.plot(c[:, 0], c[:, 1], color=colors[ft["properties"]["type"]], lw=3)

    def candidates(ax):
        for x, y in debug["contours"]:
            ax.plot(x, y, color="#999999", lw=0.6)
        for fr in debug["fronts"]:
            ax.plot(fr["x"], fr["y"], color="black", lw=2)

    def rejected(ax):
        tone = {"schwach": "#bbbbbb", "kurz": "#e69500", "nicht beständig": "#c0007a", "doppelt": "#00a0a0"}
        for r in debug["rejected"]:
            ax.plot(r["x"], r["y"], color=tone[r["reason"]], lw=1.5)
        ax.plot([], [], color="#bbbbbb", label="TFP/Gradient unter Schwelle")
        ax.plot([], [], color="#e69500", label="zu kurz")
        ax.plot([], [], color="#c0007a", label="vor 3 h nicht vorhanden")
        ax.plot([], [], color="#00a0a0", label="läuft neben stärkerer Front")
        ax.legend(loc="lower left")

    panel("1-thetaw.png", "Theta-W 850 hPa (K), geglättet", f["thetaw"], draw=finals)
    panel("2-gradient.png", "|grad Theta-W| (K / 100 km)", f["grad"] * 1e5, cmap="viridis", draw=finals)
    panel("3-tfp.png", "Thermal Front Parameter (K / (100 km)²)", f["tfp"] * 1e10, sym=True, draw=finals)
    panel("4-tfl.png", "Thermal Front Locator, Nulllinien grau", debug["tfl"] * 1e15, sym=True, draw=candidates)
    panel("5-kandidaten.png", "Frontenkandidaten (schwarz) auf allen Nulllinien", draw=candidates)
    panel("6-verworfen.png", "Verworfene Kandidaten", draw=rejected)
    panel("7-final.png", "Klassifizierte Fronten", f["thetaw"], draw=finals)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--in", dest="src", required=True, help="grids JSON written by generate.mjs")
    ap.add_argument("--out", required=True, help="GeoJSON with the classified fronts")
    ap.add_argument("--debug", help="folder for the diagnostic PNG layers")
    a = ap.parse_args(argv)
    with open(a.src, encoding="utf8") as fh:
        grids = json.load(fh)
    geo, debug = analyse(grids)
    with open(a.out, "w", encoding="utf8") as fh:
        json.dump(geo, fh)
    kinds = [ft["properties"]["type"] for ft in geo["features"]]
    print(f"[fronts] {len(kinds)}: {', '.join(kinds)} (nsmooth {debug['nsmooth']})")
    if a.debug:
        write_debug(debug, a.debug)


if __name__ == "__main__":
    sys.exit(main())
