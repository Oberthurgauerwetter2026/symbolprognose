"""Archive for the long-term verification of the front analysis.

Per DWD surface analysis (00, 06, 12, 18 UTC) it keeps, under fronts-archive/<term>/:
  reference.png       the DWD chart as published
  reference.geojson   its fronts, georeferenced, with the check of the georeference
  fields.npz          ICON fields the analysis used (three levels, three times, sea-level pressure)
  meta.json           model run and step, weather regime, files
  v/<version>/        fronts.geojson, validation.json, compare.png, debug/*.png
and fronts-archive/index.json (one row per term, results per algorithm version)
plus fronts-archive/status.json (state of the last run and of the DWD supply).

DWD Open Data keeps charts for about two days and model runs for about one,
so the job runs four times a day and takes every term not archived yet.
Algorithm thresholds are never changed here; `--revalidate` only reruns the
current version on the archived fields so versions can be compared on equal data.

Pure: `pattern_correlation`, `regime_type`, `next_regime`, `pack_fields`, `unpack_fields`.
"""

from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import os
import sys
import tempfile
import traceback
import urllib.request

import numpy as np

import dwd_reference as ref_mod
import front_analysis as fa
import front_validation as fv

PREFIX = "fronts-archive"
REGIME_CORR = 0.6      # sea-level pressure pattern correlation with the first term of the regime
REGIME_GAP_H = 12      # a longer gap between archived terms starts a new regime
CENTRE = (0.0, 20.0, 42.0, 56.0)   # central Europe: flow direction of the regime label
WEAK_FLOW = 0.5        # hPa per 100 km
RETRY_H = 20           # a term younger than this without model fields is tried again
COMPASS = ("Nord", "Nordost", "Ost", "Südost", "Süd", "Südwest", "West", "Nordwest")


# ---------------------------------------------------------------- storage

class LocalStore:
    def __init__(self, root):
        self.root = root

    def get(self, key):
        try:
            with open(os.path.join(self.root, key), "rb") as fh:
                return fh.read()
        except FileNotFoundError:
            return None

    def list(self, prefix):
        out = []
        for folder, _, names in os.walk(os.path.join(self.root, prefix)):
            for name in names:
                path = os.path.join(folder, name)
                out.append((os.path.relpath(path, self.root).replace(os.sep, "/"), os.path.getsize(path)))
        return out

    def delete(self, keys):
        for key in keys:
            try:
                os.remove(os.path.join(self.root, key))
            except FileNotFoundError:
                pass

    def put(self, key, body, content_type="application/octet-stream"):
        path = os.path.join(self.root, key)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as fh:
            fh.write(body)


