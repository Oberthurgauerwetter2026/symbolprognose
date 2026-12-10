#!/usr/bin/env python3
"""
MeteoSchweiz radar → Cloudflare R2 ingest.

Pulls the latest CPC (precipitation, mm/h) and POH (hail probability, %)
frames from the MeteoSchweiz STAC OGD catalogue, crops them to the
Oberthurgau bounding box, renders coloured PNGs (EPSG:3857 / Web Mercator),
uploads them to R2 and refreshes a manifest file `radar/frames.json`
that the Lovable app reads.

ENV (required):
  R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY,
  R2_BUCKET, R2_PUBLIC_URL

ENV (optional):
  RADAR_LOOKBACK_HOURS  default 12

NOTE: This repo (symbolprognose) is the SINGLE source of truth for
radar/frames.json. The old symbolprognose-radar repo's workflow must be
disabled, otherwise it overwrites the manifest with stale data.
  RADAR_RETENTION_HOURS default 24
"""
from __future__ import annotations

import io
import hashlib
import json
import math

import os
import re
import sys
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Iterable

import boto3
import h5py
import numpy as np
import requests
from PIL import Image
from pyproj import Transformer

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------

RADAR_INGEST_VERSION = "v32-measured-column"

# Mindestanzahl Radar-Pixel über der Schwelle, damit eine Gemeinde gewarnt wird.
MIN_CELL_PIXELS = 8
STAC_BASE = "https://data.geo.admin.ch/api/stac/v1/collections"
COLLECTIONS = {
    "precip": "ch.meteoschweiz.ogd-radar-precip",  # RZC instant rate, mm/h
    "hail": "ch.meteoschweiz.ogd-radar-hail",  # POH, %
}

# Asset filename prefix per product (h5 files start with these tokens).
# RZC = instantaneous radar precipitation rate (mm/h), 5-min cadence,
# kein gleitender Mittelwert. CPC (CombiPrecip) ist 60-min-Akkumulation
# und verursacht die „in die Länge gezogenen" Felder — daher Fallback only.
ASSET_PREFIX = {
    "precip": "rzc",
    "hail": "bzc",  # POH product (Probability Of Hail)
}
# Fallback-Prefix wenn `rzc` in der OGD-Collection (noch) nicht verfügbar ist.
ASSET_PREFIX_FALLBACK = {
    "precip": "cpc",
}


# Erweiterte Bbox (WGS84) — Oberthurgau + ~50 km in alle Richtungen, deckt CH-Mitte/Ost, Süd-Schwarzwald, Bodensee/Allgäu, Vorarlberg ab.
BBOX_WGS = {"minLon": 7.4, "maxLon": 11.6, "minLat": 46.6, "maxLat": 48.6}

# Output PNG resolution — native CombiPrecip-Auflösung (~1 km/Pixel) für die Bbox
# 7.4°–11.6° E × 46.6°–48.6° N (Basel–Ulm–Tirol), damit die MCH-typischen quadratischen
# 1km-Rasterzellen sichtbar bleiben (statt geglätteter Heatmap).
OUT_W, OUT_H = 420, 200
PHASE_SHAPE = (400, 840)

LOOKBACK = int(os.environ.get("RADAR_LOOKBACK_HOURS", "12"))
RETENTION = int(os.environ.get("RADAR_RETENTION_HOURS", "24"))

# Niederschlags-Farbskala (mm/h → RGBA), MeteoSchweiz-CombiPrecip-Reset.
# Quelle der Wahrheit für Messung-PNG UND Forecast-Canvas; identische
# Schwellen + RGBA müssen in `SCALE` in src/components/maps/radar-map.tsx
# gespiegelt sein. < 0.1 mm/h → transparent.
#
# Volle Alpha (255) ab 0.3 mm/h, damit die Bänder so kräftig wirken wie
# auf meteoschweiz.ch; die finale Deckkraft wird per Leaflet-`opacity`
# einmalig im Frontend gesetzt.
PRECIP_SCALE: list[tuple[float, tuple[int, int, int, int]]] = [
    (0.1,   (120, 180, 235, 245)),   # sehr leicht — klar sichtbar
    (0.3,   ( 95, 155, 220, 255)),   # blau
    (0.8,   ( 40,  90, 195, 255)),   # tiefes blau
    (2.0,   ( 55, 170,  75, 255)),   # grün (SRF: bereits ab ~1–2 mm/h)
    (5.0,   (245, 220,  55, 255)),   # gelb
    (15.0,  (240, 140,  35, 255)),   # orange
    (40.0,  (220,  40,  40, 255)),   # rot
    (80.0,  (170,  40, 180, 255)),   # magenta
]

# POH (hail probability %) colour scale. 0-30 transparent.
HAIL_SCALE: list[tuple[float, tuple[int, int, int, int]]] = [
    (30, (255, 230, 100, 160)),
    (50, (255, 170, 60, 200)),
    (70, (255, 90, 60, 230)),
    (90, (190, 30, 180, 245)),
]

# ---------------------------------------------------------------------------
# R2 (S3-compatible) client
# ---------------------------------------------------------------------------


def env(name: str) -> str:
    val = os.environ.get(name)
    if not val:
        sys.exit(f"missing required env var: {name}")
    return val


def make_s3():
    return boto3.client(
        "s3",
        endpoint_url=f"https://{env('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com",
        aws_access_key_id=env("R2_ACCESS_KEY_ID"),
        aws_secret_access_key=env("R2_SECRET_ACCESS_KEY"),
        region_name="auto",
    )


BUCKET = os.environ.get("R2_BUCKET", "")
PUBLIC_URL = os.environ.get("R2_PUBLIC_URL", "").rstrip("/")


# ---------------------------------------------------------------------------
# HTTP helper with retry/backoff for transient failures
# ---------------------------------------------------------------------------


def http_get(url: str, *, timeout: int = 60, attempts: int = 4) -> requests.Response:
    """GET with exponential backoff. Retries on network errors and 5xx/429."""
    last_exc: Exception | None = None
    for i in range(attempts):
        try:
            r = requests.get(url, timeout=timeout)
            # Retry on server errors / rate limit, otherwise return immediately.
            if r.status_code >= 500 or r.status_code == 429:
                raise requests.HTTPError(f"{r.status_code} for {url}", response=r)
            return r
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            if i == attempts - 1:
                break
            sleep_s = 2 ** i  # 1, 2, 4, 8
            print(f"  retry {i + 1}/{attempts - 1} after {sleep_s}s: {exc!r}", flush=True)
            time.sleep(sleep_s)
    assert last_exc is not None
    raise last_exc


def retry_r2(label: str, fn, attempts: int = 3):
    """Run an R2/S3 write with backoff. Raises the last error if all attempts fail."""
    delays = [2, 5]
    last_exc: Exception | None = None
    for i in range(attempts):
        try:
            return fn()
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            if i == attempts - 1:
                break
            sleep_s = delays[min(i, len(delays) - 1)]
            print(
                f"  {label}: attempt {i + 1}/{attempts} failed ({exc!r}); retry in {sleep_s}s",
                flush=True,
            )
            time.sleep(sleep_s)
    assert last_exc is not None
    raise last_exc



# ---------------------------------------------------------------------------
# STAC discovery
# ---------------------------------------------------------------------------


@dataclass
class AssetRef:
    product: str  # "precip" | "hail"
    ts: datetime  # UTC
    href: str
    key: str  # filename


CPC_RE = re.compile(r"^([a-z]{3})(\d{2})(\d{3})(\d{2})(\d{2})")


def parse_ts_from_filename(name: str) -> datetime | None:
    """MeteoSchweiz radar filename: <prefix><YY><DOY><HH><MM><X>...

    Examples:
      cpc2614500000_00060.001.h5  -> 2026-05-25 00:00 UTC
      bzc261451245vl.845.h5       -> 2026-05-25 12:45 UTC

    Wichtig: STAC-Dateinamen sind die aktuelle, operationelle Zeitquelle.
    Sie werden als UTC behandelt. HDF5-/ODIM-Zeiten sind je nach Produkt
    Start-/Intervall-Metadaten und dürfen die STAC-Aktualität nicht bremsen.
    """
    m = CPC_RE.match(name)
    if not m:
        return None
    _, yy, doy, hh, mm = m.groups()
    try:
        year = 2000 + int(yy)
        h, mi = int(hh), int(mm)
        if not (0 <= h < 24 and 0 <= mi < 60 and 1 <= int(doy) <= 366):
            return None
        naive_utc = datetime(year, 1, 1) + timedelta(
            days=int(doy) - 1, hours=h, minutes=mi
        )
        return naive_utc.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _filename_from_asset(asset_key: str, asset: dict) -> str:
    """Best-effort filename: asset_key, href tail, title, or description."""
    candidates = [
        asset_key,
        (asset.get("href") or "").rsplit("/", 1)[-1],
        asset.get("title") or "",
        asset.get("description") or "",
    ]
    for cand in candidates:
        if cand and cand.endswith(".h5"):
            return cand
    # also scan description for an embedded .h5 token
    desc = asset.get("description") or ""
    m = re.search(r"([a-z]{3}\d{6,}[^\s/]*\.h5)", desc)
    if m:
        return m.group(1)
    return asset_key


def _extract_assets(feature: dict, product: str, prefix: str, since: datetime) -> list[AssetRef]:
    out: list[AssetRef] = []
    assets = feature.get("assets") or {}
    total = len(assets)
    matching = 0
    unparsed = 0
    too_old = 0
    no_href = 0
    for asset_key, asset in assets.items():
        fname = _filename_from_asset(asset_key, asset)
        if not fname.startswith(prefix):
            continue
        matching += 1
        ts = parse_ts_from_filename(fname)
        if ts is None:
            unparsed += 1
            continue
        if ts < since:
            too_old += 1
            continue
        href = asset.get("href")
        if not href:
            no_href += 1
            continue
        out.append(AssetRef(product=product, ts=ts, href=href, key=asset_key))
    print(f"  item: total={total} prefix='{prefix}' matched={matching} "
          f"kept={len(out)} too_old={too_old} unparsed={unparsed} no_href={no_href}",
          flush=True)
    if total and not out:
        samples = list(assets.items())[:3]
        for k, v in samples:
            print(f"    sample key={k!r} href={v.get('href','')!r}", flush=True)
    return out


def _scan_all_timestamps(feature: dict, prefix: str) -> list[datetime]:
    """Return all parseable timestamps for `prefix` assets in feature (ignores `since`)."""
    out: list[datetime] = []
    for asset_key, asset in (feature.get("assets") or {}).items():
        fname = _filename_from_asset(asset_key, asset)
        if not fname.startswith(prefix):
            continue
        ts = parse_ts_from_filename(fname)
        if ts is not None:
            out.append(ts)
    return out


