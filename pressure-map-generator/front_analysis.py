"""Objective front analysis for the Europe pressure map.

Method: Hewson (1998) as implemented by Sansom & Catto (2024, GMD 17, 6137)
in https://github.com/phil-sansom/front_id (MIT licence). The steps and their
order follow that reference code:

  1. wet-bulb potential temperature (Bolton 1980, Davies-Jones 2008)
  2. n passes of a five-point smoother on theta-w and the wind
  3. gradient |grad theta-w|, thermal front parameter
     TFP = grad(theta-w) . grad|grad theta-w| / |grad theta-w|
     and the front locator TFL = laplacian |grad theta-w|
  4. zero contours of the locator over the whole field ("line first")
  5. masking along the lines with TFP < K1 and |grad theta-w| (+ adjustment)
     > K2, short breaks bridged within the search radius, short lines dropped
  6. type from the wind component along grad|grad theta-w| (front speed)

Data: ICON global from DWD Open Data, native cells averaged into 0.5 degree
boxes with a rim around the map (icon_data.py). 850 hPa carries the analysis;
925 and 700 hPa describe the vertical structure.

Additions for the chart (not part of the reference, see FRONTS.md):
  - a pressure level below the ground is masked and filled from around it
  - a chart front needs a sharp core (double threshold); weaker stretches
    attached to a core stay
  - a front must already exist three hours earlier; its type also follows
    the displacement it actually made in six hours
  - end hooks are cut, very short stretches of one type join their neighbour,
    the weaker of two lines running side by side is dropped
  - occlusions are only flagged as candidates, never drawn

Everything except `main` is pure so it can be tested with synthetic fields.
"""

from __future__ import annotations

import argparse
import json
import math
import sys

import numpy as np

RADIUS = 6378137.0  # m, as in the reference

# Reference calibration (ERA-Interim, 0.75 degree grid).
REF_STEP_DEG = 0.75
REF_NSMOOTH = 8

DEFAULTS = {
    "thresh_t": -1.5e-11,   # K m-2, thermal front parameter (reference default)
    "thresh_g": 7.3e-6,     # K m-1, adjusted gradient (reference default)
    "minlength": 500.0,     # km; the reference uses 250, a chart shows synoptic fronts
    "searchrad": 170.0,     # km (reference default)
    "speed": 1.5,           # m s-1 front speed that separates stationary fronts (reference default)
    "core_t": -1.1e-10,     # K m-2, mean TFP a front must reach over core_km somewhere
    "core_km": 400.0,
    "core_keep": 0.75,      # share of core_t that is enough for a front that had a core before
    "rescue_km": 2000.0,    # fewer km of fronts than this inside the map: the sharpest lines without core are drawn
    "rescue_core": 0.55,    # share of core_t such a line needs at least ...
    "rescue_share": 0.75,   # ... and share of the sharpest such line's core
    "min_part_km": 400.0,   # shortest stretch of one type within a front
    "edge_cells": None,     # rim without usable derivatives; None: nsmooth + 2 as in the reference
    "hook_km": 150.0,       # an end piece this long that bends away by more than hook_deg is cut
    "hook_deg": 60.0,
    "duplicate_km": 250.0,  # a weaker line running this close alongside a stronger one is dropped
    "duplicate_share": 0.5,
    "persist_km": 300.0,    # a front point is persistent this close to an earlier front (100 km/h)
    "persist_share": 0.5,   # share of persistent points a front needs
    "persist_hours": 3.0,
    "move_hours": 6.0,      # span over which the actual displacement is measured
    "move_weight": 0.5,     # share of the measured displacement in the front speed
    "move_km": 450.0,       # farthest earlier front that counts as the same front
    "shallow_share": 0.7,   # a front without core stays where a sharp 925 hPa line runs along it
    "support_km": {925: 150.0, 700: 300.0},  # a line on that level this close supports the front
    "tongue_km": 500.0,     # occlusion: the warm air ends within this distance
    "tongue_k": 1.5,        # K theta-w drop behind the warm tongue, on 850 and 700 hPa
    "nsmooth": None,        # None: scaled from the grid spacing
}


