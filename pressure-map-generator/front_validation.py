"""Verification of analysed fronts against reference fronts (pure functions).

Reference: points read from a DWD surface analysis (dwd_reference.py). Own
fronts: the GeoJSON of front_analysis.py, resampled to one point per 25 km, so
a share of own points is a share of own front length. Reference points are
cell centres about 24 km apart, so their share approximates reference length.

Counts, not ratios, are returned: terms are pooled by adding counts, never by
averaging percentages.
"""

from __future__ import annotations

import numpy as np

from front_analysis import gcd_km, resample

TOLERANCES = (50, 100, 150, 200)        # km
TYPES = ("cold", "warm", "stationary", "occluded")
MAP = (-25.0, 45.0, 30.0, 70.0)         # west, east, south, north of the published map
MARGIN = 2.0                            # degrees left out at the map border
STEP_KM = 25.0
HIST_KM = 10                            # bin width of the position error histogram
SYSTEM_SHARE = 0.5                      # share of matched points that makes a system found
MIN_REF_SYSTEM = 15                     # reference points (about 360 km)
MIN_OWN_SYSTEM = 8                      # own points (200 km)
JOIN_KM = 30.0                          # parts of one own front share their joint
OFFSET_KM = 400.0                       # an unmatched front this close to a reference front is "displaced"
WEAK_GRADIENT = 1.46                    # K/100 km: twice the masking threshold of the method
NEW_KM = 300.0                          # no reference front this close six hours earlier: newly formed
OCCLUSION_SHARE = 0.5                   # share of flagged points that makes a part an occlusion candidate


def in_map(lon, lat):
    return ((lon > MAP[0] + MARGIN) & (lon < MAP[1] - MARGIN) & (lat > MAP[2] + MARGIN) & (lat < MAP[3] - MARGIN))


def nearest_km(lon, lat, lon2, lat2):
    """Distance to and index of the nearest point of the second set."""
    lon, lat = np.asarray(lon, float), np.asarray(lat, float)
    if len(lon2) == 0 or len(lon) == 0:
        return np.full(len(lon), np.inf), np.zeros(len(lon), int)
    d = gcd_km(lon[:, None], lat[:, None], np.asarray(lon2, float)[None, :], np.asarray(lat2, float)[None, :])
    return d.min(1), d.argmin(1)


def own_points(features, inside=None):
    """Points every 25 km along the own fronts: lon, lat, type, part, system, candidate."""
    ends, parent = [], list(range(len(features)))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for ft in features:
        c = ft["geometry"]["coordinates"]
        ends.append((c[0], c[-1]))
    for i in range(len(features)):
        for j in range(i):
            if min(float(gcd_km(a[0], a[1], b[0], b[1])) for a in ends[i] for b in ends[j]) <= JOIN_KM:
                parent[root(i)] = root(j)
    lon, lat, kind, part, system, cand = [], [], [], [], [], []
    for i, ft in enumerate(features):
        c = np.asarray(ft["geometry"]["coordinates"], float)
        x, y = resample(c[:, 0], c[:, 1], STEP_KM)
        n = len(x)
        lon.append(x)
        lat.append(y)
        kind += [ft["properties"]["type"]] * n
        part += [i] * n
        system += [root(i)] * n
        cand += [float(ft["properties"].get("occlusion", 0.0)) >= OCCLUSION_SHARE] * n
    lon = np.concatenate(lon) if lon else np.zeros(0)
    lat = np.concatenate(lat) if lat else np.zeros(0)
    keep = in_map(lon, lat)
    if inside is not None and len(lon):
        keep &= np.asarray(inside(lon, lat), bool)
    pick = lambda a, t: np.asarray(a, dtype=t)[keep]   # noqa: E731
    return {"lon": lon[keep], "lat": lat[keep], "type": pick(kind, object), "part": pick(part, int),
            "system": pick(system, int), "candidate": pick(cand, bool)}