def list_recent_assets(product: str, since: datetime) -> list[AssetRef]:
    """Return asset refs newer than `since`, with fallback to newest if empty.

    STAC items here are grouped per day with id `YYYYMMDD-ch`.
    """
    coll = COLLECTIONS[product]
    prefix = ASSET_PREFIX[product]
    fallback_prefix = ASSET_PREFIX_FALLBACK.get(product)
    now = datetime.now(tz=timezone.utc)
    print(f"  lookback={LOOKBACK}h since={since.isoformat()} prefix={prefix!r}", flush=True)

    candidates: list[AssetRef] = []
    all_assets: list[AssetRef] = []  # ignoring `since`, for fallback
    for day_offset in (0, 1):
        day = (now - timedelta(days=day_offset)).strftime("%Y%m%d")
        url = f"{STAC_BASE}/{coll}/items/{day}-ch"
        try:
            r = http_get(url, timeout=30)
            print(f"  STAC GET {day}-ch -> {r.status_code}", flush=True)
            if r.status_code == 404:
                continue
            r.raise_for_status()
            feat = r.json()
            candidates.extend(_extract_assets(feat, product, prefix, since))
            all_assets.extend(_extract_assets(feat, product, prefix, datetime(1970, 1, 1, tzinfo=timezone.utc)))
        except Exception as exc:
            print(f"  STAC item {day}-ch error: {exc!r}", flush=True)

    if not candidates:
        try:
            url = f"{STAC_BASE}/{coll}/items?sortby=-properties.datetime&limit=3"
            r = http_get(url, timeout=30)
            print(f"  STAC fallback sort -> {r.status_code}", flush=True)
            r.raise_for_status()
            for feat in r.json().get("features", []):
                candidates.extend(_extract_assets(feat, product, prefix, since))
                all_assets.extend(_extract_assets(feat, product, prefix, datetime(1970, 1, 1, tzinfo=timezone.utc)))
        except Exception as exc:
            print(f"  STAC sort fallback error: {exc!r}", flush=True)

    if all_assets:
        ts_list = [a.ts for a in all_assets]
        print(
            f"  asset ts range: oldest={min(ts_list).isoformat()} "
            f"newest={max(ts_list).isoformat()} count={len(ts_list)}",
            flush=True,
        )
        if not candidates:
            print(
                f"  FALLBACK: {len(ts_list)} parseable {product} assets found but all older than since "
                f"({since.isoformat()}); using newest 6 available frames.",
                flush=True,
            )
            # Use newest 6 frames even though they are older than `since`,
            # so the radar map stays populated when MeteoSchweiz lags.
            candidates = sorted(all_assets, key=lambda x: x.ts)[-6:]
    else:
        print("  NOTE: no parseable assets found at all.", flush=True)
        # Prefix-Fallback: wenn `rzc` (instant) in OGD nicht verfügbar ist,
        # einmaliger Retry mit dem alten `cpc`-Prefix (60-min-Smear).
        if fallback_prefix and fallback_prefix != prefix:
            print(
                f"  WARN: {prefix!r} not available, falling back to {fallback_prefix!r} "
                f"(may show 60-min accumulation smear).",
                flush=True,
            )
            for day_offset in (0, 1):
                day = (now - timedelta(days=day_offset)).strftime("%Y%m%d")
                url = f"{STAC_BASE}/{coll}/items/{day}-ch"
                try:
                    r = http_get(url, timeout=30)
                    if r.status_code == 404:
                        continue
                    r.raise_for_status()
                    feat = r.json()
                    candidates.extend(_extract_assets(feat, product, fallback_prefix, since))
                except Exception as exc:
                    print(f"  STAC fallback {day}-ch error: {exc!r}", flush=True)


    seen: set[datetime] = set()
    uniq: list[AssetRef] = []
    for a in sorted(candidates, key=lambda x: x.ts):
        if a.ts in seen:
            continue
        seen.add(a.ts)
        uniq.append(a)
    return uniq


# ---------------------------------------------------------------------------
# H5 → cropped numpy array (Web-Mercator output grid)
# ---------------------------------------------------------------------------