# Raised with every change of the method; the hash covers the parameters, so a
# changed threshold is a new version in the archive even when this is forgotten.
VERSION = "2.1"


def version_id(opts=None) -> str:
    import hashlib
    blob = json.dumps({**DEFAULTS, **(opts or {})}, sort_keys=True, default=str)
    return f"{VERSION}+{hashlib.sha1(blob.encode()).hexdigest()[:8]}"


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
    vort = _d1(vs, 1, dlon) / dx - _d1(us, 0, dlat) / dy
    return {"thetaw": tw, "dtdx": dtdx, "dtdy": dtdy, "grad": mag, "tfp": tfp,
            "tfl": tfl, "maggrad": maggrad, "frspeed": frspeed, "vort": vort}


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


def cum_km(x, y):
    return np.concatenate([[0.0], np.cumsum(gcd_km(x[:-1], y[:-1], x[1:], y[1:]))])


def resample(x, y, km=25.0):
    """Points every `km` along the line."""
    d = cum_km(np.asarray(x, float), np.asarray(y, float))
    if d[-1] < km:
        return np.asarray(x[:1], float), np.asarray(y[:1], float)
    s = np.arange(0.0, d[-1], km)
    return np.interp(s, d, x), np.interp(s, d, y)


def cloud(fronts):
    """All fronts as one set of points every 25 km."""
    if not fronts:
        return np.zeros(0), np.zeros(0)
    pts = [resample(f["x"], f["y"]) for f in fronts]
    return np.concatenate([p[0] for p in pts]), np.concatenate([p[1] for p in pts])


def nearest(x, y, cx, cy):
    """Distance (km) and index of the nearest cloud point for every point."""
    if len(cx) == 0:
        return np.full(len(x), np.inf), np.zeros(len(x), int)
    d = gcd_km(np.asarray(x)[:, None], np.asarray(y)[:, None], cx[None, :], cy[None, :])
    return d.min(axis=1), d.argmin(axis=1)


def core_strength(front, core_km):
    """Sharpest mean TFP (positive number) over any stretch of core_km."""
    cum, tfp = cum_km(front["x"], front["y"]), -np.asarray(front["tfp"], float)
    if cum[-1] <= core_km:
        return float(np.nanmean(tfp))
    best = 0.0
    for c in cum[cum <= cum[-1] - core_km]:
        best = max(best, float(np.nanmean(tfp[(cum >= c) & (cum <= c + core_km)])))
    return best


def moved_speed(front, earlier, hours, max_km):
    """Speed (m/s) each point actually moved towards the cold air; NaN unknown.

    Same sign as the reference's front speed: positive is a warm front.
    """
    ex, ey = cloud(earlier)
    x, y = front["x"], front["y"]
    dist, j = nearest(x, y, ex, ey)
    out = np.full(len(x), np.nan)
    ok = dist <= max_km
    if not ok.any():
        return out
    east = np.radians(x[ok] - ex[j[ok]]) * np.cos(np.radians(y[ok])) * RADIUS
    north = np.radians(y[ok] - ey[j[ok]]) * RADIUS
    g = np.hypot(front["dtdx"][ok], front["dtdy"][ok])
    g = np.where(g == 0, np.nan, g)
    out[ok] = -(east * front["dtdx"][ok] + north * front["dtdy"][ok]) / g / (hours * 3600.0)
    return out


def running_mean(values, cum, half_km=150.0):
    out = np.array([np.nanmean(values[np.abs(cum - c) <= half_km]) if np.isfinite(values[np.abs(cum - c) <= half_km]).any() else np.nan
                    for c in cum])
    return out