def _scores(hit_ref, n_ref, hit_own, n_own):
    recall = hit_ref / n_ref if n_ref else None
    precision = hit_own / n_own if n_own else None
    f1 = (2 * precision * recall / (precision + recall)) if precision and recall else (0.0 if n_ref and n_own else None)
    r = lambda v: None if v is None else round(float(v), 4)   # noqa: E731
    return {"recall": r(recall), "precision": r(precision), "f1": r(f1)}


def percentiles(dist):
    if len(dist) == 0:
        return {"n": 0, "median": None, "p90": None, "p95": None, "mean": None}
    return {"n": int(len(dist)), "median": round(float(np.median(dist)), 1), "p90": round(float(np.percentile(dist, 90)), 1),
            "p95": round(float(np.percentile(dist, 95)), 1), "mean": round(float(np.mean(dist)), 1)}


def validate(features, ref, prev_ref=None, inside=None, ref_uncertainty_km=None):
    """All verification numbers of one term.

    features: GeoJSON features of the own fronts. ref / prev_ref: dicts with
    lon, lat, type, system (prev_ref: the reference six hours earlier).
    inside(lon, lat): where the reference chart has coverage.
    """
    keep = in_map(ref["lon"], ref["lat"])
    rlon, rlat, rtyp, rsys = ref["lon"][keep], ref["lat"][keep], ref["type"][keep], ref["system"][keep]
    own = own_points(features, inside)
    olon, olat, otyp = own["lon"], own["lat"], own["type"]
    d_ref, j_ref = nearest_km(rlon, rlat, olon, olat)     # reference point -> own front
    d_own, j_own = nearest_km(olon, olat, rlon, rlat)     # own point -> reference front
    n_ref, n_own = len(rlon), len(olon)
    ref_systems = [s for s in np.unique(rsys) if (rsys == s).sum() >= MIN_REF_SYSTEM]
    own_systems = [s for s in np.unique(own["system"]) if (own["system"] == s).sum() >= MIN_OWN_SYSTEM]

    out = {"n_ref": n_ref, "n_own": n_own, "own_km": round(n_own * STEP_KM), "ref_systems": len(ref_systems),
           "own_systems": len(own_systems), "ref_uncertainty_km": ref_uncertainty_km, "tol": {}, "by_type": {}}
    for tol in TOLERANCES:
        hr, ho = int((d_ref <= tol).sum()), int((d_own <= tol).sum())
        found = sum(np.mean(d_ref[rsys == s] <= tol) >= SYSTEM_SHARE for s in ref_systems)
        real = sum(np.mean(d_own[own["system"] == s] <= tol) >= SYSTEM_SHARE for s in own_systems)
        out["tol"][str(tol)] = {
            "ref_hit": hr, "own_hit": ho, **_scores(hr, n_ref, ho, n_own), "own_hit_km": round(ho * STEP_KM),
            "ref_systems_found": int(found), "own_systems_matched": int(real),
            "systems": _scores(found, len(ref_systems), real, len(own_systems)),
            # A tolerance below about twice the uncertainty of the reference cannot be resolved.
            "resolved": None if ref_uncertainty_km is None else bool(tol >= 2 * ref_uncertainty_km),
        }
        for kind in TYPES:
            mr, mo = rtyp == kind, otyp == kind
            same = (d_ref <= tol) & mr & (otyp[j_ref] == kind if n_own else False)
            out["by_type"].setdefault(kind, {})[str(tol)] = {
                "ref": int(mr.sum()), "ref_hit": int(((d_ref <= tol) & mr).sum()), "ref_hit_same_type": int(np.sum(same)),
                "own": int(mo.sum()), "own_hit": int(((d_own <= tol) & mo).sum())}

    top = TOLERANCES[-1]
    matched = d_ref[d_ref <= top]
    out["position"] = percentiles(matched)
    out["hist"] = np.bincount((matched // HIST_KM).astype(int).clip(0, top // HIST_KM - 1), minlength=top // HIST_KM).tolist()

    # Confusion matrix at the widest tolerance: reference type -> type of the nearest own point.
    conf = {}
    for i in range(n_ref):
        key = f"{rtyp[i]}>{otyp[j_ref[i]] if d_ref[i] <= top else 'none'}"
        conf[key] = conf.get(key, 0) + 1
    for kind in TYPES:
        extra = int(((d_own > top) & (otyp == kind)).sum())
        if extra:
            conf[f"none>{kind}"] = extra
    out["confusion"] = conf
    agree = sum(v for k, v in conf.items() if k.split(">")[0] == k.split(">")[1])
    both = sum(v for k, v in conf.items() if "none" not in k)
    out["type_agreement"] = {"same": int(agree), "matched": int(both)}

    # Own fronts without a counterpart: why? (description only, nothing is filtered by it)
    false = {"displaced_km": 0, "weak_km": 0, "none_km": 0, "fronts": []}
    for s in own_systems:
        m = own["system"] == s
        if np.mean(d_own[m] <= top) >= SYSTEM_SHARE:
            continue
        parts = [features[i]["properties"] for i in np.unique(own["part"][m])]
        km = float(m.sum() * STEP_KM)
        gradient = float(np.average([p.get("gradient", np.nan) for p in parts], weights=[p.get("length_km", 1) or 1 for p in parts]))
        if np.mean(d_own[m] <= OFFSET_KM) >= SYSTEM_SHARE:
            cause = "displaced"
        elif gradient < WEAK_GRADIENT:
            cause = "weak"
        else:
            cause = "none"
        false[f"{cause}_km"] += round(km)
        false["fronts"].append({
            "cause": cause, "km": round(km), "types": sorted({p["type"] for p in parts}), "gradient": round(gradient, 2),
            "support925": _mean(parts, "support925"), "support700": _mean(parts, "support700"),
            "nearest_ref_km": None if not np.isfinite(d_own[m]).any() else round(float(np.median(d_own[m]))),
            "lon": round(float(olon[m].mean()), 1), "lat": round(float(olat[m].mean()), 1)})
    out["false"] = false

    # Occlusion candidates (never drawn): how do they compare with analysed occlusions?
    occ, cand = rtyp == "occluded", own["candidate"]
    out["occlusion"] = {
        "ref": int(occ.sum()), "candidates": int(cand.sum()),
        "ref_near_candidate": int((nearest_km(rlon[occ], rlat[occ], olon[cand], olat[cand])[0] <= top).sum()),
        "candidates_near_ref": int((nearest_km(olon[cand], olat[cand], rlon[occ], rlat[occ])[0] <= top).sum())}

    # Time check: are newly drawn reference fronts found as well as older ones,
    # and do own fronts linger where the reference has dropped the front?
    if prev_ref is not None and len(prev_ref["lon"]):
        d_prev, _ = nearest_km(rlon, rlat, prev_ref["lon"], prev_ref["lat"])
        new = d_prev > NEW_KM
        unmatched = d_own > top
        lingering = unmatched & (nearest_km(olon, olat, prev_ref["lon"], prev_ref["lat"])[0] <= top)
        out["temporal"] = {"new_ref": int(new.sum()), "new_ref_hit": int((new & (d_ref <= top)).sum()),
                           "old_ref": int((~new).sum()), "old_ref_hit": int((~new & (d_ref <= top)).sum()),
                           "own_unmatched": int(unmatched.sum()), "own_lingering": int(lingering.sum())}
    else:
        out["temporal"] = None
    return out


def _mean(parts, key):
    vals = [p[key] for p in parts if key in p]
    return round(float(np.mean(vals)), 2) if vals else None


def summary(result):
    """The result without the per-front list: what the index keeps per term."""
    slim = dict(result)
    slim["false"] = {k: v for k, v in result["false"].items() if k != "fronts"}
    slim["false"]["count"] = len(result["false"]["fronts"])
    return slim