def read_h5_grid(buf: bytes) -> tuple[np.ndarray, dict]:
    """Read ODIM-style MeteoSchweiz H5. Returns (values_2d, where_attrs)."""
    with h5py.File(io.BytesIO(buf), "r") as f:
        # Find the first dataset matching ODIM convention.
        ds_path = None
        for g in f.keys():
            if g.startswith("dataset"):
                d1 = f[g].get("data1") if "data1" in f[g] else None
                if d1 is not None and "data" in d1:
                    ds_path = f"/{g}/data1"
                    break
        if ds_path is None:
            raise RuntimeError("no /datasetN/data1 found")

        data_group = f[ds_path]
        dataset_group_path = "/" + ds_path.strip("/").split("/")[0]
        data = data_group["data"][:]
        what = dict(data_group["what"].attrs) if "what" in data_group else {}
        dataset_what_path = f"{dataset_group_path}/what"
        dataset_what = dict(f[dataset_what_path].attrs) if dataset_what_path in f else {}
        # Top-level /what gives nodata; /where gives projection.
        top_what = dict(f["/what"].attrs) if "/what" in f else {}
        top_where = dict(f["/where"].attrs) if "/where" in f else {}

        gain = float(what.get("gain", top_what.get("gain", 1.0)))
        offset = float(what.get("offset", top_what.get("offset", 0.0)))
        nodata = float(what.get("nodata", top_what.get("nodata", 255)))
        undetect = float(what.get("undetect", top_what.get("undetect", 0)))

        def _decode_str(v) -> str:
            if isinstance(v, (bytes, bytearray)):
                return v.decode("ascii", "ignore").strip()
            return str(v or "").strip()

        quantity = _decode_str(what.get("quantity") or top_what.get("quantity") or "")
        # Akkumulations-Intervall in Minuten aus startdate/enddate ableiten (für ACRR).
        interval_min: float | None = None
        image_time: datetime | None = None
        try:
            sd = _decode_str(what.get("startdate") or dataset_what.get("startdate") or top_what.get("startdate"))
            st = _decode_str(what.get("starttime") or dataset_what.get("starttime") or top_what.get("starttime"))
            ed = _decode_str(what.get("enddate") or dataset_what.get("enddate") or top_what.get("enddate"))
            et = _decode_str(what.get("endtime") or dataset_what.get("endtime") or top_what.get("endtime"))
            if sd and st and ed and et:
                t0 = datetime.strptime(sd + st, "%Y%m%d%H%M%S")
                t1 = datetime.strptime(ed + et, "%Y%m%d%H%M%S")
                interval_min = max(1.0, (t1 - t0).total_seconds() / 60.0)
                # ODIM-Konvention: enddate/endtime = Ende des Akkumulations-Intervalls
                # = nominaler Bildzeitpunkt. Immer UTC.
                image_time = t1.replace(tzinfo=timezone.utc)
            elif ed and et:
                image_time = datetime.strptime(ed + et, "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc)
        except Exception:
            interval_min = None
        if image_time is None:
            # Fallback auf /what date/time (nominaler Bild-Zeitpunkt in ODIM).
            try:
                dd = _decode_str(top_what.get("date") or what.get("date"))
                tt = _decode_str(top_what.get("time") or what.get("time"))
                if dd and tt:
                    image_time = datetime.strptime(dd + tt, "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc)
            except Exception:
                image_time = None

        arr = data.astype(np.float32)
        mask = (arr == nodata) | (arr == undetect) | ~np.isfinite(arr)
        arr = arr * gain + offset
        arr[mask | ~np.isfinite(arr)] = np.nan

        meta = {
            "projdef": (top_where.get("projdef") or b"").decode("ascii", "ignore")
            if isinstance(top_where.get("projdef"), (bytes, bytearray))
            else str(top_where.get("projdef", "")),
            "xscale": float(top_where.get("xscale", 1000.0)),
            "yscale": float(top_where.get("yscale", 1000.0)),
            "xsize": int(top_where.get("xsize", arr.shape[1])),
            "ysize": int(top_where.get("ysize", arr.shape[0])),
            "LL_lon": float(top_where.get("LL_lon", 0.0)),
            "LL_lat": float(top_where.get("LL_lat", 0.0)),
            "UR_lon": float(top_where.get("UR_lon", 0.0)),
            "UR_lat": float(top_where.get("UR_lat", 0.0)),
            "UL_lon": float(top_where.get("UL_lon", 0.0)),
            "UL_lat": float(top_where.get("UL_lat", 0.0)),
            "LR_lon": float(top_where.get("LR_lon", 0.0)),
            "LR_lat": float(top_where.get("LR_lat", 0.0)),
            "quantity": quantity,
            "interval_min": interval_min,
            "image_time": image_time,
        }
        return arr, meta


NOWCAST_PAD = 220  # px Einstrom-Puffer je Seite (~165 km), reicht für 80+ km/h über 120 min


def sample_to_bbox(values: np.ndarray, meta: dict, pad: int = 0) -> np.ndarray:
    """
    Resample the native MeteoSchweiz grid to the WGS84 Oberthurgau bbox at
    OUT_W × OUT_H pixels using nearest-neighbour. The native grid is in a
    custom oblique stereographic projection; we use the four corner lat/lon
    from /where to set up a Transformer.
    """
    projdef = meta["projdef"] or "+proj=somerc +lat_0=46.9524055555556 +lon_0=7.43958333333333 +x_0=600000 +y_0=200000 +ellps=bessel +towgs84=674.374,15.056,405.346,0,0,0,0 +units=m +no_defs"
    # Project corners from WGS84 to native grid coords.
    to_native = Transformer.from_crs("EPSG:4326", projdef, always_xy=True)
    ll_x, ll_y = to_native.transform(meta["LL_lon"], meta["LL_lat"])
    ur_x, ur_y = to_native.transform(meta["UR_lon"], meta["UR_lat"])

    h, w = values.shape
    dx = (ur_x - ll_x) / w
    dy = (ur_y - ll_y) / h

    # Output pixel grid in WGS84 → reproject to native → index lookup.
    dlon = (BBOX_WGS["maxLon"] - BBOX_WGS["minLon"]) / (OUT_W - 1)
    dlat = (BBOX_WGS["maxLat"] - BBOX_WGS["minLat"]) / (OUT_H - 1)
    gw, gh = OUT_W + 2 * pad, OUT_H + 2 * pad
    lons = np.linspace(BBOX_WGS["minLon"] - pad * dlon, BBOX_WGS["maxLon"] + pad * dlon, gw)
    lats = np.linspace(BBOX_WGS["maxLat"] + pad * dlat, BBOX_WGS["minLat"] - pad * dlat, gh)  # top→bottom
    lon_grid, lat_grid = np.meshgrid(lons, lats)
    xs, ys = to_native.transform(lon_grid.ravel(), lat_grid.ravel())

    # Index into native array (row 0 is top in numpy; ODIM stores top→bottom).
    cols = ((xs - ll_x) / dx).astype(np.int32)
    rows = ((ur_y - ys) / dy).astype(np.int32)
    valid = (cols >= 0) & (cols < w) & (rows >= 0) & (rows < h)

    out = np.full(gw * gh, np.nan, dtype=np.float32)
    out[valid] = values[rows[valid], cols[valid]]
    return out.reshape(gh, gw)


# ---------------------------------------------------------------------------
# Render PNG
# ---------------------------------------------------------------------------


_PHASE_CACHE: dict | None = None


def _load_phase_model() -> dict:
    """ICON-CH1 minutely_15 (Niederschlag + Schneefall) aus dem R2-Cache.
    Liefert {} wenn nicht verfügbar → Messung bleibt reiner Regen."""
    global _PHASE_CACHE
    if _PHASE_CACHE is not None:
        return _PHASE_CACHE
    _PHASE_CACHE = {}
    try:
        r = requests.get(
            f"{PUBLIC_URL}/openmeteo/forecast.json",
            timeout=60,
            headers={"User-Agent": "oberthurgau-radar-ingest/1.0"},
        )
        r.raise_for_status()
        locs = r.json().get("phase1") or []
        lats, lons, precs, snows, temps, dews, fzls, elevs = [], [], [], [], [], [], [], []
        times: list[str] | None = None
        for loc in locs:
            m = (loc or {}).get("minutely_15") or {}
            t = m.get("time") or []
            p = m.get("precipitation") or []
            s = m.get("snowfall") or []
            tc = m.get("temperature_2m") or []
            if not t or len(p) != len(t) or len(s) != len(t):
                continue
            if times is None:
                times = t
            if len(t) != len(times):
                continue
            lats.append(float(loc["latitude"]))
            lons.append(float(loc["longitude"]))
            precs.append([float(v) if v is not None else np.nan for v in p])
            snows.append([float(v) if v is not None else np.nan for v in s])
            if len(tc) == len(t):
                temps.append([float(v) if v is not None else np.nan for v in tc])
            else:
                temps.append([np.nan] * len(t))
            for src, dst in (("dew_point_2m", dews), ("freezing_level_height", fzls)):
                arr = m.get(src) or []
                dst.append([float(v) if v is not None else np.nan for v in arr] if len(arr) == len(t) else [np.nan] * len(t))
            ev = loc.get("elevation")
            elevs.append(float(ev) if isinstance(ev, (int, float)) else np.nan)
        if times and lats:
            tms = np.array(
                [datetime.fromisoformat(x).replace(tzinfo=timezone.utc).timestamp() for x in times]
            )
            _PHASE_CACHE = {
                "t": tms,
                "lat": np.array(lats),
                "lon": np.array(lons),
                "p": np.array(precs, dtype=np.float32),
                "s": np.array(snows, dtype=np.float32),
                "tc": np.array(temps, dtype=np.float32),
                "td": np.array(dews, dtype=np.float32),
                "fz": np.array(fzls, dtype=np.float32),
                "el": np.array(elevs, dtype=np.float32),
            }
            print(f"phase: model loaded ({len(lats)} pts, {len(times)} slots)", flush=True)
    except Exception as exc:  # noqa: BLE001
        print(f"phase: model unavailable ({exc!r}) — rain only", flush=True)
    return _PHASE_CACHE


def _apply_obs(ts: datetime, m: dict, tc, td, fz):
    """Boden- und Höhenstationen in Modell-T/Td/Nullgradgrenze einrechnen.
    Soft-fail: ohne Messungen bleibt das Modell unverändert."""
    try:
        from _obs import observations_at
        from _phase import observed_freezing_level, station_correct
        reference = min(ts, datetime.now(timezone.utc))
        obs = observations_at(reference)
        if not obs:
            return tc, td, fz
        from _column_trend import project_aloft
        t_obs = [(a, b, c, t) for a, b, c, t, _d in obs]
        d_obs = [(a, b, c, d) for a, b, c, _t, d in obs if d is not None]
        idx = int(np.argmin(abs(m['t'] - reference.timestamp())))
        if abs(m['t'][idx]-reference.timestamp()) > 45*60:
            return tc, td, fz
        base_t = m['tc'][:, idx] if ts > reference else tc
        base_d = m['td'][:, idx] if ts > reference else td
        tc = tc + station_correct(m["lat"], m["lon"], m["el"], base_t, t_obs) - base_t
        if td is not None:
            td = np.minimum(td + station_correct(m["lat"], m["lon"], m["el"], base_d, d_obs) - base_d, tc)
        aloft = project_aloft(obs, reference, ts)
        fz = observed_freezing_level(m["el"], fz, [(a, b, c, t) for a, b, c, t, _ in aloft])
    except Exception as exc:  # noqa: BLE001
        print(f"  obs: Korrektur übersprungen ({exc!r})", flush=True)
    return tc, td, fz


def _apply_ground(ts: datetime, m: dict, pt):
    """Glatteis aufheben, wo Stationen warmen Untergrund messen (Frost-
    Vorgeschichte, 5-cm-Boden). Soft-fail: ohne Messung bleibt das Modell."""
    try:
        from _obs import ground_states_at
        from _phase import ground_frost_gate
        ground = ground_states_at(min(ts, datetime.now(timezone.utc)))
        if not ground:
            return pt
        out = ground_frost_gate(m["lat"], m["lon"], m["el"], pt, ground)
        if out.sum() != pt.sum():
            print(f"  obs: Glatteis an {int(pt.sum() - out.sum())} Modellpunkten aufgehoben (Untergrund warm)", flush=True)
        return out
    except Exception as exc:  # noqa: BLE001
        print(f"  obs: Untergrund-Prüfung übersprungen ({exc!r})", flush=True)
        return pt


def freezing_rain_at(ts: datetime, shape=(OUT_H, OUT_W)) -> np.ndarray | None:
    """Gefrierender-Regen-Feld (0..1, OUT_H×OUT_W) für den Messzeitpunkt."""
    from _phase import freezing_rain_point, idw_to_grid, load_dem, terrain_freezing_rain

    m = _load_phase_model()
    if not m:
        return None
    sel = np.abs(m["t"] - ts.timestamp()) <= 30 * 60 + 1
    if not sel.any():
        return None
    p = np.nansum(m["p"][:, sel], axis=1)
    s = np.nansum(m["s"][:, sel], axis=1)
    with np.errstate(all="ignore"):
        tc = np.nanmean(m["tc"][:, sel], axis=1)
        fz = np.nanmean(m["fz"][:, sel], axis=1)
    tc, _td, fz = _apply_obs(ts, m, tc, None, fz)
    pt = freezing_rain_point(p, s, tc, fz, m["el"])
    if not pt.any():
        return None
    pt = _apply_ground(ts, m, pt)
    if not pt.any():
        return None
    lons = np.linspace(BBOX_WGS["minLon"], BBOX_WGS["maxLon"], shape[1])
    lats = np.linspace(BBOX_WGS["maxLat"], BBOX_WGS["minLat"], shape[0])
    lon_g, lat_g = np.meshgrid(lons, lats)
    print(f"  phase: gefrierender Regen an {int(pt.sum())} Modellpunkten", flush=True)
    field = idw_to_grid(m["lat"], m["lon"], pt, lat_g, lon_g, k=4)
    return terrain_freezing_rain(field, load_dem(field.shape))


def sums_phase_at(ts: datetime):
    """Schneeanteil für die Summenkarte: None nur, wenn das Modell ts nicht
    abdeckt (dann bleibt die Stunde offen); sonst Feld, bei Regen Nullen."""
    m = _load_phase_model()
    if not m or not (np.abs(m["t"] - ts.timestamp()) <= 30 * 60 + 1).any():
        return None
    f = phase_fraction_at(ts)
    # Auch trockene und verregnete Stunden brauchen die Temperatur: sie
    # schmelzen den zuvor gefallenen Schnee in der Summenkarte wieder weg.
    t_pix = _TPIX.get(ts)
    if t_pix is None:
        t_pix = sums_temp_at(ts)
    if f is None:
        return np.zeros((OUT_H, OUT_W), dtype=np.float32), t_pix
    return f, t_pix


def sums_temp_at(ts: datetime):
    """Lufttemperatur je Pixel (OUT_H×OUT_W) für die Schneeschmelze der
    Summenkarte: Modell + Stationen, aufs echte Gelände umgerechnet. None,
    wenn Modell oder Gelände fehlen (dann schmilzt nichts)."""
    from _phase import idw_to_grid, load_dem, terrain_temp

    m = _load_phase_model()
    if not m:
        return None
    sel = np.abs(m["t"] - ts.timestamp()) <= 30 * 60 + 1
    if not sel.any():
        return None
    with np.errstate(all="ignore"):
        tc = np.nanmean(m["tc"][:, sel], axis=1)
        td = np.nanmean(m["td"][:, sel], axis=1)
        fz = np.nanmean(m["fz"][:, sel], axis=1)
    tc, _td, _fz = _apply_obs(ts, m, tc, td, fz)
    ok = np.isfinite(m["el"]) & np.isfinite(tc)
    dem = load_dem((OUT_H, OUT_W))
    if dem is None or ok.sum() < 10:
        return None
    lons = np.linspace(BBOX_WGS["minLon"], BBOX_WGS["maxLon"], OUT_W)
    lats = np.linspace(BBOX_WGS["maxLat"], BBOX_WGS["minLat"], OUT_H)
    lon_g, lat_g = np.meshgrid(lons, lats)
    t_g = idw_to_grid(m["lat"][ok], m["lon"][ok], tc[ok], lat_g, lon_g, k=4)
    e_g = idw_to_grid(m["lat"][ok], m["lon"][ok], m["el"][ok], lat_g, lon_g, k=4)
    return terrain_temp(t_g, e_g, dem)


_TPIX: dict = {}


def phase_fraction_at(ts: datetime, shape=(OUT_H, OUT_W)) -> np.ndarray | None:
    """Schneeanteil-Feld (OUT_H×OUT_W) für den Messzeitpunkt.

    Wie bei Wetterdiensten wird die Phase PRO MODELLPUNKT bestimmt (mit dessen
    eigener Temperatur/Höhe) und erst danach glatt interpoliert — so streut
    Berg-Schnee nicht in warme Täler und schwache Feldränder kippen nicht."""
    from _phase import idw_to_grid, phase_temp, point_fraction

    m = _load_phase_model()
    if not m:
        return None
    t = ts.timestamp()
    sel = np.abs(m["t"] - t) <= 30 * 60 + 1
    if not sel.any():
        return None
    p = np.nansum(m["p"][:, sel], axis=1)
    s = np.nansum(m["s"][:, sel], axis=1)
    with np.errstate(all="ignore"):
        tc = np.nanmean(m["tc"][:, sel], axis=1)
        td = np.nanmean(m["td"][:, sel], axis=1)
        fz = np.nanmean(m["fz"][:, sel], axis=1)
    raw_t, raw_d = tc.copy(), td.copy()
    tc, td, fz = _apply_obs(ts, m, tc, td, fz)
    # p = Summe ±30 min (≈ mm/h) → Feuchtkugel, Nullgradgrenze, Abkühlung.
    tc = phase_temp(tc, td, fz, m["el"], p)
    f_pt = point_fraction(p, s, tc)
    # Relief: Gipfel können Schnee haben, obwohl der geglättete Modellpunkt
    # zu warm ist → nur abbrechen, wenn es auch auf 3500 m zu warm wäre.
    el_ok = np.isfinite(m["el"]) & np.isfinite(tc)
    if float(np.nanmax(f_pt)) < 0.3 and not (
        el_ok.any() and float(np.nanmin(tc[el_ok] - (3500.0 - m["el"][el_ok]) * 0.0065)) <= 2.5
    ):
        return None  # nirgends Schnee/Schneeregen → reiner Regen
    lons = np.linspace(BBOX_WGS["minLon"], BBOX_WGS["maxLon"], shape[1])
    lats = np.linspace(BBOX_WGS["maxLat"], BBOX_WGS["minLat"], shape[0])
    lon_g, lat_g = np.meshgrid(lons, lats)
    frac = idw_to_grid(m["lat"], m["lon"], f_pt, lat_g, lon_g, k=4)
    from _phase import load_dem, terrain_fraction, terrain_temp
    dem = load_dem(frac.shape)
    if dem is not None and el_ok.sum() >= 10:
        t_g = idw_to_grid(m["lat"][el_ok], m["lon"][el_ok], tc[el_ok], lat_g, lon_g, k=4)
        e_g = idw_to_grid(m["lat"][el_ok], m["lon"][el_ok], m["el"][el_ok], lat_g, lon_g, k=4)
        t_pix = terrain_temp(t_g, e_g, dem)
        frac = terrain_fraction(frac, t_pix)
        try:
            from _obs import observations_at
            from _column_trend import project_aloft
            from _measured_phase import correct_pixels
            reference = min(ts, datetime.now(timezone.utc))
            ground_obs = observations_at(reference)
            obs = project_aloft(ground_obs, reference, ts)
            idx = int(np.argmin(abs(m['t'] - reference.timestamp())))
            if abs(m['t'][idx]-reference.timestamp()) > 45*60:
                raise ValueError('No fresh model baseline for observation trend')
            def pixel(values):
                valid = np.isfinite(values) & np.isfinite(m['el'])
                if not valid.any():
                    return np.full(shape, np.nan, dtype=np.float32)
                return terrain_temp(idw_to_grid(m['lat'][valid], m['lon'][valid], values[valid], lat_g, lon_g, k=4), e_g, dem)
            rt, rd = pixel(raw_t), pixel(raw_d)
            bt = pixel(m['tc'][:, idx]) if ts > reference else rt
            bd = pixel(m['td'][:, idx]) if ts > reference else rd
            p_grid = idw_to_grid(m['lat'], m['lon'], p, lat_g, lon_g, k=4)
            frac, t_pix = correct_pixels(frac, rt, rd, p_grid, lat_g, lon_g, dem, obs, bt, bd, ground_obs)
        except Exception as exc:
            print(f'phase: pixel observation correction unavailable ({exc!r})', flush=True)
        if shape == (OUT_H, OUT_W):
            _TPIX[ts] = t_pix
    return frac


def render_png(
    values: np.ndarray,
    scale: list[tuple[float, tuple[int, int, int, int]]],
    snow_frac: np.ndarray | None = None,
    fzra: np.ndarray | None = None,
) -> bytes:
    from _morph import clean_precip_field
    from _phase import apply_phase_alpha
    # Bereinige Speckles/Löcher pro Intensitätsband, bevor gefärbt wird.
    values = clean_precip_field(values, scale, min_area_px=9, hole_area_px=9)
    # Finer phase contours without finer invented radar rainfall structure.
    target_shape = snow_frac.shape if snow_frac is not None else (fzra.shape if fzra is not None else values.shape)
    if target_shape == PHASE_SHAPE and values.shape == (OUT_H, OUT_W):
        values = np.asarray(Image.fromarray(values).resize((target_shape[1], target_shape[0]), Image.Resampling.NEAREST))
    h, w = values.shape
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    for thresh, color in scale:
        mask = (~np.isnan(values)) & (values >= thresh)
        rgba[mask] = color
    rgba = apply_phase_alpha(rgba, snow_frac, fzra)
    img = Image.fromarray(rgba, mode="RGBA")
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Pipeline
# ---------------------------------------------------------------------------


def head_exists(s3, key: str) -> bool:
    try:
        s3.head_object(Bucket=BUCKET, Key=key)
        return True
    except Exception:
        return False


def upload_png(s3, key: str, data: bytes) -> None:
    s3.put_object(
        Bucket=BUCKET,
        Key=key,
        Body=data,
        ContentType="image/png",
        CacheControl="public, max-age=31536000, immutable",
    )


def _to_mmh(values: np.ndarray, meta: dict, product: str) -> tuple[np.ndarray, str]:
    """Konvertiert dekodierte H5-Werte je nach `what.quantity` in mm/h.

    Bekannte MeteoSchweiz/ODIM-Quantities:
      RATE        → bereits mm/h
      ACRR        → mm pro Intervall (typ. 5 min) → ×(60/intervall_min)
      DBZH / dBZ  → Marshall-Palmer Z=200·R^1.6  →  R = (10^(dBZ/10)/200)^(1/1.6)
      DBR  / dBR  → 10^(dBR/10)  (logarithmische Rate)

    Hail/POH (BZC) ist eine Wahrscheinlichkeit in % und wird unverändert
    durchgereicht — die `HAIL_SCALE` erwartet Prozent.
    """
    if product != "precip":
        return values, meta.get("quantity") or "RAW"
    q = (meta.get("quantity") or "").upper()
    arr = values
    factor_note = "x1"
    if q in ("RATE", "RR", ""):  # leer = Annahme RATE (alter Code lief so)
        out = arr
        applied = "RATE"
    elif q in ("ACRR", "ACC", "RACC"):
        interval = float(meta.get("interval_min") or 5.0)
        out = arr * (60.0 / interval)
        factor_note = f"x{60.0/interval:.2f}"
        applied = f"ACRR(interval={interval:.0f}min)"
    elif q in ("DBZH", "DBZ", "TH"):
        with np.errstate(invalid="ignore"):
            out = np.where(np.isnan(arr), np.nan, (np.power(10.0, arr / 10.0) / 200.0) ** (1.0 / 1.6))
        applied = "DBZ→MP"
    elif q in ("DBR",):
        with np.errstate(invalid="ignore"):
            out = np.where(np.isnan(arr), np.nan, np.power(10.0, arr / 10.0))
        applied = "DBR→exp"
    else:
        out = arr
        applied = f"unknown({q})→raw"
    # Negative Werte abschneiden (Artefakte aus dBZ-Konvertierung).
    out = np.where(np.isfinite(out), np.maximum(out, 0.0), np.nan)
    try:
        finite = out[np.isfinite(out)]
        if finite.size:
            mx = float(np.nanmax(finite))
            p99 = float(np.nanpercentile(finite, 99))
            warn = " ⚠OVERFLOW" if mx > 200.0 else ""
            print(
                f"  cpc quantity={q or '∅'} → {applied} {factor_note} "
                f"max={mx:.1f}mm/h p99={p99:.1f}mm/h{warn}",
                flush=True,
            )
    except Exception:
        pass
    return out, applied


def process_asset(s3, asset: AssetRef) -> str | None:
    """Download → reproject → render → upload. Returns object key or None.

    Zeit-Quelle: ODIM `enddate/endtime` aus dem H5 ist verbindlich (= Ende
    des Akkumulations-Intervalls = nominaler Bildzeitpunkt). Der STAC-
    Dateiname ist nur Fallback, falls die H5-Zeit fehlt.
    """
    print(f"  fetching {asset.href}", flush=True)
    r = http_get(asset.href, timeout=60)
    r.raise_for_status()
    values, meta = read_h5_grid(r.content)
    img_ts = meta.get("image_time")
    if isinstance(img_ts, datetime):
        if img_ts != asset.ts:
            delta_min = (img_ts - asset.ts).total_seconds() / 60.0
            print(
                f"  ts-odim: filename={asset.ts.isoformat()} → h5={img_ts.isoformat()} Δ={delta_min:+.0f}min",
                flush=True,
            )
        asset.ts = img_ts
    else:
        print(f"  ts-fallback: no h5 image_time, using filename {asset.ts.isoformat()}", flush=True)
    ts_iso = asset.ts.strftime("%Y%m%dT%H%M")
    key = f"radar/{asset.product}/{RADAR_INGEST_VERSION}/{ts_iso}.png" if asset.product == 'precip' else f"radar/{asset.product}/{ts_iso}.png"
    if head_exists(s3, key):
        return key
    converted, _applied = _to_mmh(values, meta, asset.product)
    cropped = sample_to_bbox(converted, meta)
    scale = PRECIP_SCALE if asset.product == "precip" else HAIL_SCALE
    frac = phase_fraction_at(asset.ts, PHASE_SHAPE) if asset.product == "precip" else None
    fzra = freezing_rain_at(asset.ts, PHASE_SHAPE) if asset.product == "precip" else None
    png = render_png(cropped, scale, frac, fzra)
    upload_png(s3, key, png)
    print(f"  uploaded {key} ({len(png)} bytes)", flush=True)
    return key


# ---------------------------------------------------------------------------
# Region-Kennzahlen (Messung) für die automatische Gewitterwarnung
# ---------------------------------------------------------------------------

REGION_JSON = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "data", "region.json")
# Toleranz um jede Gemeinde (Zellen am Rand sollen zählen): ~3 km.
REGION_PAD_PX = 3


def _slugify_region(name: str) -> str:
    s = name.lower()
    for a, b in (("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("ß", "ss")):
        s = s.replace(a, b)
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return s.strip("-")


def _rings(geom: dict) -> list[list[list[float]]]:
    t = geom.get("type")
    if t == "Polygon":
        return [geom["coordinates"][0]]
    if t == "MultiPolygon":
        return [p[0] for p in geom["coordinates"]]
    return []


def _dilate(mask: np.ndarray, px: int) -> np.ndarray:
    out = mask.copy()
    for _ in range(px):
        shifted = out.copy()
        shifted[1:, :] |= out[:-1, :]
        shifted[:-1, :] |= out[1:, :]
        shifted[:, 1:] |= out[:, :-1]
        shifted[:, :-1] |= out[:, 1:]
        out = shifted
    return out


_REGION_MASKS: list[tuple[str, str, np.ndarray]] | None = None


def region_masks() -> list[tuple[str, str, np.ndarray]]:
    """(id, name, boolean mask auf dem OUT_H×OUT_W-Gitter) je Gemeinde."""
    global _REGION_MASKS
    if _REGION_MASKS is not None:
        return _REGION_MASKS
    from PIL import ImageDraw

    with open(REGION_JSON, "r", encoding="utf-8") as fh:
        fc = json.load(fh)

    def to_px(lon: float, lat: float) -> tuple[float, float]:
        x = (lon - BBOX_WGS["minLon"]) / (BBOX_WGS["maxLon"] - BBOX_WGS["minLon"]) * (OUT_W - 1)
        y = (BBOX_WGS["maxLat"] - lat) / (BBOX_WGS["maxLat"] - BBOX_WGS["minLat"]) * (OUT_H - 1)
        return x, y

    out: list[tuple[str, str, np.ndarray]] = []
    for feat in fc.get("features", []):
        name = str((feat.get("properties") or {}).get("name") or "")
        if not name:
            continue
        img = Image.new("1", (OUT_W, OUT_H), 0)
        drw = ImageDraw.Draw(img)
        drew = False
        for ring in _rings(feat.get("geometry") or {}):
            pts = [to_px(float(c[0]), float(c[1])) for c in ring]
            if len(pts) >= 3:
                drw.polygon(pts, fill=1)
                drew = True
        if not drew:
            continue
        mask = _dilate(np.array(img, dtype=bool), REGION_PAD_PX)
        out.append((_slugify_region(name), name, mask))
    _REGION_MASKS = out
    print(f"region masks: {len(out)} regions", flush=True)
    return out


def _newest_assets(product: str, since: datetime, count: int = 1) -> list[AssetRef]:
    try:
        assets = list_recent_assets(product, since)
    except Exception as exc:
        print(f"region-max: STAC error for {product}: {exc!r}", flush=True)
        return []
    return assets[-count:] if assets else []


def _newest_asset(product: str, since: datetime) -> AssetRef | None:
    got = _newest_assets(product, since, 1)
    return got[0] if got else None


# Fenster rund um den Oberthurgau (ca. 60 km) für die Verlagerungsschätzung.
# Grosses Fenster (Schwarzwald/Zürich bis Allgäu/Vorarlberg), damit auch Regen
# ausserhalb des Bezirks eine Zugrichtung für den Nowcast liefert.
MOTION_WINDOW = {"minLon": 7.9, "maxLon": 10.9, "minLat": 46.9, "maxLat": 48.3}
# Maximale Verschiebung in Pixeln (entspricht ca. 120 km/h bei 5-Min-Takt).
MOTION_MAX_SHIFT_PX = 16


def _win_slice() -> tuple[slice, slice]:
    def px(lon: float) -> int:
        return int(round((lon - BBOX_WGS["minLon"]) / (BBOX_WGS["maxLon"] - BBOX_WGS["minLon"]) * (OUT_W - 1)))

    def py(lat: float) -> int:
        return int(round((BBOX_WGS["maxLat"] - lat) / (BBOX_WGS["maxLat"] - BBOX_WGS["minLat"]) * (OUT_H - 1)))

    x0, x1 = max(0, px(MOTION_WINDOW["minLon"])), min(OUT_W, px(MOTION_WINDOW["maxLon"]) + 1)
    y0, y1 = max(0, py(MOTION_WINDOW["maxLat"])), min(OUT_H, py(MOTION_WINDOW["minLat"]) + 1)
    return slice(y0, y1), slice(x0, x1)


def _steering_wind() -> tuple[float | None, float | None]:
    """Steuerungswind 850/700 hPa (Schichtmittel, 850 dominiert) über dem Oberthurgau."""
    from _steering import layer_wind
    r = requests.get(
        "https://api.open-meteo.com/v1/forecast",
        params={"latitude": 47.55, "longitude": 9.3,
                "hourly": "wind_speed_850hPa,wind_direction_850hPa,wind_speed_700hPa,wind_direction_700hPa",
                "forecast_hours": 2, "past_hours": 1, "timezone": "UTC"},
        timeout=8,
    )
    r.raise_for_status()
    h = r.json()["hourly"]
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:00")
    i = h["time"].index(now) if now in h["time"] else 0
    def pick(lvl):
        d, k = h[f"wind_direction_{lvl}hPa"][i], h[f"wind_speed_{lvl}hPa"][i]
        return (float(d), float(k)) if d is not None and k is not None else None
    res = layer_wind(pick(850), pick(700))
    return res if res else (None, None)


def _saentis_wind() -> tuple[float | None, float | None]:
    """Säntis-Messwind (2502 m, ~750 hPa), letzter 10-Minuten-Wert: Herkunft °, km/h."""
    r = requests.get("https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/sae/ogd-smn_sae_t_now.csv", timeout=8)
    r.raise_for_status()
    lines = r.text.strip().splitlines()
    head = lines[0].split(";")
    idd, iv = head.index("dkl010z0"), head.index("fu3010z0")
    for ln in reversed(lines[1:]):
        c = ln.split(";")
        try:
            return float(c[idd]), float(c[iv])
        except (ValueError, IndexError):
            continue
    return None, None


def _centroid_points(loaded) -> list[tuple[float, float, float]]:
    """Gewichteter Niederschlags-Schwerpunkt je Bild im Bewegungsfenster (km)."""
    sy, sx = _win_slice()
    mid_lat = (MOTION_WINDOW["minLat"] + MOTION_WINDOW["maxLat"]) / 2
    kx = (BBOX_WGS["maxLon"] - BBOX_WGS["minLon"]) / (OUT_W - 1) * 111.32 * math.cos(math.radians(mid_lat))
    ky = (BBOX_WGS["maxLat"] - BBOX_WGS["minLat"]) / (OUT_H - 1) * 111.32
    t0 = loaded[-1][1]
    pts = []
    for arr, ts, *_ in loaded:
        a = np.nan_to_num(arr, nan=0.0)[sy, sx]
        wgt = np.where(a >= 0.3, np.sqrt(a), 0.0)
        tot = float(wgt.sum())
        if tot <= 0 or int((wgt > 0).sum()) < 30:
            continue
        yy, xx = np.indices(wgt.shape)
        cx = float((wgt * xx).sum()) / tot
        cy = float((wgt * yy).sum()) / tot
        pts.append(((ts - t0).total_seconds() / 60.0, cx * kx, -cy * ky))
    return pts


def estimate_motion(prev: np.ndarray, cur: np.ndarray, dt_min: float) -> dict | None:
    """Verlagerung zweier aufeinanderfolgender Niederschlagsfelder.

    Musterabgleich (Kreuzkorrelation) in einem Fenster rund um den Oberthurgau:
    gesucht wird die Verschiebung, bei der das Vorgängerfeld am besten auf das
    aktuelle Feld passt. Gibt `None` zurück, wenn die Schätzung nicht belastbar
    ist (zu wenig Fläche, unplausibler Zeitabstand oder kein klares Maximum).
    """
    if not (4.0 <= dt_min <= 25.0):
        return None
    sy, sx = _win_slice()
    a = np.nan_to_num(prev, nan=0.0)[sy, sx]
    b = np.nan_to_num(cur, nan=0.0)[sy, sx]
    if a.shape != b.shape or a.size == 0:
        return None
    # Nur relevante Niederschlagsflächen, Werte gedämpft (robuster gegen Spitzen).
    a = np.where(a >= 0.3, np.sqrt(a), 0.0).astype(np.float32)
    b = np.where(b >= 0.3, np.sqrt(b), 0.0).astype(np.float32)
    min_px = max(30, int(0.002 * a.size))
    if int((a > 0).sum()) < min_px or int((b > 0).sum()) < min_px:
        return None
    # Ortsfesten Stauregen dämpfen: Pixel, die in beiden Bildern praktisch
    # identisch sind, dominieren sonst den Abgleich und erzeugen Zufallswinkel.
    # Bleibt danach zu wenig bewegte Fläche übrig, ist das Feld wirklich
    # stationär und wird ungefiltert (→ ~0 km/h) ausgewertet.
    static = (a > 0) & (b > 0) & (np.abs(a - b) <= 0.08 * np.maximum(a, b))
    moving = int(((a > 0) | (b > 0)).sum() - static.sum())
    if moving >= min_px and static.sum() > 0.3 * (a > 0).sum():
        a = np.where(static, a * 0.25, a).astype(np.float32)
        b = np.where(static, b * 0.25, b).astype(np.float32)

    # Suchradius skaliert mit dem Zeitabstand (max. ~120 km/h).
    px_km = (BBOX_WGS["maxLon"] - BBOX_WGS["minLon"]) / (OUT_W - 1) * 111.32 * math.cos(
        math.radians((MOTION_WINDOW["minLat"] + MOTION_WINDOW["maxLat"]) / 2))
    m = int(min(40, max(MOTION_MAX_SHIFT_PX, math.ceil(120.0 * dt_min / 60.0 / max(px_km, 0.1)))))
    h, w = a.shape
    if h <= 2 * m + 4 or w <= 2 * m + 4:
        return None
    core_b = b[m : h - m, m : w - m]
    nb = float(np.linalg.norm(core_b))
    if nb <= 0:
        return None

    scores = np.full((2 * m + 1, 2 * m + 1), -1.0, dtype=np.float32)
    for dy in range(-m, m + 1):
        for dx in range(-m, m + 1):
            # Vorgängerfeld um (dx, dy) verschoben mit dem aktuellen Kern vergleichen.
            sub = a[m + dy : h - m + dy, m + dx : w - m + dx]
            na = float(np.linalg.norm(sub))
            if na <= 0:
                continue
            scores[dy + m, dx + m] = float((sub * core_b).sum()) / (na * nb)

    best = float(scores.max())
    if best <= 0.35:
        return None
    iy, ix = np.unravel_index(int(scores.argmax()), scores.shape)
    # Eindeutigkeit: bestes Ergebnis muss klar über dem Mittel liegen.
    mean = float(scores[scores >= 0].mean())
    if best - mean < 0.03:
        return None

    def refine(idx: int, axis_vals: np.ndarray) -> float:
        if idx <= 0 or idx >= len(axis_vals) - 1:
            return float(idx)
        c0, c1, c2 = float(axis_vals[idx - 1]), float(axis_vals[idx]), float(axis_vals[idx + 1])
        den = c0 - 2 * c1 + c2
        if den == 0:
            return float(idx)
        return float(idx) - 0.5 * (c2 - c0) / den

    fy = refine(int(iy), scores[:, ix])
    fx = refine(int(ix), scores[iy, :])
    # `fx/fy` gibt an, wo das Vorgängerfeld gelesen werden muss; die tatsächliche
    # Verlagerung ist der Gegenvektor.
    shift_x = m - fx  # Pixel nach Osten
    shift_y = m - fy  # Pixel nach Süden


    deg_lon = shift_x * (BBOX_WGS["maxLon"] - BBOX_WGS["minLon"]) / (OUT_W - 1)
    deg_lat = -shift_y * (BBOX_WGS["maxLat"] - BBOX_WGS["minLat"]) / (OUT_H - 1)
    mid_lat = (MOTION_WINDOW["minLat"] + MOTION_WINDOW["maxLat"]) / 2
    dx_km = deg_lon * 111.32 * math.cos(math.radians(mid_lat))
    dy_km = deg_lat * 111.32
    kmh = math.hypot(dx_km, dy_km) / (dt_min / 60.0)
    # Ab 0 km/h akzeptieren: quasi-stationärer Stauregen (0 km/h) ist ein
    # brauchbarer Nowcast-Vektor — das Feld bleibt an Ort und Stelle stehen
    # und die Intensitätstendenz kann weiterrechnen.
    if not (0.0 <= kmh <= 120.0):
        return None
    bearing_from = (math.degrees(math.atan2(-dx_km, -dy_km)) + 360.0) % 360.0
    return {
        "dirFromDeg": round(bearing_from, 1),
        "kmh": round(kmh, 1),
        "dtMin": round(dt_min, 1),
        "quality": round(best, 3),
    }


# Vorlaufstufen (Minuten) für die Anflug-Erkennung: gesucht wird die Zelle,
# die die Gemeinde in dieser Zeit erreicht. Ziel ist ~30 Minuten Vorlauf; der
# Korridor deckt 10–35 Minuten ab, damit ein leicht abweichender Winkel oder
# eine Zwischenverlagerung die Warnung nicht verhindert.
LEAD_MINUTES = (10, 20, 30, 35)


def _lead_fields(precip: np.ndarray, motion: dict) -> list[tuple[int, np.ndarray]]:
    """Verschobene Niederschlagsfelder je Vorlaufstufe.

    `motion["dirFromDeg"]` ist die Richtung, aus der die Zellen kommen. Das
    Feld wird so verschoben, dass über einer Gemeinde jener Bereich liegt, der
    sie nach `lead_min` Minuten erreicht. Randbereiche, die beim Verschieben
    „umlaufen“ würden, werden auf 0 gesetzt.
    """
    kmh = float(motion.get("kmh") or 0.0)
    bearing = float(motion.get("dirFromDeg") or 0.0)
    if not (5.0 <= kmh <= 120.0):
        return []

    mid_lat = (BBOX_WGS["minLat"] + BBOX_WGS["maxLat"]) / 2
    km_per_px_x = (
        (BBOX_WGS["maxLon"] - BBOX_WGS["minLon"]) / (OUT_W - 1) * 111.32 * math.cos(math.radians(mid_lat))
    )
    km_per_px_y = (BBOX_WGS["maxLat"] - BBOX_WGS["minLat"]) / (OUT_H - 1) * 111.32

    out: list[tuple[int, np.ndarray]] = []
    for lead_min in LEAD_MINUTES:
        dist_km = kmh * lead_min / 60.0
        east_km = math.sin(math.radians(bearing)) * dist_km
        north_km = math.cos(math.radians(bearing)) * dist_km
        dcol = int(round(east_km / km_per_px_x))
        drow = int(round(-north_km / km_per_px_y))
        if dcol == 0 and drow == 0:
            continue
        if abs(dcol) >= OUT_W or abs(drow) >= OUT_H:
            continue
        shifted = np.roll(precip, shift=(-drow, -dcol), axis=(0, 1)).copy()
        # Umlaufende Ränder neutralisieren.
        if drow > 0:
            shifted[-drow:, :] = 0.0
        elif drow < 0:
            shifted[: -drow, :] = 0.0
        if dcol > 0:
            shifted[:, -dcol:] = 0.0
        elif dcol < 0:
            shifted[:, : -dcol] = 0.0
        out.append((lead_min, shifted))
    return out



def publish_tendency_frames(s3, loaded: list, motion: dict | None,
                            wide: np.ndarray | None = None, *,
                            speed: float = 1.0, prefix: str = "radar/nowcast/",
                            tendency_motion: dict | None = None) -> list[dict]:
    """Publish intensity-adjusted PNGs before exposing them in region-max.

    `speed`/`prefix` gelten nur für die getrennte Testbildfolge
    (`publish_test_nowcast`). `tendency_motion` hält die gemessene
    Intensitätsentwicklung vom allenfalls windgestützten Nowcast-Tempo getrennt."""
    from _nowcast import observed_tendency, evolve_intensity
    if not motion or len(loaded) < 4:
        return []
    current, ts = loaded[-1]
    candidates = [(field, t) for field, t in loaded[:-1]
                  if 15 <= (ts - t).total_seconds() / 60 <= 20]
    if not candidates:
        return []
    old, old_ts = candidates[0]
    minutes = (ts - old_ts).total_seconds() / 60
    bearing = math.radians(motion["dirFromDeg"])
    distance = motion["kmh"] * minutes / 60 * speed
    mid_lat = (MOTION_WINDOW["minLat"] + MOTION_WINDOW["maxLat"]) / 2
    dx = -math.sin(bearing) * distance / (111.32 * math.cos(math.radians(mid_lat)))
    dy = math.cos(bearing) * distance / 111.32
    dx *= (OUT_W - 1) / (BBOX_WGS["maxLon"] - BBOX_WGS["minLon"])
    dy *= (OUT_H - 1) / (BBOX_WGS["maxLat"] - BBOX_WGS["minLat"])
    tendency = tendency_motion if tendency_motion is not None else motion
    t_bearing = math.radians(tendency["dirFromDeg"])
    t_distance = tendency["kmh"] * minutes / 60
    tdx = -math.sin(t_bearing) * t_distance / (111.32 * math.cos(math.radians(mid_lat)))
    tdy = math.cos(t_bearing) * t_distance / 111.32
    tdx *= (OUT_W - 1) / (BBOX_WGS["maxLon"] - BBOX_WGS["minLon"])
    tdy *= (OUT_H - 1) / (BBOX_WGS["maxLat"] - BBOX_WGS["minLat"])
    rate = observed_tendency(old, current, minutes, tdx, tdy, tendency.get("quality", 0))
    if rate is not None and not np.any(rate):
        rate = None
    # Starre Verlagerung: ganzes Feld entlang des geführten Hauptvektors,
    # damit Zellformen erhalten bleiben (lokales Blockfeld verzerrte Landregen).
    flow = (np.full(current.shape, dx / minutes, dtype=np.float32),
            np.full(current.shape, dy / minutes, dtype=np.float32))
    if rate is None and flow is None:
        return []
    if flow is not None:
        print("region-max: rigid nowcast translation active", flush=True)
    # Phase stays that of the measurement; the model handover is not corrected.
    frac, fzra = phase_fraction_at(ts, PHASE_SHAPE), freezing_rain_at(ts, PHASE_SHAPE)
    out = []
    # Delayed observations may need up to 80 minutes lead to the next current hour.
    for lead in range(5, 121, 5):  # bis 120 min: deckt jeden Schritt bis :55 vor der Modellstunde
        target = ts + timedelta(minutes=lead)
        field = evolve_intensity(current, rate, lead)
        if flow is not None:
            from _flow import advect
            if wide is not None and wide.shape == (OUT_H + 2 * NOWCAST_PAD, OUT_W + 2 * NOWCAST_PAD):
                from _flow import advect_with_inflow
                field = advect_with_inflow(field, wide, flow[0], flow[1], lead, NOWCAST_PAD)
            else:
                field = advect(field, flow[0], flow[1], lead)
        # Phase am Zielzeitpunkt (Modellentwicklung + DEM + Stationen); Fallback Messphase.
        try:
            t_frac, t_fzra = phase_fraction_at(target, PHASE_SHAPE), freezing_rain_at(target, PHASE_SHAPE)
        except Exception:
            t_frac, t_fzra = None, None
        if t_frac is None and t_fzra is None:
            t_frac, t_fzra = frac, fzra
        png = render_png(field, PRECIP_SCALE, t_frac, t_fzra)
        digest = hashlib.sha256(png).hexdigest()[:16]
        key = f"{prefix}{target:%Y%m%dT%H%M}-{digest}.png"
        upload_png(s3, key, png)
        out.append({"t": target.strftime("%Y-%m-%dT%H:%M:00Z"),
                    "sourceT": ts.strftime("%Y-%m-%dT%H:%M:00Z"),
                    "precipUrl": f"{PUBLIC_URL.rstrip('/')}/{key}",
                    "advected": flow is not None})
    return out


NOWCAST_TEST_KEY = "radar/nowcast-test.json"
NOWCAST_TEST_PREFIX = "radar/nowcast-test/"


def publish_test_nowcast(s3, loaded: list, motion: dict | None, wide_by_ts: dict,
                         standard: list[dict], since: datetime) -> dict | None:
    """Getrennte Testbildfolge «Nowcast mit geprüfter Zuggeschwindigkeit» (opt-in, soft-fail).

    Der Radarvektor bleibt führend. Ein Rückblick über ~30 Minuten prüft nur,
    welcher Anteil seiner Geschwindigkeit (1, ¾, ½, ¼, 0) die Messung am besten
    erklärt hätte: ortsfester Stauregen bleibt stehen, ziehende Fronten laufen
    mit vollem Vektor. Keine Modellmengen, keine neue Richtung. Bei Faktor 1
    gelten die Standardbilder. Schreibt nur `radar/nowcast-test*`."""
    from _flow import advect, advect_with_inflow
    from _nowcast_guided import choose_speed_factor

    if not motion or not standard or len(loaded) < 4:
        return None
    current, ts = loaded[-1]
    factor, errors, look_min = 1.0, {}, None
    # Ohne Radarvektor (nur Steuerwind) gibt es nichts zu prüfen.
    if motion.get("source") != "steering" and motion.get("kmh", 0) > 0:
        old = old_wide = None
        for asset in _newest_assets("precip", since, 7):
            age = (ts - asset.ts).total_seconds() / 60
            if not 24 <= age <= 36:
                continue
            r = http_get(asset.href, timeout=60)
            r.raise_for_status()
            values, meta = read_h5_grid(r.content)
            img_ts = meta.get("image_time")
            age = (ts - img_ts).total_seconds() / 60 if isinstance(img_ts, datetime) else age
            converted, _ = _to_mmh(values, meta, "precip")
            old, old_wide, look_min = sample_to_bbox(converted, meta), sample_to_bbox(converted, meta, NOWCAST_PAD), age
            break
        if old is not None and look_min:
            bearing = math.radians(motion["dirFromDeg"])
            mid_lat = (MOTION_WINDOW["minLat"] + MOTION_WINDOW["maxLat"]) / 2
            km_min = motion["kmh"] / 60
            dx = -math.sin(bearing) * km_min / (111.32 * math.cos(math.radians(mid_lat)))
            dy = math.cos(bearing) * km_min / 111.32
            dx *= (OUT_W - 1) / (BBOX_WGS["maxLon"] - BBOX_WGS["minLon"])
            dy *= (OUT_H - 1) / (BBOX_WGS["maxLat"] - BBOX_WGS["minLat"])

            def hindcast(f: float) -> np.ndarray:
                u = np.full(current.shape, dx * f, dtype=np.float32)
                v = np.full(current.shape, dy * f, dtype=np.float32)
                return advect_with_inflow(np.nan_to_num(old, nan=0.0), old_wide, u, v, look_min, NOWCAST_PAD)

            factor, errors = choose_speed_factor(hindcast, current)
    frames = standard
    if factor != 1.0:
        frames = publish_tendency_frames(s3, loaded, motion, wide_by_ts.get(ts), speed=factor, prefix=NOWCAST_TEST_PREFIX)
        if not frames:
            return None
    body = {
        "version": "nowcast-speed-v1", "experimental": True,
        "method": "speed-lookback",
        "note": "Radarvektor mit per Rückblick geprüfter Geschwindigkeit; keine Modellmengen",
        "sourceT": ts.strftime("%Y-%m-%dT%H:%M:00Z"),
        "generatedAt": datetime.now(tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "factor": factor, "lookbackMin": round(look_min) if look_min else None,
        "errors": {str(k): round(v, 4) for k, v in errors.items()},
        "vector": {"dirFromDeg": motion.get("dirFromDeg"), "kmh": motion.get("kmh"), "source": motion.get("source", "radar")},
        "frames": [{"t": f["t"], "precipUrl": f["precipUrl"]} for f in frames],
    }
    s3.put_object(Bucket=BUCKET, Key=NOWCAST_TEST_KEY, Body=json.dumps(body, separators=(",", ":")).encode(),
                  ContentType="application/json", CacheControl="public, max-age=30")
    print(f"nowcast-test: Faktor {factor} (Rückblick {body['lookbackMin']} min, Fehler {body['errors']})", flush=True)
    return body


def publish_phase_field(s3, ts: datetime) -> dict | None:
    """Publiziert das ortsfeste Phasenfeld (DEM + Stationen + Modell) der
    Messung, damit der Nowcast die Phase am Zielort statt am Ursprung zeigt."""
    from _phase import phase_field_rgba
    from PIL import Image
    import io
    frac, fzra = phase_fraction_at(ts, PHASE_SHAPE), freezing_rain_at(ts, PHASE_SHAPE)
    if frac is None:
        return None
    rgba = phase_field_rgba(frac.shape, frac, fzra)
    buf = io.BytesIO()
    Image.fromarray(rgba, "RGBA").save(buf, format="PNG", optimize=True)
    png = buf.getvalue()
    digest = hashlib.sha256(png).hexdigest()[:16]
    key = f"radar/phase/{ts:%Y%m%dT%H%M}-{digest}.png"
    upload_png(s3, key, png)
    return {"t": ts.strftime("%Y-%m-%dT%H:%M:00Z"), "url": f"{PUBLIC_URL.rstrip('/')}/{key}"}


def write_region_max(s3, since: datetime) -> None:
    """Schreibt `radar/region-max.json`: je Gemeinde die aktuell gemessene
    Spitzenintensität (mm/h) und Hagelwahrscheinlichkeit (%).

    Grundlage ist der jeweils neueste RZC-/POH-Frame. Die Datei wird von der
    automatischen Gewitterwarnung gelesen, damit reale Zellen sofort (ohne
    Modell-Vorlauf) eine Warnung auslösen.
    """
    def load(asset: AssetRef, product: str) -> tuple[np.ndarray, datetime] | None:
        try:
            r = http_get(asset.href, timeout=60)
            r.raise_for_status()
            values, meta = read_h5_grid(r.content)
            img_ts = meta.get("image_time")
            if isinstance(img_ts, datetime):
                asset.ts = img_ts
            converted, _ = _to_mmh(values, meta, product)
            if product == "precip":
                try:
                    wide_by_ts[asset.ts] = sample_to_bbox(converted, meta, NOWCAST_PAD)
                except Exception as exc:
                    print(f"region-max: inflow buffer unavailable (soft) {exc!r}", flush=True)
            return sample_to_bbox(converted, meta), asset.ts
        except Exception as exc:
            print(f"region-max: {product} failed ({exc!r})", flush=True)
            return None

    # Fünf Bilder für 15–20 Minuten Entwicklung, letzte zwei für die Bewegung.
    precip_assets = _newest_assets("precip", since, 5)
    loaded: list[tuple[np.ndarray, datetime]] = []
    wide_by_ts: dict = {}
    for a in precip_assets:
        got = load(a, "precip")
        if got:
            loaded.append(got)

    loaded.sort(key=lambda item: item[1])
    if not loaded:
        print("region-max: no precip field — skipping", flush=True)
        return

    precip = np.nan_to_num(loaded[-1][0], nan=0.0)
    ts_iso = loaded[-1][1].strftime("%Y-%m-%dT%H:%M:00Z")

    hail = np.zeros_like(precip)
    hail_asset = _newest_asset("hail", since)
    if hail_asset:
        got = load(hail_asset, "hail")
        if got:
            hail = np.nan_to_num(got[0], nan=0.0)

    # Verlagerung per Musterabgleich der beiden letzten Radarbilder — wird
    # sowohl für den Warntext als auch für das Anflug-Fenster gebraucht und
    # deshalb vor der Gemeindeauswertung bestimmt.
    motion: dict | None = None
    radar_motion: dict | None = None
    steering: tuple = (None, None)
    if len(loaded) >= 2:
        # 15-Minuten-Basis: grössere Verschiebung hebt das Signal vom Rauschen ab;
        # Fallback auf das direkte Vorgängerbild.
        ref = loaded[0]
        for cand in loaded[:-1]:
            if (loaded[-1][1] - cand[1]).total_seconds() / 60.0 >= 14.0:
                ref = cand
        dt_min = (loaded[-1][1] - ref[1]).total_seconds() / 60.0
        motion = estimate_motion(np.nan_to_num(ref[0], nan=0.0), precip, dt_min)
        if motion is None and ref is not loaded[-2]:
            dt_min = (loaded[-1][1] - loaded[-2][1]).total_seconds() / 60.0
            motion = estimate_motion(np.nan_to_num(loaded[-2][0], nan=0.0), precip, dt_min)
        try:
            from _steering import (blend_steering, centroid_track, guard_direction,
                                   nudge_motion, support_speed_with_steering)
            try:
                model = _steering_wind()
            except Exception as exc:  # noqa: BLE001
                print(f"region-max: 700 hPa wind failed ({exc!r})", flush=True)
                model = None
            try:
                saentis = _saentis_wind()
            except Exception as exc:  # noqa: BLE001
                print(f"region-max: Säntis wind failed ({exc!r})", flush=True)
                saentis = None
            sd, sk = blend_steering(model, saentis)
            steering = (sd, sk)
            print(f"region-max: steering model={model} saentis={saentis} -> {sd}° {sk} km/h", flush=True)
            points = _centroid_points([l for l in loaded if (loaded[-1][1] - l[1]).total_seconds() <= 46 * 60])
            track = centroid_track(points)
            # Der unabhängige Schwerpunkt bestätigt auch kleine, aber konsistente
            # Wanderungen ab 2 km; die bisherige 3-km-Richtungssperre bleibt bestehen.
            speed_track = track or centroid_track(points, min_km=2.0)
            print(f"region-max: centroid track {track}; speed support {speed_track}", flush=True)
            radar_motion = guard_direction(nudge_motion(motion, sd, sk), track, steering_dir=sd)
            # Nur die Nowcast-Bilder dürfen ein bestätigtes, aber vom flächigen
            # Musterabgleich verpasstes Tempo aus dem Höhenwind übernehmen.
            motion = support_speed_with_steering(radar_motion, speed_track, sd, sk)
            motion = guard_direction(motion, speed_track, steering_dir=sd)
            if motion and motion.get("source") == "radar-steering-speed":
                print(f"region-max: wind-supported nowcast speed {motion['kmh']} km/h "
                      f"(radar {motion['radarKmh']}, centroid {motion['centroidKmh']}, "
                      f"steering {motion['steerKmh']})", flush=True)
        except Exception as exc:  # soft-fail: reiner Radarvektor
            print(f"region-max: steering failed ({exc!r})", flush=True)
        if radar_motion is None and motion is not None:
            radar_motion = dict(motion)
        if motion:
            print(
                f"region-max: motion {motion['kmh']} km/h aus {motion['dirFromDeg']}° "
                f"(dt={motion['dtMin']} min, q={motion['quality']})",
                flush=True,
            )
        else:
            print("region-max: no reliable motion estimate", flush=True)

    # Gemessener Vektor für Anflugwarnung und Realitätsabgleich; für Nowcast-Bilder
    # und Ausblick springt bei trockenem/fast leerem Feld der Höhenwind ein.
    if motion is None:
        from _steering import steering_motion
        motion = steering_motion(*steering)
        if motion:
            print(f"region-max: nowcast follows steering wind {motion['kmh']} km/h aus {motion['dirFromDeg']}°", flush=True)

    # Anflug-Felder: das Niederschlagsfeld wird um die Strecke verschoben, die
    # die Zelle in `LEAD_MINUTES` zurücklegt. Ein Blick in dieses verschobene
    # Feld über dem Gemeinderaster zeigt, was die Gemeinde in dieser Zeit
    # erreicht — dadurch warnt die Automatik vor Eintreffen der Zelle.
    lead_fields: list[tuple[int, np.ndarray]] = []
    if radar_motion:
        lead_fields = _lead_fields(precip, radar_motion)

    def area_value(field: np.ndarray, mask: np.ndarray) -> float:
        vals = np.sort(field[mask])[::-1]
        # Flächengestützte Intensität: der MIN_CELL_PIXELS-höchste Wert. Damit
        # löst ein einzelner Ausreisser-Pixel keine Autowarnung mehr aus.
        return float(vals[MIN_CELL_PIXELS - 1]) if vals.size >= MIN_CELL_PIXELS else 0.0

    regions: list[dict] = []
    for rid, name, mask in region_masks():
        if not mask.any():
            continue
        vals = np.sort(precip[mask])[::-1]
        mmh_area = area_value(precip, mask)
        entry = {
            "id": rid,
            "name": name,
            "mmh": round(float(vals[0]), 1),
            "mmhArea": round(mmh_area, 1),
            "poh": round(float(hail[mask].max()), 0) if hail.shape == mask.shape else 0.0,
        }

        # Stärkster Anflug im Korridor (Vorlaufstufen) — nur wenn er die
        # aktuell gemessene Flächenintensität übertrifft, ist er relevant.
        best_lead: tuple[float, float, int] | None = None
        for lead_min, field in lead_fields:
            area = area_value(field, mask)
            if area <= mmh_area:
                continue
            if best_lead is None or area > best_lead[0]:
                best_lead = (area, float(np.sort(field[mask])[::-1][0]), lead_min)
        if best_lead:
            entry["mmhLead"] = round(best_lead[0], 1)
            entry["mmhLeadPeak"] = round(best_lead[1], 1)
            entry["leadMin"] = best_lead[2]

        regions.append(entry)

    ts = ts_iso
    nowcast_frames = []
    try:
        nowcast_frames = publish_tendency_frames(s3, loaded, motion, wide_by_ts.get(loaded[-1][1]),
                                                  tendency_motion=radar_motion)
    except Exception as exc:
        # Failed image publication must never expose partial/missing frames.
        print(f"region-max: intensity tendency unavailable ({exc!r})", flush=True)

    # Getrennte Testbildfolge (nur mit NOWCAST_TEST=1); berührt den Standard nie.
    if os.environ.get("NOWCAST_TEST", "") == "1" and nowcast_frames:
        try:
            publish_test_nowcast(s3, loaded, motion, wide_by_ts, nowcast_frames, since)
        except Exception as exc:
            print(f"nowcast-test: übersprungen ({exc!r})", flush=True)

    phase_field = None
    try:
        phase_field = publish_phase_field(s3, loaded[-1][1])
    except Exception as exc:
        print(f"region-max: phase field unavailable (soft) {exc!r}", flush=True)

    body = {
        "t": ts,
        "phaseField": phase_field,
        "generatedAt": datetime.now(tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "version": RADAR_INGEST_VERSION,
        "regions": regions,
        "motion": radar_motion if radar_motion is not None else motion,
        "nowcastMotion": motion,
        "steering": ({"dirFromDeg": steering[0], "kmh": steering[1]}
                     if steering[0] is not None and steering[1] is not None else None),
        "nowcastFrames": nowcast_frames,
    }

    try:
        from _reality_check import wet_grid, encode
        g = wet_grid(loaded[-1][0])
        s3.put_object(
            Bucket=BUCKET,
            Key="radar/wet-grid.json",
            Body=json.dumps({
                "t": ts, "bbox": BBOX_WGS, "w": int(g.shape[1]), "h": int(g.shape[0]),
                "motion": radar_motion, "rows": encode(g),
            }).encode("utf-8"),
            ContentType="application/json",
            CacheControl="public, max-age=30",
        )
    except Exception as exc:
        print(f"wet-grid: failed (soft) {exc!r}", flush=True)

    s3.put_object(
        Bucket=BUCKET,
        Key="radar/region-max.json",
        Body=json.dumps(body).encode("utf-8"),
        ContentType="application/json",
        CacheControl="public, max-age=30",
    )

    top = sorted(regions, key=lambda r: -r["mmh"])[:3]
    print(
        "region-max: "
        + ", ".join(f"{r['name']}={r['mmh']}mm/h" for r in top)
        + f" (t={body['t']})",
        flush=True,
    )


def cleanup(s3, keep_since: datetime) -> None:
    """Delete radar/*.png objects older than `keep_since`."""
    paginator = s3.get_paginator("list_objects_v2")
    deleted = 0
    for prefix in ("radar/nowcast/", "radar/nowcast-test/", "radar/phase/"):
      for page in paginator.paginate(Bucket=BUCKET, Prefix=prefix):
        for obj in page.get("Contents", []) or []:
            if obj.get("LastModified") and obj["LastModified"] < keep_since:
                s3.delete_object(Bucket=BUCKET, Key=obj["Key"])
                deleted += 1
    for product in COLLECTIONS:
        for page in paginator.paginate(Bucket=BUCKET, Prefix=f"radar/{product}/"):
            for obj in page.get("Contents", []) or []:
                k = obj["Key"]
                # key tail = YYYYMMDDTHHMM.png
                tail = k.rsplit("/", 1)[-1].removesuffix(".png")
                try:
                    ts = datetime.strptime(tail, "%Y%m%dT%H%M").replace(tzinfo=timezone.utc)
                except ValueError:
                    continue
                if ts < keep_since:
                    s3.delete_object(Bucket=BUCKET, Key=k)
                    deleted += 1
    if deleted:
        print(f"cleanup: deleted {deleted} old frames", flush=True)


def purge_all_radar_pngs(s3) -> int:
    """Delete all generated radar PNGs so a version rebuild cannot mix frames."""
    paginator = s3.get_paginator("list_objects_v2")
    purged = 0
    for product in COLLECTIONS:
        for page in paginator.paginate(Bucket=BUCKET, Prefix=f"radar/{product}/"):
            for obj in page.get("Contents", []) or []:
                s3.delete_object(Bucket=BUCKET, Key=obj["Key"])
                purged += 1
    return purged


ASSET_INDEX_KEY = "radar/asset-index.json"
TIMING_KEY = "radar/ingest-timing.json"


def known_asset_key(index: dict, existing: set, product: str, name: str) -> str | None:
    """Bildschlüssel einer schon verarbeiteten Quelldatei – nur wenn das Bild
    der aktuellen Generation wirklich noch im Speicher liegt."""
    key = index.get(f"{product}/{name}")
    if not isinstance(key, str) or key not in existing:
        return None
    if product == "precip" and not key.startswith(f"radar/precip/{RADAR_INGEST_VERSION}/"):
        return None
    return key


def load_asset_index(s3) -> dict:
    try:
        body = json.loads(s3.get_object(Bucket=BUCKET, Key=ASSET_INDEX_KEY)["Body"].read().decode("utf-8"))
        if body.get("version") == RADAR_INGEST_VERSION and isinstance(body.get("assets"), dict):
            return body["assets"]
    except Exception:  # noqa: BLE001 – fehlendes Verzeichnis = alles neu prüfen
        pass
    return {}


def save_asset_index(s3, assets: dict) -> None:
    try:
        s3.put_object(
            Bucket=BUCKET, Key=ASSET_INDEX_KEY,
            Body=json.dumps({"version": RADAR_INGEST_VERSION, "assets": assets}).encode("utf-8"),
            ContentType="application/json", CacheControl="no-store",
        )
    except Exception as exc:  # noqa: BLE001
        print(f"asset index: not saved (soft) {exc!r}", flush=True)


def list_existing_radar_keys(s3) -> set:
    try:
        keys: set = set()
        paginator = s3.get_paginator("list_objects_v2")
        for product in COLLECTIONS:
            for page in paginator.paginate(Bucket=BUCKET, Prefix=f"radar/{product}/"):
                for obj in page.get("Contents", []) or []:
                    keys.add(obj["Key"])
        return keys
    except Exception as exc:  # noqa: BLE001 – ohne Liste gilt nichts als vorhanden
        print(f"asset index: listing failed (soft) {exc!r}", flush=True)
        return set()


def publish_timing(s3, stages: dict, status: dict, processed: int, skipped: int, total: float) -> None:
    """Schrittzeiten des Laufs öffentlich ablegen und ausgeben, damit Engpässe
    ohne Zugriff auf das geschützte Protokoll erkennbar bleiben."""
    line = " | ".join(f"{k}={v}s" for k, v in stages.items())
    print(f"timing: total={total:.0f}s | {line}", flush=True)
    try:
        s3.put_object(
            Bucket=BUCKET, Key=TIMING_KEY,
            Body=json.dumps({
                "generatedAt": datetime.now(tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "sha": os.environ.get("GITHUB_SHA", "local")[:7],
                "totalSeconds": round(total, 1), "stages": stages, "status": status,
                "processed": processed, "skippedExisting": skipped,
            }).encode("utf-8"),
            ContentType="application/json", CacheControl="no-store",
        )
    except Exception as exc:  # noqa: BLE001
        print(f"timing: not published (soft) {exc!r}", flush=True)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        try:
            with open(summary, "a", encoding="utf-8") as fh:
                fh.write(f"Radarimport {total:.0f} s – {line}\n")
        except OSError:
            pass


def write_manifest(s3) -> None:
    """List all current radar/*.png keys and build frames.json."""
    paginator = s3.get_paginator("list_objects_v2")
    frames: dict[str, dict] = {}  # ts_iso → {ts, precipUrl?, hailUrl?}
    for product in COLLECTIONS:
        for page in paginator.paginate(Bucket=BUCKET, Prefix=f"radar/{product}/"):
            for obj in page.get("Contents", []) or []:
                k = obj["Key"]
                if product == 'precip' and not k.startswith(f'radar/precip/{RADAR_INGEST_VERSION}/'):
                    continue
                tail = k.rsplit("/", 1)[-1].removesuffix(".png")
                try:
                    ts = datetime.strptime(tail, "%Y%m%dT%H%M").replace(tzinfo=timezone.utc)
                except ValueError:
                    continue
                iso = ts.strftime("%Y-%m-%dT%H:%M:00Z")
                entry = frames.setdefault(iso, {"t": iso})
                url = f"{PUBLIC_URL}/{k}"
                if product == "precip":
                    entry["precipUrl"] = url
                else:
                    entry["hailUrl"] = url
    sorted_frames = sorted(frames.values(), key=lambda x: x["t"])
    if not any('precipUrl' in f for f in sorted_frames):
        raise ValueError('No current-generation radar images; retaining previous manifest')
    body: dict = {
        "bbox": BBOX_WGS,
        "generatedAt": datetime.now(tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "version": RADAR_INGEST_VERSION,
        "frames": sorted_frames,
    }
    if not sorted_frames:
        body["warning"] = "current ingest produced no usable radar PNG frames"
    s3.put_object(
        Bucket=BUCKET,
        Key="radar/frames.json",
        Body=json.dumps(body).encode("utf-8"),
        ContentType="application/json",
        CacheControl="public, max-age=30",
    )
    print(f"manifest: {len(sorted_frames)} frames", flush=True)


def main() -> int:
    github_sha = os.environ.get("GITHUB_SHA", "local")
    github_ref = os.environ.get("GITHUB_REF", "local")
    print(
        f"RADAR INGEST START version={RADAR_INGEST_VERSION} lookback={LOOKBACK}h "
        f"retention={RETENTION}h sha={github_sha} ref={github_ref}",
        flush=True,
    )
    if not BUCKET or not PUBLIC_URL:
        sys.exit("R2_BUCKET and R2_PUBLIC_URL must be set")
    s3 = make_s3()
    t_start = time.monotonic()
    now = datetime.now(tz=timezone.utc)
    since = now - timedelta(hours=LOOKBACK)

    # Versions-Migration: wenn das bestehende Manifest eine alte INGEST-Version
    # hat, sind alle bisherigen PNGs möglicherweise unter falsch abgeleiteten
    # Dateinamens-Zeitstempeln gespeichert. Einmaliges Purge, damit der neue
    # Run direkt mit sauberen, aus H5-Metadaten abgeleiteten Zeiten startet.
    try:
        existing = s3.get_object(Bucket=BUCKET, Key="radar/frames.json")
        existing_body = json.loads(existing["Body"].read().decode("utf-8"))
        existing_version = existing_body.get("version")
        if existing_version != RADAR_INGEST_VERSION:
            print(
                f"version migration: {existing_version!r} → {RADAR_INGEST_VERSION!r}; "
                f"retaining old PNGs while publishing the new generation",
                flush=True,
            )
    except Exception as exc:
        print(f"version migration: no existing manifest or purge failed ({exc!r})", flush=True)


    stages: dict[str, float] = {}
    t_stage = time.monotonic()

    def lap(name: str) -> None:
        nonlocal t_stage
        nowm = time.monotonic()
        stages[name] = round(stages.get(name, 0.0) + nowm - t_stage, 1)
        t_stage = nowm

    # Bereits verarbeitete Quelldateien nicht erneut laden: die Bildzeit steht
    # erst in der Datei, deshalb merkt sich ein kleines Verzeichnis, welches
    # Bild aus welcher Quelldatei entstand. Fehlt es oder das Bild, läuft alles
    # wie bisher (laden, Zeit lesen, Existenz prüfen).
    asset_index = load_asset_index(s3)
    existing_keys = list_existing_radar_keys(s3) if asset_index else set()
    new_index: dict[str, str] = {}
    lap("vorbereitung")

    processed = 0
    skipped_existing = 0
    failed: dict[str, list[str]] = {p: [] for p in COLLECTIONS}
    candidates: dict[str, int] = {p: 0 for p in COLLECTIONS}
    precip_assets_all: list[AssetRef] = []
    for product in COLLECTIONS:
        print(f"== {product} (since {since.isoformat()}) ==", flush=True)
        try:
            assets = list_recent_assets(product, since)
        except Exception as exc:
            print(f"  STAC error: {exc}", flush=True)
            continue
        candidates[product] = len(assets)
        print(f"  {len(assets)} candidate frames", flush=True)
        if product == "precip":
            precip_assets_all = list(assets)
        for a in assets:
            known = known_asset_key(asset_index, existing_keys, a.product, a.key)
            if known:
                new_index[f"{a.product}/{a.key}"] = known
                skipped_existing += 1
                continue
            # Per-Asset Retry: ein Fehler bei einem einzelnen Frame darf
            # weder den Rest des Produkts noch das andere Produkt abbrechen.
            ok = False
            last_exc: Exception | None = None
            for attempt in range(2):
                try:
                    done_key = process_asset(s3, a)
                    if done_key:
                        ok = True
                        processed += 1
                        new_index[f"{a.product}/{a.key}"] = done_key
                    break
                except Exception as exc:
                    last_exc = exc
                    print(
                        f"  ! attempt {attempt + 1}/2 failed for {a.key}: {exc!r}",
                        flush=True,
                    )
                    time.sleep(1.5 * (attempt + 1))
            if not ok:
                failed[product].append(a.ts.strftime("%Y%m%dT%H%M"))
                print(f"  X giving up on {a.key}: {last_exc!r}", flush=True)

    lap("radarbilder")
    if new_index != asset_index:
        save_asset_index(s3, new_index)
    print(
        f"summary: processed={processed} skipped_existing={skipped_existing} "
        f"failed_precip={len(failed['precip'])} failed_hail={len(failed['hail'])}",
        flush=True,
    )
    for product, tags in failed.items():
        if tags:
            print(f"  failed {product}: {', '.join(tags[:20])}{' ...' if len(tags) > 20 else ''}", flush=True)

    # Bucket-Inventur + Lückenstatistik, damit klar ist was wirklich in R2 liegt.
    try:
        paginator = s3.get_paginator("list_objects_v2")
        inventory: dict[str, set[str]] = {p: set() for p in COLLECTIONS}
        for product in COLLECTIONS:
            for page in paginator.paginate(Bucket=BUCKET, Prefix=f"radar/{product}/"):
                for obj in page.get("Contents", []) or []:
                    tail = obj["Key"].rsplit("/", 1)[-1].removesuffix(".png")
                    inventory[product].add(tail)
            print(
                f"  R2 inventory radar/{product}/: {len(inventory[product])} objects",
                flush=True,
            )
        # Asymmetrie precip vs hail (Frames mit nur einem Produkt → halb-leere Animation)
        only_precip = inventory["precip"] - inventory["hail"]
        only_hail = inventory["hail"] - inventory["precip"]
        print(
            f"  asymmetry: only_precip={len(only_precip)} only_hail={len(only_hail)}",
            flush=True,
        )
    except Exception as exc:
        print(f"  R2 inventory error: {exc!r}", flush=True)

    status: dict[str, str] = {"frames": f"{processed} new"}
    lap("inventur")

    try:
        retry_r2("cleanup", lambda: cleanup(s3, now - timedelta(hours=RETENTION)))
        status["cleanup"] = "ok"
    except Exception as exc:
        # Weicher Fehler: alte Objekte werden beim naechsten Lauf entfernt.
        print(f"cleanup: failed, skipping ({exc!r})", flush=True)
        status["cleanup"] = "failed (soft)"
    lap("aufraeumen")

    manifest_ok = True
    try:
        retry_r2("manifest", lambda: write_manifest(s3))
        status["manifest"] = "ok"
    except Exception as exc:
        manifest_ok = False
        print(f"manifest: FAILED after retries ({exc!r})", flush=True)
        status["manifest"] = "FAILED"
    lap("manifest")

    try:
        retry_r2("region-max", lambda: write_region_max(s3, now - timedelta(hours=2)))
        status["region-max"] = "ok"
    except Exception as exc:
        print(f"region-max: failed ({exc!r})", flush=True)
        status["region-max"] = "failed (soft)"
    lap("nowcast")

    # Gemessene Summen (CombiPrecip) für die Summenkarte – weicher Fehler.
    try:
        from ingest_precip_sums import run as run_sums
        run_sums(s3, BUCKET, phase_at=sums_phase_at, phase_bbox=BBOX_WGS, temp_at=sums_temp_at)
        status["sums"] = "ok"
    except Exception as exc:
        print(f"sums: failed ({exc!r})", flush=True)
        status["sums"] = "failed (soft)"
    lap("summen")
    publish_timing(s3, stages, status, processed, skipped_existing, time.monotonic() - t_start)


    print(
        "result: " + " | ".join(f"{k}={v}" for k, v in status.items()),
        flush=True,
    )
    if not manifest_ok:
        print(
            "exiting 1: radar/frames.json could not be written, "
            "map would not see the new frames",
            flush=True,
        )
        return 1
    print(f"done: processed {processed} new frames", flush=True)
    return 0



if __name__ == "__main__":
    sys.exit(main())