def classify(front, opts, moved=None):
    """Splits a front into cold / warm / stationary parts by its front speed.

    The speed is the reference's wind component across the front; where the
    displacement over the last hours is known, the mean of both is used.
    """
    x, y = front["x"], front["y"]
    cum = cum_km(x, y)
    # Running mean over about 300 km keeps single points from flipping the type.
    sm = running_mean(np.asarray(front["frspeed"], float), cum)
    sm = np.where(np.isnan(sm), 0.0, sm)
    if moved is not None:
        mv = running_mean(np.asarray(moved, float), cum)
        w = opts["move_weight"]
        sm = np.where(np.isnan(mv), sm, (1.0 - w) * sm + w * mv)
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
        part = {
            "type": types[i], "side": side,
            "points": [[round(float(a), 3), round(float(b), 3)] for a, b in zip(x[i:to + 1], y[i:to + 1])],
            "speed": round(float(np.mean(sm[i:j + 1])), 2),
            "gradient": round(float(np.nanmean(front["maggrad"][i:j + 1]) * 1e5), 2),
            "length_km": round(float(cum[to] - cum[i])),
        }
        if front.get("weak"):
            part["weak"] = True     # stands in for a missing sharp front (rescue_weak)
        for key in ("support925", "support700", "occlusion"):
            if key in front:
                part[key] = round(float(np.mean(front[key][i:j + 1])), 2)
        parts.append(part)
        i = j + 1
    return parts


def persistent_share(front, earlier, radius_km):
    if not earlier:
        return 0.0
    ex, ey = cloud(earlier)
    return float(np.mean(nearest(front["x"], front["y"], ex, ey)[0] <= radius_km))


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


def select_cores(fronts, opts, earlier=None, low=None):
    """Chart fronts: a sharp core somewhere, nearly one where a core was before,
    or a sharp core in the 925 hPa line running along it (shallow front)."""
    need = -opts["core_t"]
    sharp_low = [f for f in (low or []) if core_strength(f, opts["core_km"]) >= need]
    had = [e for e in (earlier or []) if core_strength(e, opts["core_km"]) >= need]
    kept, weak = [], []
    for f in fronts:
        core = core_strength(f, opts["core_km"])
        stays = core >= need * opts["core_keep"] and persistent_share(f, had, opts["persist_km"]) >= opts["persist_share"]
        shallow = bool(sharp_low) and persistent_share(f, sharp_low, opts["support_km"][925]) >= opts["shallow_share"]
        (kept if core >= need or stays or shallow else weak).append(f)
    return kept, weak


def inside_km(front, box):
    """Length of a front inside box = (west, east, south, north)."""
    x, y = np.asarray(front["x"], float), np.asarray(front["y"], float)
    if len(x) < 2:
        return 0.0
    seg = gcd_km(x[:-1], y[:-1], x[1:], y[1:])
    mx, my = (x[:-1] + x[1:]) / 2, (y[:-1] + y[1:]) / 2
    return float(np.sum(seg[(mx >= box[0]) & (mx <= box[1]) & (my >= box[2]) & (my <= box[3])]))


def rescue_weak(kept, weak, opts, box):
    """Weak-gradient situations: no line reaches a sharp core although analysts
    still draw fronts. Then the sharpest lines without core stand in, marked weak.
    Returns (rescued, still weak); nothing is rescued while the map has fronts."""
    if opts["rescue_km"] is None or sum(inside_km(f, box) for f in kept) >= opts["rescue_km"]:
        return [], weak
    need = -opts["core_t"]
    inside = [f for f in weak if inside_km(f, box) >= opts["minlength"]]
    if not inside:
        return [], weak
    floor = max(opts["rescue_core"] * need,
                opts["rescue_share"] * max(core_strength(f, opts["core_km"]) for f in inside))
    rescued = [f for f in inside if core_strength(f, opts["core_km"]) >= floor]
    for f in rescued:
        f["weak"] = True
    return rescued, [f for f in weak if not any(f is r for r in rescued)]


