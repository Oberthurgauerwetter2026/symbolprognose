"""Produktive Radarprognose: ICON-D2 direkt vom DWD, native Viertelstunden.

Schreibt inhaltsadressierte PNGs vor beiden Manifesten. Nur vollständige
Bildfolgen eines bestätigten Laufs bis Laufstart +48 h werden veröffentlicht.
Messung/Nowcast und die separaten 72-h-Summen bleiben unberührt.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import _icon_d2 as d2

UTC = timezone.utc
VERSION = "d2-native-v1"
PREFIX = "radar/forecast-d2/"
MANIFEST_KEY = "radar/forecast-d2.json"
CACHE_PREFIX = PREFIX + "cache-v2/"
NOTE = ("Originale 15-Minuten-Niederschlagsfelder von ICON-D2 (DWD), nächste Modellzelle je Rasterpunkt; "
        "keine Verlagerung, keine berechneten Zwischenbilder")
#: Aufsummierte Mengen und Nullgradgrenze alle 15 Minuten, 2-m-Temperatur und Taupunkt stündlich.
ACCUM_VARS = ("TOT_PREC", "SNOW_GSP")
QUARTER_VARS = ("HZEROCL",)
HOURLY_VARS = ("T_2M", "TD_2M")


def log(msg: str) -> None:
    print(f"icon-d2: {msg}", flush=True)


def http_text(url: str) -> str:
    import requests

    r = requests.get(url, timeout=30)
    r.raise_for_status()
    return r.text


def download(url: str, path: str) -> str:
    import requests

    err: Exception | None = None
    for attempt in range(4):
        try:
            r = requests.get(url, timeout=(20, 90))
            if r.status_code == 200 and r.content:
                with open(path + ".part", "wb") as fh:
                    fh.write(r.content)
                os.replace(path + ".part", path)
                return path
            err = RuntimeError(f"HTTP {r.status_code} {url}")
            if r.status_code == 404:
                break
        except Exception as exc:  # noqa: BLE001 - nächster Versuch
            err = exc
        time.sleep(2 + 3 * attempt)
    raise err or RuntimeError(url)


def read_grib(path: str, run: datetime | None = None, minutes: int | None = None):
    """Werte des natives Gitters; prüft Lauf und Gültigkeitszeit der Datei gegen die Erwartung."""
    import eccodes
    import numpy as np

    with open(path, "rb") as fh:
        h = eccodes.codes_grib_new_from_file(fh)
        try:
            if run is not None:
                got = f"{eccodes.codes_get(h, 'dataDate'):08d}{eccodes.codes_get(h, 'dataTime'):04d}"
                if got != run.strftime("%Y%m%d%H%M"):
                    raise ValueError(f"{os.path.basename(path)}: Lauf {got} statt {run:%Y%m%d%H%M}")
                if minutes is not None:
                    valid = f"{eccodes.codes_get(h, 'validityDate'):08d}{eccodes.codes_get(h, 'validityTime'):04d}"
                    want = d2.frame_time(run, minutes).strftime("%Y%m%d%H%M")
                    if valid != want:
                        raise ValueError(f"{os.path.basename(path)}: gültig {valid} statt {want}")
            eccodes.codes_set(h, "missingValue", -9999.0)
            v = np.asarray(eccodes.codes_get_values(h), dtype=np.float32)
        finally:
            eccodes.codes_release(h)
    v[v == -9999.0] = np.nan
    return v


def find_run(now: datetime) -> datetime | None:
    runs = d2.parse_runs(http_text(f"{d2.DWD_BASE}/TOT_PREC/r/"))

    def complete(run: datetime) -> bool:
        try:
            return all(d2.run_complete(http_text(d2.run_url(a, run)), http_text(d2.run_url(b, run)))
                       for a, b in (("TOT_PREC", "T_2M"), ("SNOW_GSP", "TD_2M"), ("HZEROCL", "T_2M")))
        except Exception as exc:  # noqa: BLE001 - Lauf (noch) nicht lesbar
            log(f"Lauf {run:%Y-%m-%dT%H} nicht prüfbar ({exc!r})")
            return False

    return d2.pick_run(runs, complete, now)


def fetch_run(run: datetime, bbox: dict, n_lat: int, n_lon: int, workers: int = 8) -> dict:
    """Lädt und dekodiert einen Lauf; Rückgabe als Felder (Zeit, Punkte) im Zielraster."""
    import numpy as np

    lats, lons = d2.grid_axes(bbox, n_lat, n_lon)
    q, hrs = d2.precip_steps(), d2.hourly_steps()
    jobs = [(v, m) for v in ACCUM_VARS + QUARTER_VARS for m in q] + [(v, m) for v in HOURLY_VARS for m in hrs]
    jobs += [("CLAT", 0), ("CLON", 0), ("HSURF", 0)]
    with tempfile.TemporaryDirectory(prefix="icond2_") as tmp:
        path = lambda v, m: os.path.join(tmp, f"{v}_{m:04d}.grib2")  # noqa: E731
        t0 = time.monotonic()
        with ThreadPoolExecutor(workers) as ex:
            list(ex.map(lambda j: download(d2.file_url(j[0], run, j[1]), path(*j)), jobs))
        log(f"{len(jobs)} Originaldateien in {time.monotonic() - t0:.0f} s geladen")
        # Statische Felder tragen kein Laufdatum der Prognose – nur lesen.
        cells = d2.nearest_cells(read_grib(path("CLAT", 0)), read_grib(path("CLON", 0)), lats, lons)
        elev = read_grib(path("HSURF", 0))[cells]
        acc = {v: np.stack([np.nan_to_num(read_grib(path(v, m), run, m)[cells]) for m in q]) for v in ACCUM_VARS}
        hourly = {v: np.stack([read_grib(path(v, m), run, m)[cells] for m in hrs]) for v in HOURLY_VARS}
        fzl = np.stack([read_grib(path("HZEROCL", m), run, m)[cells] for m in q])
    return {
        "elev": elev.astype(np.float32),
        "precip": d2.rates_mmh(acc["TOT_PREC"]),
        # Schneefall wie in der Standardprognose in cm/h (Wasserwert × 0.7).
        "snow": 0.7 * d2.rates_mmh(acc["SNOW_GSP"]),
        "temp": hourly["T_2M"] - 273.15,
        "dew": hourly["TD_2M"] - 273.15,
        # Originale Viertelstundenwerte; Zeile k gehört zum Schritt k (0 = Laufbeginn).
        "fzl": fzl,
    }


def pack(data: dict) -> bytes:
    import numpy as np

    buf = io.BytesIO()
    np.savez_compressed(buf, **data)
    return buf.getvalue()


def unpack(raw: bytes) -> dict:
    import numpy as np

    with np.load(io.BytesIO(raw)) as z:
        return {k: z[k] for k in z.files}


def build(data: dict, run: datetime, bbox: dict, n_lat: int, n_lon: int, now: datetime,
          put, public_url: str, prev: dict | None, budget_s: float, measured: bool = True) -> dict | None:
    """Rendert die Bildfolge ab jetzt −1 h; None, wenn nichts Brauchbares entsteht."""
    import numpy as np
    import ingest_openmeteo as om
    from _phase import freezing_rain_point, phase_temp

    lats, lons = d2.grid_axes(bbox, n_lat, n_lon)
    steps = d2.precip_steps()[1:]
    times = [d2.frame_time(run, m) for m in steps]
    temp_q = np.stack([d2.interp_hourly(data["temp"], m) for m in steps])
    dew_q = np.stack([d2.interp_hourly(data["dew"], m) for m in steps])
    elev = np.where(np.isfinite(data["elev"]), data["elev"], np.nan).tolist()
    ctx = None
    if measured:
        try:
            from _measured_phase import forecast_context
            ctx = forecast_context(lats.tolist(), lons.tolist(), [d2.iso(t) for t in times], temp_q.T, dew_q.T, now)
        except Exception as exc:  # noqa: BLE001 - ohne Messungen gilt das Modell
            log(f"Stationsabgleich nicht verfügbar ({exc!r})")
    run_iso = d2.iso(run)
    reuse = d2.reusable_frames(prev, run_iso, VERSION, now)
    base = public_url.rstrip("/")
    started = time.monotonic()
    frames: list[dict] = []
    rendered = reused = 0
    for k, t in enumerate(times):
        if t < now - timedelta(hours=1):
            continue
        old = reuse.get(d2.iso(t))
        if old:
            frames.append(old)
            reused += 1
            continue
        if time.monotonic() - started > budget_s:
            log(f"Zeitbudget erreicht bei {d2.iso(t)} – Rest folgt im nächsten Durchgang")
            break
        precip = data["precip"][k]
        snow = data["snow"][k].tolist()
        raw_temp = temp_q[k].tolist()
        dew = dew_q[k].tolist()
        # Fehlende Nullgradgrenze (ganze Säule unter 0 °C) bleibt fehlend.
        fzl = data["fzl"][k + 1].tolist()
        fzra = freezing_rain_point(precip.tolist(), snow, raw_temp, fzl, elev).tolist()
        temp = phase_temp(raw_temp, dew, fzl, elev, precip.tolist()).tolist()
        png = om._render_frame_png(
            n_lat, n_lon, precip.tolist(), min_area_px=14, snow_cm_row_major=snow, temp_c_row_major=temp,
            elev_row_major=elev, fzra_row_major=fzra, measured_context=ctx, frame_time=t,
            raw_temp_row_major=raw_temp, dew_row_major=dew, roughen=False,
        )
        key = f"{PREFIX}{t:%Y%m%dT%H%M}-{hashlib.sha256(png).hexdigest()[:20]}.png"
        put(key, png)
        rendered += 1
        frames.append({"t": d2.iso(t), "url": f"{base}/{key}", "hasPrecip": bool((precip > 0.05).any())})
    # Nur der lückenlose Anfang zählt.
    for i in range(1, len(frames)):
        if not d2.gapless(frames[i - 1:i + 1]):
            frames = frames[:i]
            break
    if len(frames) < 8 or frames[-1]["t"] != d2.iso(times[-1]):
        return None
    return {
        "version": VERSION, "experimental": False, "note": NOTE, "model": "icon-d2",
        "dataSource": "DWD Open Data (GRIB2, natives Gitter)",
        "run": run_iso, "runStatus": "confirmed",
        "generatedAt": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stepMinutes": d2.STEP_MIN, "end": frames[-1]["t"], "runEnd": d2.iso(times[-1]),
        "grid": {"nLat": n_lat, "nLon": n_lon, "sampling": "nearest-cell"},
        "stationPhase": ctx is not None,
        "stats": {"rendered": rendered, "reused": reused},
        "frames": frames,
    }



def radar_manifest(manifest: dict, bbox: dict) -> dict:
    """Standard manifest; no CH extension, no mixed runs, unchanged PNG URLs."""
    frames = [{"t": f["t"], "precipUrl": f["url"], "source": "icon-d2",
               "hasPrecip": f.get("hasPrecip", False)} for f in manifest["frames"]]
    if not frames or not d2.gapless(frames) or frames[-1]["t"] != manifest["runEnd"]:
        raise ValueError("ICON-D2 forecast must reach the complete 48-hour run end")
    # Python sampling uses snake_case; the public map contract uses camelCase.
    public_bbox = {name: bbox[key] for name, key in (
        ("minLat", "min_lat"), ("maxLat", "max_lat"),
        ("minLon", "min_lon"), ("maxLon", "max_lon"),
    )}
    return {
        "version": VERSION, "bbox": public_bbox, "generatedAt": manifest["generatedAt"],
        "dataUpdatedAt": manifest["generatedAt"], "coverage": 100,
        "horizon": {"end": manifest["runEnd"]}, "validation": {"status": "ok"},
        "models": {"icon-d2": {"used": True, "run": manifest["run"], "runStatus": "confirmed",
                               "firstFrame": frames[0]["t"], "lastFrame": frames[-1]["t"]}},
        "frames": frames,
    }

def purge(s3, bucket: str, manifests: list[dict | None], run_iso: str, now: datetime) -> int:
    keep = {f["url"].split("/" + PREFIX, 1)[-1] for m in manifests if m for f in m.get("frames") or []}
    cutoff = now - timedelta(hours=6)
    n = 0
    for page in s3.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=PREFIX):
        for obj in page.get("Contents", []) or []:
            key, mod = obj["Key"], obj.get("LastModified")
            if mod is None or mod >= cutoff or key.removeprefix(PREFIX) in keep:
                continue
            if key.startswith(CACHE_PREFIX) and run_iso.replace(":", "") in key:
                continue
            s3.delete_object(Bucket=bucket, Key=key)
            n += 1
    return n


def main() -> int:
    import ingest_openmeteo as om

    dry = sys.argv[sys.argv.index("--dry-run") + 1] if "--dry-run" in sys.argv else None
    now = datetime.now(UTC)
    bbox = om._bbox()
    n_lat, n_lon = om.envi("GRID_LAT_CH2", 107), om.envi("GRID_LON_CH2", 152)
    budget = om.envf("D2_TEST_BUDGET_S", 420.0)
    run = find_run(now)
    if run is None:
        log("kein vollständiger aktueller Lauf – letztes gültiges Manifest bleibt")
        return 1
    run_iso = d2.iso(run)
    cache_name = f"{run_iso.replace(':', '')}-{n_lat}x{n_lon}.npz"
    if dry:
        os.makedirs(dry, exist_ok=True)
        cache_path = os.path.join(dry, cache_name)
        if os.path.exists(cache_path):
            data = unpack(open(cache_path, "rb").read())
        else:
            data = fetch_run(run, bbox, n_lat, n_lon)
            open(cache_path, "wb").write(pack(data))
        mpath = os.path.join(dry, "forecast-d2.json")
        prev = json.load(open(mpath)) if os.path.exists(mpath) else None

        def put(key: str, png: bytes) -> None:
            p = os.path.join(dry, key)
            os.makedirs(os.path.dirname(p), exist_ok=True)
            open(p, "wb").write(png)

        manifest = build(data, run, bbox, n_lat, n_lon, now, put, os.environ.get("R2_PUBLIC_URL", "http://localhost"),
                         prev, budget, measured="--no-stations" not in sys.argv)
        if manifest:
            json.dump(manifest, open(mpath, "w"), separators=(",", ":"))
        log(f"Probelauf {run_iso}: {manifest and manifest['stats']}")
        return 0

    s3, bucket, public_url = om.make_s3(), om.env("R2_BUCKET"), om.env("R2_PUBLIC_URL")
    try:
        prev = json.loads(s3.get_object(Bucket=bucket, Key=MANIFEST_KEY)["Body"].read())
    except Exception:  # noqa: BLE001 - erster Lauf
        prev = None
    try:
        data = unpack(s3.get_object(Bucket=bucket, Key=CACHE_PREFIX + cache_name)["Body"].read())
        log(f"Lauf {run_iso} aus dem Zwischenspeicher")
    except Exception:  # noqa: BLE001 - neuer Lauf
        data = fetch_run(run, bbox, n_lat, n_lon)
        s3.put_object(Bucket=bucket, Key=CACHE_PREFIX + cache_name, Body=pack(data),
                      ContentType="application/octet-stream", CacheControl="no-store")

    def put(key: str, png: bytes) -> None:
        s3.put_object(Bucket=bucket, Key=key, Body=png, ContentType="image/png",
                      CacheControl="public, max-age=31536000, immutable")

    manifest = build(data, run, bbox, n_lat, n_lon, now, put, public_url, prev, budget)
    if manifest is None:
        log("keine brauchbare Bildfolge – letztes gültiges Manifest bleibt")
        return 1
    standard = radar_manifest(manifest, bbox)
    s3.put_object(Bucket=bucket, Key=MANIFEST_KEY, Body=json.dumps(manifest, separators=(",", ":")).encode(),
                  ContentType="application/json", CacheControl="public, max-age=30")
    s3.put_object(Bucket=bucket, Key="radar/forecast-frames.json",
                  Body=json.dumps(standard, separators=(",", ":")).encode(),
                  ContentType="application/json", CacheControl="public, max-age=30")
    log(f"Lauf {run_iso}: {len(manifest['frames'])} Bilder bis {manifest['end']}, {manifest['stats']}, "
        f"Stationsabgleich {'ja' if manifest['stationPhase'] else 'nein'}")
    try:
        log(f"{purge(s3, bucket, [manifest, prev], run_iso, now)} alte Objekte entfernt")
    except Exception as exc:  # noqa: BLE001 - Aufräumen ist nachrangig
        log(f"Aufräumen verschoben ({exc!r})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