class R2Store:
    def __init__(self):
        import boto3
        self.bucket = os.environ["R2_BUCKET"]
        self.s3 = boto3.client("s3", endpoint_url=f"https://{os.environ['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com",
                               aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
                               aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"], region_name="auto")

    def get(self, key):
        try:
            return self.s3.get_object(Bucket=self.bucket, Key=key)["Body"].read()
        except self.s3.exceptions.NoSuchKey:
            return None

    def list(self, prefix):
        out = []
        for page in self.s3.get_paginator("list_objects_v2").paginate(Bucket=self.bucket, Prefix=prefix):
            out += [(o["Key"], o["Size"]) for o in page.get("Contents", [])]
        return out

    def delete(self, keys):
        keys = list(keys)
        for i in range(0, len(keys), 500):
            self.s3.delete_objects(Bucket=self.bucket, Delete={"Objects": [{"Key": k} for k in keys[i:i + 500]], "Quiet": True})

    def put(self, key, body, content_type="application/octet-stream"):
        cache = "no-cache" if key.endswith(("index.json", "status.json", "storage.json")) else "public, max-age=31536000"
        self.s3.put_object(Bucket=self.bucket, Key=key, Body=body, ContentType=content_type, CacheControl=cache)


def put_json(store, key, data):
    store.put(key, json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf8"), "application/json")


def get_json(store, key):
    body = store.get(key)
    return json.loads(body) if body else None


# ---------------------------------------------------------------- weather regimes

def pattern_correlation(a, b, lon, lat):
    """Area-weighted correlation of two fields inside the published map."""
    lon2, lat2 = np.meshgrid(lon, lat)
    m = fv.in_map(lon2, lat2) & np.isfinite(a) & np.isfinite(b)
    if m.sum() < 100:
        return None
    w = np.cos(np.radians(lat2[m]))
    x, y = a[m] - np.average(a[m], weights=w), b[m] - np.average(b[m], weights=w)
    den = np.sqrt(np.sum(w * x * x) * np.sum(w * y * y))
    return float(np.sum(w * x * y) / den) if den > 0 else None


def regime_type(pmsl_hpa, lon, lat):
    """Flow over central Europe from the sea-level pressure: direction and curvature."""
    p = fa.smooth_2d(fa.fill_missing(np.asarray(pmsl_hpa, float)), 18)
    step = np.radians(float(lon[1] - lon[0]))
    dy = fa.RADIUS * step / 1e5                                   # 100 km per grid step
    dx = dy * np.cos(np.radians(lat))[:, None]
    px, py = np.gradient(p, axis=1) / dx, np.gradient(p, axis=0) / dy
    lap = np.gradient(px, axis=1) / dx + np.gradient(py, axis=0) / dy
    lon2, lat2 = np.meshgrid(lon, lat)
    box = (lon2 >= CENTRE[0]) & (lon2 <= CENTRE[1]) & (lat2 >= CENTRE[2]) & (lat2 <= CENTRE[3])
    gx, gy = float(px[box].mean()), float(py[box].mean())
    turn = "zyklonal" if float(lap[box].mean()) > 0 else "antizyklonal"
    if np.hypot(gx, gy) < WEAK_FLOW:
        return f"gradientschwach, {turn}"
    u, v = -gy, gx                                                # geostrophic wind, northern hemisphere
    comes_from = (270.0 - np.degrees(np.arctan2(v, u))) % 360.0
    return f"{COMPASS[int((comes_from + 22.5) // 45) % 8]}, {turn}"


def next_regime(prev, term, corr, gap_h):
    """Regime of a term given the regime of the term before it.

    A regime is a run of terms whose pressure pattern still resembles its first
    term. Regimes alternate between calibration and validation, so one synoptic
    situation never serves both.
    """
    if prev is None:
        return {"id": 1, "role": "calibration", "anchor": term}
    if gap_h > REGIME_GAP_H or corr is None or corr < REGIME_CORR:
        return {"id": prev["id"] + 1, "role": "validation" if prev["role"] == "calibration" else "calibration",
                "anchor": term}
    return {"id": prev["id"], "role": prev["role"], "anchor": prev["anchor"]}


# ---------------------------------------------------------------- fields

def pack_fields(got, lon, lat):
    arrays = {"lon": np.asarray(lon, np.float32), "lat": np.asarray(lat, np.float32)}
    for key, f in got.items():
        if f is None:
            continue
        for lev, level in f["levels"].items():
            for name, a in level.items():
                arrays[f"{key}_{lev}_{name}"] = np.asarray(a, np.float32)
        for name, a in f.get("surface", {}).items():
            arrays[f"{key}_{name}"] = np.asarray(a, np.float32)
    buf = io.BytesIO()
    np.savez_compressed(buf, **arrays)
    return buf.getvalue()


def unpack_fields(body):
    z = np.load(io.BytesIO(body))
    stack = {"lon": z["lon"].astype(float), "lat": z["lat"].astype(float)}
    for key in ("now", "earlier", "before"):
        levels = {}
        for lev in (925, 850, 700):
            if f"{key}_{lev}_thetaw" in z:
                levels[lev] = {name: z[f"{key}_{lev}_{name}"].astype(float) for name in ("thetaw", "u", "v")}
        stack[key] = levels or None
    pmsl = z["now_pmsl"].astype(float) / 100.0 if "now_pmsl" in z else None
    return stack, pmsl


# ---------------------------------------------------------------- one term

def term_time(term):
    return dt.datetime.strptime(term, "%Y%m%d%H")


def acquire(term, chart, store, src, log=print, light=False):
    """Chart, reference fronts and model fields of a term into the archive. Returns the index row and the packed fields.

    light (archive at its storage limit): the chart image and the model fields are used but not kept.
    """
    base = f"{PREFIX}/{term}"
    issued, url = chart
    with urllib.request.urlopen(url, timeout=120) as res:
        png = res.read()
    if not light:
        store.put(f"{base}/reference.png", png, "image/png")
    rgb = ref_mod.read_png(png)
    georef = ref_mod.check_georeference(rgb)
    points = ref_mod.extract(rgb) if georef["usable"] else ref_mod.extract(np.zeros((4, 4, 3), np.uint8))
    uncertainty = ref_mod.uncertainty_km(georef) if georef["usable"] else None
    chart_meta = {"issued": issued, "url": url, "georef": georef, "uncertainty_km": uncertainty,
                  "points": int(len(points["lon"]))}
    put_json(store, f"{base}/reference.geojson", ref_mod.to_geojson(points, {"term": term, **chart_meta}))

    valid = term_time(term)
    lon, lat = src_axes()
    got, model, packed = {"now": None, "earlier": None, "before": None}, None, None
    try:
        got["now"] = src.fields(valid, surface=("pmsl",))
    except Exception as err:  # noqa: BLE001 - a term without model fields is still archived
        log(f"[archive] {term}: ICON {err}")
    if got["now"] is not None:
        for key, hours in (("earlier", fa.DEFAULTS["persist_hours"]), ("before", fa.DEFAULTS["move_hours"])):
            try:
                got[key] = src.fields(valid - dt.timedelta(hours=hours))
            except Exception as err:  # noqa: BLE001
                log(f"[archive] {term}: {key} {err}")
        packed = pack_fields(got, lon, lat)
        if not light:
            store.put(f"{base}/fields.npz", packed)
        model = {"name": "ICON global (DWD Open Data)",
                 **{key: ({"run": f["run"].strftime("%Y%m%d%H"), "step": int(f["step"])} if f else None)
                    for key, f in got.items()}}
    row = {"term": term, "valid": valid.isoformat() + "Z", "chart": chart_meta, "model": model, "results": {}}
    if light:
        row["reduced"] = True
    return row, packed


def src_axes():
    import icon_data
    return icon_data.grid_axes()


def evaluate(row, store, prev_row=None, debug=True, fields=None, light=False):
    """Runs the current algorithm version on the archived fields and verifies it.

    light: fronts and statistics only, no pictures; `fields` then carries the model fields that were not kept.
    """
    term, base = row["term"], f"{PREFIX}/{row['term']}"
    stack, pmsl = unpack_fields(fields or store.get(f"{base}/fields.npz"))
    geo, dbg = fa.analyse(stack)
    version = geo["properties"]["version"]
    geo["properties"].update(valid=row["valid"], model=row["model"])
    out = f"{base}/v/{version}"
    put_json(store, f"{out}/fronts.geojson", geo)

    reference = ref_mod.from_geojson(get_json(store, f"{base}/reference.geojson"))
    prev_term = (term_time(term) - dt.timedelta(hours=6)).strftime("%Y%m%d%H")
    prev = get_json(store, f"{PREFIX}/{prev_term}/reference.geojson")
    usable = row["chart"]["georef"]["usable"]
    result = None
    if usable:
        result = fv.validate(geo["features"], reference, ref_mod.from_geojson(prev) if prev and prev["features"] else None,
                             ref_mod.inside_chart, row["chart"]["uncertainty_km"])
        put_json(store, f"{out}/validation.json", {"term": term, "version": version, "parameters": fa.DEFAULTS, **result})
        if not light:
            store.put(f"{out}/compare.png", compare_png(geo["features"], reference, stack, dbg, term), "image/png")
    if debug and not light:
        with tempfile.TemporaryDirectory() as tmp:
            fa.write_debug(dbg, tmp)
            for name in sorted(os.listdir(tmp)):
                with open(os.path.join(tmp, name), "rb") as fh:
                    store.put(f"{out}/debug/{name}", fh.read(), "image/png")

    if "regime" not in row and pmsl is not None:
        corr, gap = None, 1e9
        if prev_row and prev_row.get("regime"):
            gap = (term_time(term) - term_time(prev_row["term"])).total_seconds() / 3600
            anchor = store.get(f"{PREFIX}/{prev_row['regime']['anchor']}/fields.npz")
            if anchor and gap <= REGIME_GAP_H:
                corr = pattern_correlation(pmsl, unpack_fields(anchor)[1], stack["lon"], stack["lat"])
        regime = next_regime(prev_row.get("regime") if prev_row else None, term, corr, gap)
        if light and corr is None and gap <= REGIME_GAP_H:
            # Reduced archiving keeps no fields to compare with: the regime of the term before carries on.
            regime = {key: prev_row["regime"][key] for key in ("id", "role", "anchor")}
        row["regime"] = {**regime,
                         "type": regime_type(pmsl, stack["lon"], stack["lat"]),
                         "corr": None if corr is None else round(corr, 3)}
    kinds = {}
    for ft in geo["features"]:
        kinds[ft["properties"]["type"]] = kinds.get(ft["properties"]["type"], 0) + 1
    row["results"][version] = {
        "computed_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "fronts": kinds, "temporal_inputs": geo["properties"]["temporal"],
        "rejected": _count(r["reason"] for r in dbg["rejected"]),
        "validation": fv.summary(result) if result else None}
    put_json(store, f"{base}/meta.json", row)
    return version


def _count(items):
    out = {}
    for item in items:
        out[item] = out.get(item, 0) + 1
    return out


def compare_png(features, reference, stack, dbg, term):
    """Own fronts (lines) over the reference fronts (dots)."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    colors = {"cold": "#0b63ce", "warm": "#d41414", "stationary": "#7a3fb0", "occluded": "#ff60ff"}
    fig, ax = plt.subplots(figsize=(13, 8))
    ax.pcolormesh(stack["lon"], stack["lat"], dbg["fields"]["thetaw"], cmap="RdYlBu_r", shading="auto", alpha=0.45)
    with open(os.path.join(ref_mod.HERE, "data", "europe-coastlines.json"), encoding="utf8") as fh:
        for ft in json.load(fh)["features"]:
            g = ft["geometry"]
            for line in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]):
                c = np.array(line)
                ax.plot(c[:, 0], c[:, 1], color="black", lw=0.4)
    for kind, color in colors.items():
        m = reference["type"] == kind
        ax.scatter(reference["lon"][m], reference["lat"][m], s=6, color=color, alpha=0.5)
    for ft in features:
        c = np.array(ft["geometry"]["coordinates"])
        ax.plot(c[:, 0], c[:, 1], color="black", lw=5, solid_capstyle="round")
        ax.plot(c[:, 0], c[:, 1], color=colors[ft["properties"]["type"]], lw=3, solid_capstyle="round")
    w, e, s, n = fv.MAP
    ax.plot([w, e, e, w, w], [s, s, n, n, s], "k--", lw=0.8)
    ax.set_xlim(-35, 55), ax.set_ylim(25, 78)
    ax.set_title(f"{term[:8]} {term[8:]} UTC · Linien: eigene Analyse · Punkte: DWD-Bodenanalyse (Quelle: Deutscher Wetterdienst)")
    buf = io.BytesIO()
    fig.savefig(buf, dpi=70, bbox_inches="tight", format="png")
    plt.close(fig)
    return buf.getvalue()


# ---------------------------------------------------------------- run

def run(store, cache=None, max_terms=8, revalidate=False, only=None, log=print):
    import icon_data
    now = dt.datetime.now(dt.timezone.utc)
    version = fa.version_id()
    index = get_json(store, f"{PREFIX}/index.json") or {"schema": 1, "source": ref_mod.SOURCE, "versions": {}, "terms": []}
    rows = {r["term"]: r for r in index["terms"]}
    # Set by front_retention.py when the archive is at its limit and nothing dispensable is left.
    light = ((get_json(store, f"{PREFIX}/storage.json") or {}).get("archiving") or {}).get("mode") == "reduced"
    if light:
        log("[archive] Speicherlimit erreicht: neue Termine nur mit Fronten und Kennzahlen, ohne Bilder und Modellfelder")
    fields = {}
    status = {"generated_at": now.isoformat(timespec="seconds"), "version": version, "processed": [], "errors": [], "reduced": light,
              "charts": {"ok": False, "listed": 0, "newest": None}, "icon": {"ok": None, "detail": None}}
    charts = {}
    try:
        charts = ref_mod.list_charts()
        status["charts"] = {"ok": bool(charts), "listed": len(charts), "newest": max(charts) if charts else None}
    except Exception as err:  # noqa: BLE001
        status["errors"].append(f"DWD-Kartenliste: {err}")

    def save():
        # After every term: a run that is cut off keeps what it has finished.
        index["versions"].setdefault(version, {"first_seen": now.isoformat(timespec="seconds"), "parameters": fa.DEFAULTS})
        index["terms"] = [rows[t] for t in sorted(rows) if rows[t]["model"] is None or rows[t]["results"]]
        index["updated"] = now.isoformat(timespec="seconds")
        put_json(store, f"{PREFIX}/index.json", index)

    todo = sorted(t for t in charts if t not in rows and (not only or t in only))[:max_terms]
    src = icon_data.IconSource(cache=cache)
    for term in list(todo):
        try:
            rows[term], fields[term] = acquire(term, charts[term], store, src, log, light)
            status["icon"] = {"ok": rows[term]["model"] is not None,
                              "detail": rows[term]["model"]["now"] if rows[term]["model"] else "kein ICON-Lauf verfügbar"}
            if rows[term]["model"] is None and (now.replace(tzinfo=None) - term_time(term)).total_seconds() < RETRY_H * 3600:
                del rows[term]      # the model run may still be on its way: try again with the next run
                log(f"[archive] {term}: ICON noch nicht verfügbar, neuer Versuch beim nächsten Lauf")
                continue
            log(f"[archive] {term}: Karte {charts[term][0]}, Referenzpunkte {rows[term]['chart']['points']}, Modell {rows[term]['model'] and rows[term]['model']['now']}")
        except Exception as err:  # noqa: BLE001 - one broken term must not stop the others
            status["errors"].append(f"{term}: {err}")
            traceback.print_exc()

    ordered = sorted(rows)
    for i, term in enumerate(ordered):
        row = rows[term]
        fresh = term in todo and term in rows
        if row["model"] is None or (version in row["results"] and not fresh) or (not fresh and not revalidate):
            continue
        if not row.get("kept", {}).get("model", True):
            continue        # the model fields of this term have been cleaned up: its results stand as they are
        try:
            before = [rows[t] for t in ordered[:i] if rows[t].get("regime")]
            evaluate(row, store, before[-1] if before else None, fields=fields.get(term), light=light and fresh)
            status["processed"].append(term)
            save()
            val = row["results"][version]["validation"]
            log(f"[archive] {term}: {row['results'][version]['fronts']} | "
                + (f"200 km: Recall {val['tol']['200']['recall']}, Präzision {val['tol']['200']['precision']}" if val else "ohne Referenz"))
        except Exception as err:  # noqa: BLE001
            status["errors"].append(f"{term}: {err}")
            traceback.print_exc()

    save()
    status["archived"] = len(rows)
    status["pending"] = sorted(t for t in charts if t not in rows)
    put_json(store, f"{PREFIX}/status.json", status)
    return status


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dir", help="archive in this folder instead of R2 (local work)")
    ap.add_argument("--cache", help="folder that keeps downloaded GRIB files (local work only)")
    ap.add_argument("--max-terms", type=int, default=8)
    ap.add_argument("--revalidate", action="store_true", help="run the current version on every archived term")
    ap.add_argument("--term", action="append", help="only this term (YYYYMMDDHH), repeatable")
    a = ap.parse_args(argv)
    status = run(LocalStore(a.dir) if a.dir else R2Store(), a.cache, a.max_terms, a.revalidate, a.term)
    print(f"[archive] {status['archived']} Termine im Archiv, neu gerechnet: {status['processed']}, Fehler: {status['errors']}")
    # The DWD supply failing is reported in status.json; only a run that could do nothing at all fails.
    return 1 if status["errors"] and not status["processed"] and not status["charts"]["ok"] else 0


if __name__ == "__main__":
    sys.exit(main())