def tongue_share(front, tw_fields, opts):
    """Share of level fields in which the warm air next to each point is only a tongue.

    tw_fields: samplers of smoothed theta-w. Behind a step-like front the warm
    air goes on; behind an occlusion theta-w drops again within tongue_km.
    """
    x, y = front["x"], front["y"]
    g = np.hypot(front["dtdx"], front["dtdy"])
    g = np.where(g == 0, np.nan, g)
    ux, uy = front["dtdx"] / g, front["dtdy"] / g       # towards the warm air
    flags = []
    for tw in tw_fields:
        crest = np.full(len(x), -np.inf)
        far = None
        for km in np.arange(0.0, opts["tongue_km"] + 1.0, 100.0):
            lat = y + np.degrees(km * 1000.0 * uy / RADIUS)
            lon = x + np.degrees(km * 1000.0 * ux / (RADIUS * np.cos(np.radians(y))))
            val = tw(lon, lat)
            if km <= opts["tongue_km"] / 2:
                crest = np.fmax(crest, val)
            far = val
        flags.append(crest - far >= opts["tongue_k"])
    return np.mean(np.array(flags, float), axis=0)


def level_candidates(lon, lat, level, opts, relaxed=False):
    """Locator lines and masked fronts of one level; level: thetaw, u, v with NaN below ground."""
    step = float(lon[1] - lon[0])
    n = opts["nsmooth"] or nsmooth_for(step)
    tw = np.asarray(level["thetaw"], float)
    if np.isfinite(tw).mean() < 0.6:
        raise ValueError("zu wenige Werte auf der Druckfläche")
    below = np.isnan(tw)
    fields = thermal_fields(lon, lat, fill_missing(tw), fill_missing(level["u"]), fill_missing(level["v"]), n)
    e = opts["edge_cells"] if opts["edge_cells"] is not None else n + 2
    e = min(e, (min(tw.shape) - 3) // 2)
    tfl = fields["tfl"].copy()
    tfl[:e], tfl[-e:], tfl[:, :e], tfl[:, -e:] = np.nan, np.nan, np.nan, np.nan
    contours = zero_contours(lon, lat, tfl)
    sample = {k: sampler(lon, lat, fields[k]) for k in ("tfp", "maggrad", "frspeed", "dtdx", "dtdy", "vort")}
    o = {**opts, "minlength": opts["minlength"] / 2} if relaxed else opts
    fronts, rejected = extract_fronts(contours, sample, o)
    return {"fields": fields, "tfl": tfl, "contours": contours, "fronts": fronts, "rejected": rejected,
            "nsmooth": n, "below": below, "edge": e}


def analyse(stack, options=None):
    """stack: lon, lat (ascending), 'now' {hPa: level}, optional 'earlier' and 'before'
    (same shape, persist_hours and move_hours older). Returns (geojson, debug)."""
    opts = {**DEFAULTS, **(options or {})}
    lon, lat = np.asarray(stack["lon"], float), np.asarray(stack["lat"], float)
    now = level_candidates(lon, lat, stack["now"][850], opts)
    rejected = now["rejected"]

    def older(key):
        try:
            return level_candidates(lon, lat, stack[key][850], opts, relaxed=True)["fronts"] if stack.get(key) else None
        except (ValueError, KeyError):
            return None     # no usable earlier fields: the analysis of the valid time stands

    earlier, before = older("earlier"), older("before")
    # Vertical structure: lines on 925 and 700 hPa, warm tongue on 850 and 700.
    others, tongues = {}, [sampler(lon, lat, now["fields"]["thetaw"])]
    for lev in (925, 700):
        try:
            others[lev] = level_candidates(lon, lat, stack["now"][lev], opts, relaxed=True)
        except (ValueError, KeyError):
            continue
    if 700 in others:
        tongues.append(sampler(lon, lat, others[700]["fields"]["thetaw"]))
    low = others[925]["fronts"] if 925 in others and opts["shallow_share"] is not None else None
    fronts, weak = select_cores(now["fronts"], opts, earlier, low)

    def persistent(cands):
        if earlier is None:
            return cands
        kept = []
        for f in cands:
            if persistent_share(f, earlier, opts["persist_km"]) >= opts["persist_share"]:
                kept.append(f)
            else:
                rejected.append({"x": f["x"], "y": f["y"], "reason": "nicht beständig"})
        return kept

    fronts = persistent(fronts)
    e = now["edge"]
    rescued, weak = rescue_weak(fronts, weak, opts, (lon[e], lon[-e - 1], lat[e], lat[-e - 1]))
    fronts += persistent(rescued)
    rejected += [{"x": f["x"], "y": f["y"], "reason": "ohne Kern"} for f in weak]
    fronts, doubles = drop_duplicates(fronts, opts)
    rejected += [{"x": f["x"], "y": f["y"], "reason": "doppelt"} for f in doubles]

    for f in fronts:
        for lev, cand in others.items():
            f[f"support{lev}"] = (nearest(f["x"], f["y"], *cloud(cand["fronts"]))[0] <= opts["support_km"][lev]).astype(float)
        if len(tongues) == 2:
            f["occlusion"] = ((tongue_share(f, tongues, opts) == 1.0) & (f["vort"] > 0)).astype(float)

    moving = before if before is not None else earlier
    hours = opts["move_hours"] if before is not None else opts["persist_hours"]
    features = []
    for f in fronts:
        moved = moved_speed(f, moving, hours, opts["move_km"] * hours / opts["move_hours"]) if moving else None
        for p in classify(f, opts, moved):
            pts = p.pop("points")
            features.append({"type": "Feature", "properties": p,
                             "geometry": {"type": "LineString", "coordinates": pts}})
    geo = {"type": "FeatureCollection", "features": features,
           "properties": {"method": "Hewson 1998; Sansom & Catto 2024", "version": version_id(options), "nsmooth": now["nsmooth"],
                          "step": float(lon[1] - lon[0]), "thresh_t": opts["thresh_t"], "thresh_g": opts["thresh_g"],
                          "core_t": opts["core_t"], "levels": [850] + sorted(others),
                          "temporal": [k for k, v in (("-3h", earlier), ("-6h", before)) if v is not None]}}
    now.update(final=features, rejected=rejected, lon=lon, lat=lat, others=others, kept=fronts)
    return geo, now


def write_debug(debug, out_dir):
    """One PNG per analysis layer, so every decision can be followed."""
    import os
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    os.makedirs(out_dir, exist_ok=True)
    lon, lat, f = debug["lon"], debug["lat"], debug["fields"]
    e = debug["edge"]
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
        ax.set_xlim(lon[e], lon[-e - 1])
        ax.set_ylim(lat[e], lat[-e - 1])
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
        tone = {"schwach": ("#bbbbbb", "TFP/Gradient unter Schwelle"), "kurz": ("#e69500", "zu kurz"),
                "ohne Kern": ("#7a5c00", "kein scharfer Kern"), "nicht beständig": ("#c0007a", "vor 3 h nicht vorhanden"),
                "doppelt": ("#00a0a0", "läuft neben stärkerer Front")}
        for r in debug["rejected"]:
            ax.plot(r["x"], r["y"], color=tone[r["reason"]][0], lw=1.5)
        for color, label in tone.values():
            ax.plot([], [], color=color, label=label)
        ax.legend(loc="lower left")

    def levels(ax):
        for lev, color in ((925, "#1a8f3c"), (700, "#e67700")):
            for fr in debug["others"].get(lev, {}).get("fronts", []):
                ax.plot(fr["x"], fr["y"], color=color, lw=1.5)
            ax.plot([], [], color=color, label=f"{lev} hPa")
        for fr in debug["kept"]:
            ax.plot(fr["x"], fr["y"], color="black", lw=2.5)
        ax.plot([], [], color="black", label="850 hPa, gezeichnet")
        ax.legend(loc="lower left")

    def occlusions(ax):
        finals(ax)
        for fr in debug["kept"]:
            m = fr.get("occlusion", np.zeros(len(fr["x"]))) == 1
            ax.scatter(fr["x"][m], fr["y"][m], s=30, color="#ff40ff", zorder=5)
        ax.scatter([], [], s=30, color="#ff40ff", label="Okklusionskandidat (nicht gezeichnet)")
        ax.legend(loc="lower left")

    panel("1-thetaw.png", "Theta-W 850 hPa (K), geglättet", f["thetaw"], draw=finals)
    panel("2-gradient.png", "|grad Theta-W| (K / 100 km)", f["grad"] * 1e5, cmap="viridis", draw=finals)
    panel("3-tfp.png", "Thermal Front Parameter (K / (100 km)²)", f["tfp"] * 1e10, sym=True, draw=finals)
    panel("4-tfl.png", "Thermal Front Locator, Nulllinien grau", debug["tfl"] * 1e15, sym=True, draw=candidates)
    panel("5-kandidaten.png", "Frontenkandidaten (schwarz) auf allen Nulllinien", draw=candidates)
    panel("6-verworfen.png", "Verworfene Kandidaten", draw=rejected)
    panel("7-final.png", "Klassifizierte Fronten", f["thetaw"], draw=finals)
    panel("8-niveaus.png", "Linien auf 925 und 700 hPa neben den gezeichneten Fronten", draw=levels)
    panel("9-okklusion.png", "Okklusionskandidaten (warme Zunge auf 850 und 700 hPa, zyklonal)", f["thetaw"], draw=occlusions)


def main(argv=None):
    import datetime as dt
    import icon_data
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--valid", required=True, help="valid time, UTC, e.g. 2026-12-03T12:00")
    ap.add_argument("--out", required=True, help="GeoJSON with the classified fronts")
    ap.add_argument("--debug", help="folder for the diagnostic PNG layers")
    ap.add_argument("--grids", help="JSON with pressure, 850 hPa temperature and precipitation of the same model run")
    ap.add_argument("--cache", help="folder that keeps downloaded GRIB files (local work only)")
    a = ap.parse_args(argv)
    valid = dt.datetime.fromisoformat(a.valid[:16])
    src = icon_data.IconSource(cache=a.cache)
    opts = DEFAULTS
    got = {"now": src.fields(valid)}
    if got["now"] is None:
        print("[fronts] kein ICON-Lauf für", a.valid, file=sys.stderr)
        return 2
    for key, hours in (("earlier", opts["persist_hours"]), ("before", opts["move_hours"])):
        try:
            # Same run as the valid time where it reaches back far enough, so every layer of the map agrees.
            got[key] = (src.fields(valid - dt.timedelta(hours=hours), run=got["now"]["run"])
                        or src.fields(valid - dt.timedelta(hours=hours)))
        except Exception as err:  # noqa: BLE001 - earlier times only refine the analysis
            print(f"[fronts] {key}: {err}", file=sys.stderr)
            got[key] = None
    lon, lat = icon_data.grid_axes()
    stack = {"lon": lon, "lat": lat, **{k: (v["levels"] if v else None) for k, v in got.items()}}
    geo, debug = analyse(stack)
    geo["properties"].update(valid=valid.isoformat(), model="ICON global (DWD Open Data)",
                             run=got["now"]["run"].isoformat(), step_h=got["now"]["step"],
                             native_km=icon_data.NATIVE_KM,
                             runs={k: (v["run"].isoformat() if v else None) for k, v in got.items()})
    if a.grids:
        try:
            grids = src.map_grids(got["now"]["run"], got["now"]["step"])
        except Exception as err:  # noqa: BLE001 - the map then falls back to its other source
            print(f"[fronts] Kartenfelder: {err}", file=sys.stderr)
            grids = None
        if grids:
            with open(a.grids, "w", encoding="utf8") as fh:
                json.dump(grids, fh)
    with open(a.out, "w", encoding="utf8") as fh:
        json.dump(geo, fh)
    kinds = [ft["properties"]["type"] for ft in geo["features"]]
    print(f"[fronts] {len(kinds)}: {', '.join(kinds)} | ICON {got['now']['run']:%d.%m. %H} UTC +{got['now']['step']} h, "
          f"{geo['properties']['step']} Grad, nsmooth {debug['nsmooth']}, Zeitvergleich {geo['properties']['temporal']}")
    if a.debug:
        write_debug(debug, a.debug)
    return 0


if __name__ == "__main__":
    sys.exit(main())
