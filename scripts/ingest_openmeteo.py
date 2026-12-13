#!/usr/bin/env python3
"""
Open-Meteo -> Cloudflare R2 Cache (Oberthurgau / Symbolprognose).

3-Phasen-Schema (analog Amriswil-Projekt):

  phase1 / phaseB  ICON-CH1 minutely_15 precipitation, -12h … +33h
                   (Radar / Nowcast — bestehender Frame-Erzeuger)
  phase2           ICON-CH2 hourly precipitation, +0 … +5 d (Sparse-Grid:
                   Wind, Zahlenwerte). Die Prognose-PNGs nach dem CH1-Ende
                   kommen aus dem eigenen CH2-Gitter in nativer Auflösung
                   (build_grid_ch2), je Modelllauf nur einmal abgerufen.
  phaseA           Multi-Modell hourly+daily, +0 … +7 d
                   (Symbolprognose, Wochenforecast)
  phaseC           Bias-Lookback hourly, -7 d … +1 d, best_match
                   (für statistische Korrekturen / Reviews)

phase1 + phase2 bleiben für Backwards-Compat mit src/lib/radar.functions.ts.

ENV (required):
  R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
ENV (optional):
  OPENMETEO_OUT_KEY  default "openmeteo/forecast.json"
  BBOX_MIN_LAT/MAX_LAT/MIN_LON/MAX_LON  default = Oberthurgau
  GRID_LAT (default 9), GRID_LON (default 14)
"""
from __future__ import annotations

import io
import hashlib
import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

import requests

import _model_runs as mr
# `_advect_variant` braucht numpy und wird darum erst bei Gebrauch geladen: der
# Schritt «Resolve model runs» und der Shard-Abruf laufen ohne numpy.

#: Experimentelle Testbildfolge «Natürlich – Advektion Test» (getrennt, soft-fail).
ADVECT_TEST = os.environ.get("ADVECT_TEST", "") == "1"

VERSION = "oberthurgau-openmeteo-cache-v6-ch2-native-runs"
API = "https://api.open-meteo.com/v1/forecast"

# Farbskala (mm/h → RGBA) — MUSS mit
# scripts/ingest_radar.py::PRECIP_SCALE und SCALE in
# src/components/maps/radar-map.tsx übereinstimmen.
PRECIP_SCALE: list[tuple[float, tuple[int, int, int, int]]] = [
    (0.1,   (120, 180, 235, 245)),
    (0.3,   ( 95, 155, 220, 255)),
    (0.8,   ( 40,  90, 195, 255)),
    (2.0,   ( 55, 170,  75, 255)),
    (5.0,   (245, 220,  55, 255)),
    (15.0,  (240, 140,  35, 255)),
    (40.0,  (220,  40,  40, 255)),
    (80.0,  (170,  40, 180, 255)),
]


def env(name: str) -> str:
    v = os.environ.get(name)
    if not v:
        sys.exit(f"missing required env var: {name}")
    return v


def envf(name: str, default: float) -> float:
    return float(os.environ.get(name, default))


def envi(name: str, default: int) -> int:
    return int(os.environ.get(name, default))


def make_s3():
    import boto3  # lazy: Shard-Runner brauchen kein R2

    return boto3.client(
        "s3",
        endpoint_url=f"https://{env('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com",
        aws_access_key_id=env("R2_ACCESS_KEY_ID"),
        aws_secret_access_key=env("R2_SECRET_ACCESS_KEY"),
        region_name="auto",
    )


def _bbox():
    return {
        "min_lat": envf("BBOX_MIN_LAT", 46.6),
        "max_lat": envf("BBOX_MAX_LAT", 48.6),
        "min_lon": envf("BBOX_MIN_LON", 7.4),
        "max_lon": envf("BBOX_MAX_LON", 11.6),
    }


def build_grid():
    """Grobe Radar/Wind-/Bias-Punkte (~5–7 km) — Kompat-Grid für phase2/A/C
    und für den bias-correction-Pfad in radar.functions.ts."""
    bb = _bbox()
    n_lat = envi("GRID_LAT", 22)
    n_lon = envi("GRID_LON", 36)
    lats = [bb["min_lat"] + (bb["max_lat"] - bb["min_lat"]) * i / (n_lat - 1) for i in range(n_lat)]
    lons = [bb["min_lon"] + (bb["max_lon"] - bb["min_lon"]) * j / (n_lon - 1) for j in range(n_lon)]
    return [(la, lo) for la in lats for lo in lons]


def build_grid_dense():
    """Native-Auflösung fürs Prognose-Raster (~1 km, ICON-CH1 native).
    Ausschliesslich für die PNG-Rasterung genutzt; Werte werden NICHT als
    grosse Zahlenlisten an den Client geschickt."""
    bb = _bbox()
    n_lat = envi("GRID_LAT_DENSE", 140)
    n_lon = envi("GRID_LON_DENSE", 180)
    lats = [bb["min_lat"] + (bb["max_lat"] - bb["min_lat"]) * i / (n_lat - 1) for i in range(n_lat)]
    lons = [bb["min_lon"] + (bb["max_lon"] - bb["min_lon"]) * j / (n_lon - 1) for j in range(n_lon)]
    pts = [(la, lo) for la in lats for lo in lons]
    return lats, lons, pts


def build_grid_ch2():
    """Eigenes Abfragegitter für die ICON-CH2-Prognose-PNGs. Ohne Vorgabe die
    native Modellauflösung (~2.1 km), aus der echten Ausdehnung berechnet:
    ein Längengrad ist hier nur ~75 km breit, ein Breitengrad ~111 km. Der
    Workflow setzt bewusst das CH1-Gitter (66×96), um Open-Meteo-Abrufe zu sparen."""
    bb = _bbox()
    native = mr.native_grid_shape(bb, mr.MODELS["icon-ch2"]["native_km"])
    n_lat = envi("GRID_LAT_CH2", native[0])
    n_lon = envi("GRID_LON_CH2", native[1])
    lats = [bb["min_lat"] + (bb["max_lat"] - bb["min_lat"]) * i / (n_lat - 1) for i in range(n_lat)]
    lons = [bb["min_lon"] + (bb["max_lon"] - bb["min_lon"]) * j / (n_lon - 1) for j in range(n_lon)]
    pts = [(la, lo) for la in lats for lo in lons]
    return lats, lons, pts


def grid_axes_from_points(pts: list[tuple[float, float]]) -> tuple[list[float], list[float]]:
    """Extrahiert lat/lon-Achsen aus einer row-major Punktliste."""
    lats = sorted({p[0] for p in pts})
    lons = sorted({p[1] for p in pts})
    return lats, lons



#: Zähler für die Abschluss-Zusammenfassung — macht den Abbruchgrund
#: (Rate-Limit vs. Timeout) im GitHub-Log sofort sichtbar.
FETCH_STATS: dict = {"requests": 0, "http429": 0, "timeouts": 0, "otherErrors": 0}


#: Spätester Zeitpunkt (time.time()) für weitere Anfragen. Danach gibt der
#: Abruf sauber auf, statt vom Zeitlimit des Jobs ohne Meldung beendet zu werden.
DEADLINE: float | None = None

#: Grund, sobald Open-Meteo das Tages- oder Stundenkontingent der Runner-Adresse
#: als erschöpft meldet. Solche Sperren lösen sich nicht in Minuten: Jede weitere
#: Anfrage dieses Jobs wird sofort übersprungen statt minutenlang wiederholt.
QUOTA_BLOCKED: str | None = None

_HTTP = threading.local()


#: Gemeinsame Erkennung einer Kontingentsperre.
quota_block_reason = mr.quota_block_reason


@contextmanager
def time_budget(seconds: float):
    """Begrenzt einen freiwilligen Abschnitt zeitlich, ohne ein bereits engeres
    Zeitbudget zu lockern."""
    global DEADLINE
    before = DEADLINE
    if seconds > 0:
        mine = time.time() + seconds
        DEADLINE = mine if before is None else min(before, mine)
    try:
        yield
    finally:
        DEADLINE = before


def _time_left() -> float:
    return float("inf") if DEADLINE is None else DEADLINE - time.time()


def _session(reset: bool = False):
    """Eine dauerhafte Verbindung je Thread. Einzelne Runner erreichen
    Open-Meteo bei jedem neuen Verbindungsaufbau erst im zweiten Anlauf; eine
    offene Verbindung umgeht das. Nach einem Fehler wird sie neu aufgebaut."""
    sess = getattr(_HTTP, "session", None)
    if reset and sess is not None:
        try:
            sess.close()
        except Exception:  # noqa: BLE001
            pass
        sess = None
    if sess is None:
        sess = requests.Session()
        _HTTP.session = sess
    return sess


def fetch(label: str, params: dict, optional: bool = False) -> list | None:
    # 429 = Minutenlimit -> volle Minute warten (API sagt explizit "try again in one minute").
    backoff_429 = [65, 65, 70, 90, 120, 150]
    backoff_other = [4, 8, 15, 30, 60, 90]
    max_attempts = len(backoff_other)
    connect_to = float(os.environ.get("OM_CONNECT_TIMEOUT", "15"))
    read_to = float(os.environ.get("OM_READ_TIMEOUT", "120"))
    import random
    last_err: Exception | None = None
    last_was_429 = False
    tried = 0
    global QUOTA_BLOCKED
    for attempt in range(max_attempts):
        if QUOTA_BLOCKED:
            last_err = RuntimeError(f"Open-Meteo {QUOTA_BLOCKED} erschöpft")
            break
        left = _time_left()
        if left <= 0:
            last_err = last_err or RuntimeError("Zeitbudget aufgebraucht")
            break
        last_was_429 = False
        FETCH_STATS["requests"] += 1
        tried += 1
        try:
            r = _session().get(API, params=params, timeout=(min(connect_to, max(3.0, left)), min(read_to, max(5.0, left))))
            if not r.ok:
                if r.status_code == 429:
                    FETCH_STATS["http429"] += 1
                    last_err = RuntimeError(f"HTTP 429 rate-limited: {r.text[:200]}")
                    last_was_429 = True
                    blocked = quota_block_reason(r.text)
                    if blocked:
                        QUOTA_BLOCKED = blocked
                        print(
                            f"::warning title=Open-Meteo {blocked} erschöpft::{label}: "
                            "keine weiteren Anfragen in diesem Job, vorhandene Daten bleiben bestehen"
                        )
                        break
                elif 400 <= r.status_code < 500:
                    msg = f"open-meteo HTTP {r.status_code} ({label}): {r.text[:300]}"
                    if optional:
                        print(f"WARN: {msg} — skipping (optional)")
                        return None
                    sys.exit(msg)
                else:
                    FETCH_STATS["otherErrors"] += 1
                    last_err = RuntimeError(f"HTTP {r.status_code}: {r.text[:200]}")
            else:
                try:
                    data = r.json()
                except ValueError as e:
                    # Abgebrochene/abgeschnittene Antwort (Open-Meteo liefert
                    # unter Last gelegentlich unvollständiges JSON) — das ist
                    # transient und muss wie ein Timeout neu versucht werden,
                    # nicht den ganzen Lauf abbrechen.
                    FETCH_STATS["otherErrors"] += 1
                    last_err = RuntimeError(f"unvollständige JSON-Antwort: {e}")
                else:
                    return data if isinstance(data, list) else [data]
        except (
            requests.exceptions.Timeout,
            requests.exceptions.ConnectionError,
            requests.exceptions.SSLError,
            requests.exceptions.ChunkedEncodingError,
            requests.exceptions.ContentDecodingError,
        ) as e:
            if isinstance(e, requests.exceptions.Timeout):
                FETCH_STATS["timeouts"] += 1
            else:
                FETCH_STATS["otherErrors"] += 1
            last_err = e
            _session(reset=True)

        if attempt + 1 >= max_attempts:
            break
        base_wait = backoff_429[attempt] if last_was_429 else backoff_other[attempt]
        wait = base_wait * (0.8 + 0.4 * random.random())  # ±20 % jitter
        if wait >= _time_left():
            print(f"WARN: {label} attempt {attempt + 1}/{max_attempts} failed ({last_err}); Zeitbudget aufgebraucht")
            break
        print(
            f"WARN: {label} attempt {attempt + 1}/{max_attempts} failed ({last_err}); "
            f"retry in {wait:.1f}s"
        )
        time.sleep(wait)
    msg = f"open-meteo {label} failed after {tried} attempts: {last_err}"
    if optional:
        print(f"WARN: {msg} — skipping (optional)")
        return None
    sys.exit(msg)


#: Platzhalter für einen Batch, der endgültig nicht geholt werden konnte.
#: Wird als "kein Wert" behandelt — NIE als 0 mm/h gerastert (sonst entstehen
#: gerade abgeschnittene Prognosefelder).
MISSING_KEY = "__missing__"

#: Laufstatistik der Prognose-Rasterung. `coverage` = Anteil vorhandener
#: Gitterpunkte in Prozent, `None` = Lauf abgebrochen (Prognose unvollständig).
FORECAST_STATS: dict = {"coverage": None, "hourlyCoverage": None}



def is_missing_loc(loc) -> bool:
    return bool(isinstance(loc, dict) and loc.get(MISSING_KEY))


def chunk_fetch(
    label: str,
    base_params: dict,
    pts: list,
    chunk_size: int,
    optional: bool = False,
    max_fail_pct: float = 0.0,
    preset: dict | None = None,
    on_batch=None,
) -> list | None:
    """Open-Meteo Bulk-Requests in Batches, parallelisiert mit kleinem ThreadPool.

    Reihenfolge der Ergebnisse entspricht strikt der Eingabe-Punktliste,
    damit phaseX[i] weiter zu pts[i] passt.

    Gescheiterte Batches werden nach dem ersten Durchgang sequentiell mit
    zusätzlicher Wartezeit nachgeholt. Erst wenn auch das scheitert, werden
    Platzhalter (`{MISSING_KEY: True}`) eingesetzt — diese gelten überall als
    "kein Wert", damit kein Nullfeld gerastert wird.

    `preset` enthält bereits geholte Blöcke (Blocknummer → Ergebnis), die nicht
    erneut angefragt werden; `on_batch` erhält jeden neu geholten Block.
    """
    total = len(pts)
    n_batches = (total + chunk_size - 1) // chunk_size
    try:
        workers = max(1, int(os.environ.get("FETCH_WORKERS", "2")))
    except ValueError:
        workers = 2

    results: list[list | None] = [None] * n_batches
    for bi, res in (preset or {}).items():
        if 0 <= bi < n_batches:
            results[bi] = res

    def batch_pts(bi: int) -> list:
        return pts[bi * chunk_size : (bi + 1) * chunk_size]

    def run(bi: int):
        batch = batch_pts(bi)
        params = dict(base_params)
        params["latitude"] = ",".join(f"{p[0]:.4f}" for p in batch)
        params["longitude"] = ",".join(f"{p[1]:.4f}" for p in batch)
        sub_label = f"{label} batch {bi + 1}/{n_batches} ({len(batch)} pts)"
        res = fetch(sub_label, params, optional=optional)
        return bi, sub_label, res, len(batch)

    try:
        batch_sleep = float(os.environ.get("BATCH_SLEEP_S", "0"))
    except ValueError:
        batch_sleep = 0.0

    pending: list[int] = []
    with ThreadPoolExecutor(max_workers=workers) as ex:
        for start in range(0, n_batches, workers):
            todo = [bi for bi in range(start, min(start + workers, n_batches)) if results[bi] is None]
            if not todo:
                continue
            if _time_left() <= 0 or QUOTA_BLOCKED:
                pending.extend(todo)
                continue
            futures = [ex.submit(run, bi) for bi in todo]
            for fut in futures:
                bi, sub_label, res, _batch_len = fut.result()
                if res is None:
                    pending.append(bi)
                    print(f"WARN: {sub_label} FAILED — für Nachlauf vorgemerkt")
                else:
                    results[bi] = res
                    if on_batch:
                        on_batch(bi, res)
                    print(f"  {sub_label} ok")
            if batch_sleep > 0 and start + workers < n_batches and not QUOTA_BLOCKED:
                time.sleep(batch_sleep)

    # ---- Nachlauf: gescheiterte Batches sequentiell erneut versuchen ----
    if pending:
        try:
            retry_wait = float(os.environ.get("RETRY_BATCH_SLEEP_S", "5"))
        except ValueError:
            retry_wait = 5.0
        print(f"[{label}] Nachlauf für {len(pending)} gescheiterte Batches …")
        still_failed: list[int] = []
        for bi in pending:
            if _time_left() <= retry_wait or QUOTA_BLOCKED:
                still_failed.append(bi)
                continue
            time.sleep(retry_wait)
            _bi, sub_label, res, _bl = run(bi)
            if res is None:
                still_failed.append(bi)
                print(f"WARN: {sub_label} auch im Nachlauf FEHLGESCHLAGEN")
            else:
                results[bi] = res
                if on_batch:
                    on_batch(bi, res)
                print(f"  {sub_label} ok (Nachlauf)")
        pending = still_failed
        if pending and _time_left() <= retry_wait:
            print(f"[{label}] Zeitbudget aufgebraucht — {len(pending)} Blöcke offen")

    failed = len(pending)
    print(
        f"[{label}] Zusammenfassung: {n_batches - failed}/{n_batches} Batches ok, "
        f"{failed} fehlend · bisher {FETCH_STATS['requests']} Anfragen, "
        f"{FETCH_STATS['http429']}× HTTP 429, {FETCH_STATS['timeouts']}× Timeout, "
        f"{FETCH_STATS['otherErrors']}× sonstige Fehler"
    )
    if failed > 0:
        if not optional or max_fail_pct <= 0:
            print(f"WARN: {label} skipped due to {failed} batch failure(s)")
            return None
        fail_pct = 100.0 * failed / max(1, n_batches)
        print(f"[{label}] {failed}/{n_batches} batches failed ({fail_pct:.1f}%)")
        if fail_pct > max_fail_pct:
            print(
                f"[{label}] failure rate {fail_pct:.1f}% > allowed {max_fail_pct:.1f}% — abort",
            )
            return None
        for bi in pending:
            results[bi] = [{MISSING_KEY: True} for _ in batch_pts(bi)]

    out: list = []
    for r in results:
        if r is None:
            return None
        out.extend(r)
    return out


# ---------------------------------------------------------------------------
# Sharding: Der dichte phase1-Abruf wird auf mehrere GitHub-Runner (= eigene
# IP-Adressen) verteilt, damit jeder unter dem Open-Meteo-Stundenlimit
# (5000 Abfragen/IP) bleibt. Zusammenhängende Blöcke erhalten die
# row-major-Reihenfolge, auf der die PNG-Rasterung beruht.
# ---------------------------------------------------------------------------

def shard_bounds(total: int, index: int, count: int) -> tuple[int, int]:
    """Zusammenhängender Block [start, end) für Shard `index` von `count`."""
    if count < 1 or not (0 <= index < count):
        raise ValueError(f"invalid shard {index}/{count}")
    base, rest = divmod(total, count)
    start = index * base + min(index, rest)
    end = start + base + (1 if index < rest else 0)
    return start, end


def shard_payload(
    index: int, count: int, pts: list, data: list,
    segment: str | None = None, meta: dict | None = None,
) -> dict:
    """`segment` (Modell) und `meta` (Lauf-Metadaten vor/nach dem Abruf) machen
    den Shard einem Modelllauf zuordenbar; ohne sie gilt der Lauf als unbekannt."""
    start, end = shard_bounds(len(pts), index, count)
    if len(data) != end - start:
        raise ValueError(f"shard {index}: {len(data)} results for {end - start} points")
    extra: dict = {}
    if segment:
        extra["segment"] = segment
        extra["meta"] = meta or {}
        extra["fetchedAt"] = mr.iso(datetime.now(timezone.utc))
    return {
        **extra,
        "version": VERSION,
        "shard": index,
        "count": count,
        "total": len(pts),
        "start": start,
        "points": [[round(p[0], 4), round(p[1], 4)] for p in pts[start:end]],
        "data": data,
    }


def merge_shards(shards: list[dict], pts: list) -> list:
    """Setzt Shards zur vollständigen phase1_dense-Liste zusammen. Wirft bei
    fehlenden, doppelten oder nicht passenden Shards — eine lückenhafte
    Prognose darf nie veröffentlicht werden."""
    if not shards:
        raise ValueError("no shards found")
    count = shards[0].get("count")
    if not isinstance(count, int) or count < 1:
        raise ValueError("invalid shard count")
    by_index: dict[int, dict] = {}
    for s in shards:
        if s.get("count") != count or s.get("total") != len(pts):
            raise ValueError(f"shard {s.get('shard')} belongs to a different grid/run layout")
        if s.get("version") != VERSION:
            raise ValueError(f"shard {s.get('shard')} has version {s.get('version')} != {VERSION}")
        idx = s.get("shard")
        if idx in by_index:
            raise ValueError(f"duplicate shard {idx}")
        by_index[idx] = s
    missing = [i for i in range(count) if i not in by_index]
    if missing:
        raise ValueError(f"missing shard(s): {missing}")
    out: list = []
    for i in range(count):
        s = by_index[i]
        start, end = shard_bounds(len(pts), i, count)
        if s.get("start") != start or len(s.get("data") or []) != end - start:
            raise ValueError(f"shard {i} has wrong range")
        expected = [[round(p[0], 4), round(p[1], 4)] for p in pts[start:end]]
        if s.get("points") != expected:
            raise ValueError(f"shard {i} coordinates do not match the grid")
        out.extend(s["data"])
    return out


#: Dateipräfix und Zeitblock je Modellsegment der Prognose-PNGs.
SEGMENTS: dict[str, dict] = {
    "icon-ch1": {"prefix": "phase1_shard_", "block": "minutely_15"},
    "icon-ch2": {"prefix": "phase2_shard_", "block": "hourly"},
}


def cached_shard_usable(
    payload: dict | None, pts: list, index: int, count: int, model_id: str,
    meta_now: dict | None, now: datetime | None = None,
) -> bool:
    """Ein gespeicherter Shard darf nur wiederverwendet werden, wenn er
    vollständig ist und nachweislich zum aktuell gültigen Modelllauf gehört.
    Sind die Lauf-Metadaten gerade nicht abrufbar, gilt er höchstens einen
    Laufabstand lang weiter — nie unbegrenzt."""
    if not isinstance(payload, dict):
        return False
    try:
        start, end = shard_bounds(len(pts), index, count)
    except ValueError:
        return False
    if (payload.get("version") != VERSION or payload.get("segment") != model_id
            or payload.get("shard") != index or payload.get("count") != count
            or payload.get("total") != len(pts) or payload.get("start") != start):
        return False
    data = payload.get("data") or []
    if len(data) != end - start or any(is_missing_loc(d) for d in data):
        return False
    if payload.get("points") != [[round(p[0], 4), round(p[1], 4)] for p in pts[start:end]]:
        return False
    meta = payload.get("meta") or {}
    before, after = meta.get("before") or {}, meta.get("after") or {}
    if not before.get("init") or before.get("init") != after.get("init"):
        return False
    if meta_now:
        return meta_now.get("init") == before["init"]
    fetched = mr.parse(payload.get("fetchedAt"))
    now = now or datetime.now(timezone.utc)
    return fetched is not None and now - fetched <= timedelta(hours=mr.MODELS[model_id]["cycle_h"])


def _gh_output(name: str, value: str) -> None:
    """Schritt-Ausgabe für den Workflow (z. B. «Zwischenspeicher geändert»)."""
    path = os.environ.get("GITHUB_OUTPUT")
    if not path:
        return
    try:
        with open(path, "a", encoding="utf-8") as fh:
            fh.write(f"{name}={value}\n")
    except OSError:
        pass


def partial_load(path: str, ident: dict, batch_sizes: list[int]) -> dict[int, list]:
    """Bereits geholte Blöcke eines unterbrochenen Abrufs — nur wenn Lauf,
    Gitter, Shard und Blockgrösse exakt übereinstimmen; sonst leer."""
    if not path or not ident.get("init") or not os.path.exists(path):
        return {}
    try:
        with open(path, "r", encoding="utf-8") as fh:
            body = json.load(fh)
    except (OSError, ValueError):
        return {}
    if not isinstance(body, dict) or body.get("ident") != ident:
        return {}
    out: dict[int, list] = {}
    for key, res in (body.get("batches") or {}).items():
        try:
            bi = int(key)
        except ValueError:
            continue
        if (0 <= bi < len(batch_sizes) and isinstance(res, list) and len(res) == batch_sizes[bi]
                and not any(is_missing_loc(d) or not isinstance(d, dict) for d in res)):
            out[bi] = res
    return out


def partial_save(path: str, ident: dict, batches: dict[int, list]) -> None:
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump({"ident": ident, "batches": {str(k): v for k, v in batches.items()}}, fh, separators=(",", ":"))
    os.replace(tmp, path)


def _remove(path: str) -> None:
    try:
        if path:
            os.remove(path)
    except OSError:
        pass


def fetch_shard_segment(
    model_id: str, params: dict, pts: list, index: int, count: int, chunk: int,
    max_fail_pct: float, cache_dir: str, out_dir: str,
    pinned_meta: dict | None = None,
) -> dict:
    """Holt einen Shard eines Modellsegments — oder übernimmt ihn unverändert
    aus dem Zwischenspeicher, solange derselbe Modelllauf gilt. Ein Modelllauf
    ändert sich nur alle paar Stunden; ihn alle fünf Minuten neu abzurufen
    belastet die Datenquelle und öffnet die Tür für gemischte Läufe.

    Ein unterbrochener Abruf geht nicht verloren: fertige Blöcke liegen als
    Teilstand im Zwischenspeicher und der nächste Lauf holt nur den Rest."""
    seg = SEGMENTS[model_id]
    name = f"{seg['prefix']}{index}.json"
    start, end = shard_bounds(len(pts), index, count)
    shard_pts = pts[start:end]
    n_batches = (len(shard_pts) + chunk - 1) // chunk
    batch_sizes = [len(shard_pts[bi * chunk:(bi + 1) * chunk]) for bi in range(n_batches)]
    cache_path = os.path.join(cache_dir, name) if cache_dir else ""
    partial_path = cache_path + ".partial" if cache_path else ""
    out_key = "changed_" + model_id.replace("icon-", "")
    payload = None
    for round_no in range(2):
        # Der Workflow legt den Lauf einmal zentral fest. Während der
        # stufenweisen Veröffentlichung eines neuen Modelllaufs dürfen die
        # parallelen Runner nicht jeweils ihre eigene Metadatenantwort wählen.
        before = dict(pinned_meta) if pinned_meta else mr.fetch_meta(model_id, attempts=4)
        if cache_path and os.path.exists(cache_path):
            try:
                with open(cache_path, "r", encoding="utf-8") as fh:
                    cached = json.load(fh)
            except (OSError, ValueError) as exc:
                print(f"{model_id}: Zwischenspeicher unlesbar ({exc!r}) — Neuabruf")
                cached = None
            if cached_shard_usable(cached, pts, index, count, model_id, before):
                payload = cached
                print(f"{model_id}: Shard {index} aus Zwischenspeicher "
                      f"(Lauf {(cached.get('meta') or {}).get('before', {}).get('init')}, geholt {cached.get('fetchedAt')})")
                break
        ident = {"version": VERSION, "segment": model_id, "shard": index, "count": count,
                 "total": len(pts), "start": start, "chunk": chunk, "init": (before or {}).get("init")}
        done = partial_load(partial_path, ident, batch_sizes)
        print(f"{model_id}: Shard {index + 1}/{count}, Punkte {start}…{end - 1} "
              f"({end - start}) in Blöcken zu {chunk} — Lauf laut Metadaten: {(before or {}).get('init')}"
              + (f" — {len(done)}/{n_batches} Blöcke aus Teilstand" if done else ""))
        fresh = [0]

        def on_batch(bi: int, res: list) -> None:
            done[bi] = res
            fresh[0] += 1
            if partial_path and ident["init"] and fresh[0] % 4 == 0:
                partial_save(partial_path, ident, done)
                _gh_output(out_key, "1")

        data = chunk_fetch(
            f"{model_id}", mr.with_window(params, model_id, before), shard_pts, chunk,
            optional=True, max_fail_pct=max_fail_pct, preset=dict(done), on_batch=on_batch,
        )
        if partial_path and ident["init"] and fresh[0]:
            partial_save(partial_path, ident, done)
            _gh_output(out_key, "1")
        if data is None:
            kept = f"{len(done)}/{n_batches} Blöcke gesichert, der Rest folgt im nächsten Lauf" \
                if partial_path and ident["init"] else "nichts gesichert"
            sys.exit(f"shard {index}: {model_id} fetch incomplete — {kept}")
        after = None if pinned_meta else mr.fetch_meta(model_id, attempts=4)
        meta: dict = {"before": before, "after": after}
        if pinned_meta:
            # Beim festgelegten Lauf ist eine neuere Live-Metadatenantwort
            # irrelevant. Einzig die geladenen Daten müssen den Ziel-Lauf
            # belegen; andernfalls wird kein Teilstand dieses Laufs fortgesetzt.
            if mr.data_confirms_run(model_id, pinned_meta, data, seg["block"]):
                meta = {"before": dict(pinned_meta), "after": dict(pinned_meta),
                        "afterSource": "snapshot-data"}
                print(f"{model_id}: zentral festgelegter Lauf {pinned_meta.get('init')} durch das Datenende belegt")
            else:
                _remove(partial_path)
                sys.exit(f"shard {index}: {model_id} data do not match the centrally pinned run "
                         f"{pinned_meta.get('init')} — nothing written, previous forecast retained")
        elif before and after is None:
            # Laufangabe nach dem Abruf nicht lesbar: die Daten selbst müssen
            # den Lauf belegen (Ende exakt bei Lauf + Horizont), sonst nichts.
            if mr.data_confirms_run(model_id, before, data, seg["block"]):
                meta = {"before": before, "after": dict(before), "afterSource": "data"}
                print(f"{model_id}: Laufangabe nach dem Abruf nicht lesbar — Lauf durch das Datenende belegt")
            else:
                _remove(partial_path)
                sys.exit(f"shard {index}: {model_id} run metadata unreadable after the fetch and the data "
                         f"do not end at the run's horizon — nothing written, previous forecast retained")
        elif before and after and before.get("init") != after.get("init"):
            _remove(partial_path)
            if round_no == 0 and _time_left() > 420:
                print(f"{model_id}: Modelllauf wechselte während des Abrufs "
                      f"({before.get('init')} → {after.get('init')}) — Neuabruf des neuen Laufs")
                continue
            sys.exit(f"shard {index}: {model_id}: model run changed during the fetch "
                     f"({before.get('init')} → {after.get('init')}) — nothing written, previous forecast retained")
        payload = shard_payload(index, count, pts, data, segment=model_id, meta=meta)
        try:
            run = mr.combine_shards(model_id, [payload], seg["block"])
        except ValueError as exc:
            _remove(partial_path)
            sys.exit(f"shard {index}: {exc} — nothing written, previous forecast retained")
        print(f"{model_id}: Shard {index} Lauf {run.get('run')} ({run.get('runStatus')}), "
              f"letzter gültiger Schritt {run.get('lastValid')}")
        complete = not any(is_missing_loc(d) for d in data)
        if cache_path and complete and run.get("runStatus") == mr.CONFIRMED:
            os.makedirs(cache_dir, exist_ok=True)
            with open(cache_path, "w", encoding="utf-8") as fh:
                json.dump(payload, fh, separators=(",", ":"))
            _remove(partial_path)
            _gh_output(out_key, "1")
            print(f"{model_id}: Shard {index} für diesen Lauf zwischengespeichert")
        break
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, name)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, separators=(",", ":"))
    print(f"wrote {path} ({os.path.getsize(path)} bytes)")
    return payload


def missing_segments(directory: str, count: int) -> list[tuple[str, int]]:
    """Modellsegmente, deren Shard-Datei im Verzeichnis (samt Unterordnern) fehlt."""
    present: set[str] = set()
    for _root, _dirs, files in os.walk(directory):
        present.update(files)
    return [(model_id, i) for model_id, seg in SEGMENTS.items() for i in range(count)
            if f"{seg['prefix']}{i}.json" not in present]


def completion_points(missing: list[tuple[str, int]], totals: dict[str, int], count: int) -> int:
    """Anzahl Gitterpunkte, die für die fehlenden Segmente nachzuholen wären."""
    points = 0
    for model_id, i in missing:
        start, end = shard_bounds(totals[model_id], i, count)
        points += end - start
    return points


def complete_missing_shards(
    directory: str, count: int, segments: dict[str, tuple], max_fail_pct: float,
    run_snapshot: dict[str, dict] | None = None,
) -> None:
    """Holt im Veröffentlichungs-Job nach, was ein Teilabruf nicht liefern
    konnte (anderer Runner, andere Adresse) — begrenzt auf die Menge, die das
    Open-Meteo-Stundenlimit einer Adresse zulässt. Mehr fehlende Teile lassen
    die bisherige Prognose stehen."""
    global DEADLINE
    missing = missing_segments(directory, count)
    if not missing:
        return
    points = completion_points(missing, {m: len(v[1]) for m, v in segments.items()}, count)
    max_points = envi("COMPLETE_MAX_POINTS", 4000)
    label = ", ".join(f"{m} {i}" for m, i in missing)
    if points > max_points:
        sys.exit(f"{len(missing)} Teilabrufe fehlen ({label}; {points} Punkte > {max_points}) — "
                 f"nothing published, previous forecast retained")
    print(f"Nachholen fehlender Teilabrufe: {label} ({points} Punkte)")
    DEADLINE = time.time() + envf("COMPLETE_BUDGET_S", 900)
    try:
        for model_id, i in missing:
            params, grid_pts, chunk = segments[model_id]
            fetch_shard_segment(model_id, params, grid_pts, i, count, chunk, max_fail_pct,
                                "", os.path.join(directory, "completed"),
                                pinned_meta=(run_snapshot or {}).get(model_id))
    finally:
        DEADLINE = None


def load_shards_dir(directory: str, prefix: str = "phase1_shard_") -> list[dict]:
    shards: list[dict] = []
    for root, _dirs, files in os.walk(directory):
        for name in sorted(files):
            if name.startswith(prefix) and name.endswith(".json"):
                with open(os.path.join(root, name), "r", encoding="utf-8") as fh:
                    shards.append(json.load(fh))
    return shards





def read_existing_payload(s3, bucket: str, key: str) -> dict | None:
    """Letzten R2-Cache lesen, um phase1 bei Open-Meteo-Ausfall wiederzuverwenden."""
    try:
        obj = s3.get_object(Bucket=bucket, Key=key)
        return json.loads(obj["Body"].read())
    except Exception as e:
        print(f"WARN: could not read existing {key}: {e}")
        return None


def _envflag(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() in ("1", "true", "yes", "on")


# ---------------------------------------------------------------------------
# Prognose-PNG-Rasterung (ICON-CH1 minutely_15 → native ~1 km PNGs).
# Analog zum Messungs-Ingest (scripts/ingest_radar.py) — dieselbe Farbskala,
# damit Prognose- und Messungs-Frames im Client identisch aussehen.
# ---------------------------------------------------------------------------

def _index_minutely_times(loc: dict) -> dict[str, int]:
    times = ((loc or {}).get("minutely_15") or {}).get("time") or []
    return {t: i for i, t in enumerate(times)}


# Prognosephase auf echtem feinem Relief; Messung und Bewegungsanalyse
# behalten ihr Raster. BBox bleibt identisch, PNG-Dimensionen sind dynamisch.
FORECAST_OUT_W, FORECAST_OUT_H = 840, 400
FORECAST_INTENSITY_W, FORECAST_INTENSITY_H = 420, 200


_GRAIN_CACHE: dict = {}


def _radar_grain(shape, amp: float = 0.14):
    """Ortsfestes Körnungsfeld (Faktor um 1.0) im Ausgaberaster.
    Mischung aus Pixelrauschen und 3-px-Clustern → radarähnliche Ränder."""
    import numpy as np

    key = (tuple(shape), amp)
    g = _GRAIN_CACHE.get(key)
    if g is None:
        rng = np.random.default_rng(20261023)
        h, w = shape
        fine = rng.standard_normal((h, w))
        coarse = rng.standard_normal((h // 3 + 1, w // 3 + 1))
        coarse = np.kron(coarse, np.ones((3, 3)))[:h, :w]
        n = 0.55 * fine + 0.45 * coarse
        g = np.exp(np.clip(n, -2.5, 2.5) * amp).astype(np.float32)
        _GRAIN_CACHE[key] = g
    return g


def _smooth_noise(rng, h: int, w: int, cell: int):
    """Glattes Wertrauschen (bilinear aus grobem Gitter), Std ~1."""
    import numpy as np
    gh, gw = h // cell + 2, w // cell + 2
    g = rng.standard_normal((gh, gw)).astype(np.float32)
    ys = np.linspace(0, gh - 2, h, dtype=np.float32)
    xs = np.linspace(0, gw - 2, w, dtype=np.float32)
    y0 = np.minimum(ys.astype(np.int32), gh - 2); x0 = np.minimum(xs.astype(np.int32), gw - 2)
    ty = (ys - y0)[:, None]; tx = (xs - x0)[None, :]
    a = g[y0][:, x0]; b = g[y0][:, x0 + 1]
    c = g[y0 + 1][:, x0]; d = g[y0 + 1][:, x0 + 1]
    out = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty
    return out / max(float(out.std()), 1e-6)


def _edge_roughen(arr, amp: float = 0.45, warp_px: float = 3.2):
    """Bricht glatte Prognosekonturen radarähnlich auf (ortsfest, kein Flimmern).

    1. Domain-Warp: begrenzte Verschiebung (≤ 3.2 px) → Buchten/Ausfransungen.
    2. Zweistufige Körnung (fein 1–2 px + mittel ~8 px), gewichtet auf schwache
       Ränder; starke Kerne bleiben exakt unverändert. Summe bleibt erhalten."""
    import numpy as np
    h, w = arr.shape
    key = ("rough", h, w, amp, warp_px)
    cached = _GRAIN_CACHE.get(key)
    if cached is None:
        rng = np.random.default_rng(20261023)
        dy = np.clip(_smooth_noise(rng, h, w, 5), -1, 1) * warp_px
        dx = np.clip(_smooth_noise(rng, h, w, 5), -1, 1) * warp_px
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        # Bilineare Abtastung im feinen PNG-Raster, keine Pixelblock-Verschiebung.
        py = np.clip(yy + dy, 0, h - 1)
        px = np.clip(xx + dx, 0, w - 1)
        fine = rng.standard_normal((h, w)).astype(np.float32)
        fine2 = np.kron(rng.standard_normal((h // 2 + 1, w // 2 + 1)), np.ones((2, 2)))[:h, :w]
        mid = _smooth_noise(rng, h, w, 8)
        noise = 0.35 * fine + 0.25 * fine2.astype(np.float32) + 0.40 * mid
        cached = (py, px, noise.astype(np.float32))
        _GRAIN_CACHE[key] = cached
    py, px, noise = cached
    src = np.maximum(0, np.nan_to_num(arr.astype(np.float32), nan=0, posinf=0, neginf=0))
    y0 = py.astype(np.int32); x0 = px.astype(np.int32)
    y1 = np.minimum(y0 + 1, h - 1); x1 = np.minimum(x0 + 1, w - 1)
    ty = py - y0; tx = px - x0
    warped = ((src[y0, x0] * (1 - tx) + src[y0, x1] * tx) * (1 - ty)
              + (src[y1, x0] * (1 - tx) + src[y1, x1] * tx) * ty)
    weight = np.clip(1.0 - src / 4.0, 0.0, 1.0)
    out = src * (1 - weight) + warped * np.exp(np.clip(noise, -2.5, 2.5) * amp) * weight
    weak = src < 4.0
    s_in, s_out = float(src[weak].sum()), float(out[weak].sum())
    if s_out > 0 and s_in > 0:
        out[weak] *= s_in / s_out
    return out.astype(np.float32)


def _upsample_smooth(arr, out_h: int, out_w: int):
    """Glatte Neurasterung eines 2-D-Feldes auf (out_h, out_w).

    Interpoliert die *Werte* (Catmull-Rom, separabel, NumPy-only), nicht die
    Farben. Dadurch verlaufen die später bandweise gesetzten Farbkanten als
    organische Konturen statt als Rechteckblöcke der groben Modellzellen.
    Ecken des Quell- und Zielgitters liegen auf denselben BBox-Kanten, damit
    die Georeferenzierung des PNG unverändert bleibt."""
    import numpy as np

    src_h, src_w = arr.shape
    if src_h < 1 or src_w < 1 or (out_h == src_h and out_w == src_w):
        return arr.astype(np.float32)

    field = np.nan_to_num(arr.astype(np.float32), nan=0.0, posinf=0.0, neginf=0.0)

    def _interp_axis(data, axis: int, out_n: int):
        src_n = data.shape[axis]
        if src_n == out_n:
            return data
        if src_n < 4:
            # Zu wenige Stützstellen für Catmull-Rom → linear.
            pos = np.linspace(0.0, src_n - 1.0, out_n)
            i0 = np.clip(np.floor(pos).astype(np.int32), 0, src_n - 1)
            i1 = np.clip(i0 + 1, 0, src_n - 1)
            t = (pos - i0).astype(np.float32)
            d = np.moveaxis(data, axis, 0)
            out = d[i0] * (1.0 - t)[:, None] + d[i1] * t[:, None]
            return np.moveaxis(out, 0, axis)

        pos = np.linspace(0.0, src_n - 1.0, out_n)
        i1 = np.clip(np.floor(pos).astype(np.int32), 0, src_n - 1)
        t = (pos - i1).astype(np.float32)
        i0 = np.clip(i1 - 1, 0, src_n - 1)
        i2 = np.clip(i1 + 1, 0, src_n - 1)
        i3 = np.clip(i1 + 2, 0, src_n - 1)

        t2 = t * t
        t3 = t2 * t
        w0 = -0.5 * t3 + t2 - 0.5 * t
        w1 = 1.5 * t3 - 2.5 * t2 + 1.0
        w2 = -1.5 * t3 + 2.0 * t2 + 0.5 * t
        w3 = 0.5 * t3 - 0.5 * t2

        d = np.moveaxis(data, axis, 0)
        out = (
            d[i0] * w0[:, None]
            + d[i1] * w1[:, None]
            + d[i2] * w2[:, None]
            + d[i3] * w3[:, None]
        )
        return np.moveaxis(out, 0, axis)

    out = _interp_axis(field, 0, out_h)
    out = _interp_axis(out, 1, out_w)
    # Catmull-Rom kann leicht unterschwingen — negative Werte abschneiden.
    return np.clip(out, 0.0, None).astype(np.float32)


def _render_frame_png(
    n_lat: int,
    n_lon: int,
    mmh_row_major: list[float],
    min_area_px: int = 14,
    snow_cm_row_major: list[float] | None = None,
    temp_c_row_major: list[float] | None = None,
    elev_row_major: list[float] | None = None,
    fzra_row_major: list[float] | None = None,
    measured_context: dict | None = None,
    frame_time: datetime | None = None,
    raw_temp_row_major: list[float] | None = None,
    dew_row_major: list[float] | None = None,
    roughen: bool = True,
) -> bytes:
    """`mmh_row_major` ist [lat_asc * lon_asc] mit len = n_lat*n_lon.
    Rendert ein RGBA-PNG mit PRECIP_SCALE und feiner Geländephase; Zeile 0 = maxLat.

    WICHTIG (dauerhafte Vorgabe): Prognosefelder werden NIE blockig gerastert.
    Die Neurasterung läuft immer über `_upsample_smooth` (Catmull-Rom auf den
    Werten), damit die Bandkanten organisch verlaufen — auch wenn die Quelle ein
    grobes Modellgitter ist."""
    import numpy as np
    from PIL import Image
    from _morph import clean_precip_field

    arr = np.asarray(mmh_row_major, dtype=np.float32).reshape(n_lat, n_lon)
    # Bildzeile 0 muss max_lat entsprechen (PNG top-left = NW).
    arr = np.flipud(arr)

    # Intensität/Körnung weiter im bisherigen Raster berechnen: höhere
    # Geländeauflösung darf weder neue Regenkerne noch kleinere Rauschkanten erzeugen.
    # Eine einzige Catmull-Rom-Interpolation direkt ins PNG-Raster, VOR der
    # Quantisierung: zweimaliges Interpolieren quantisierter Stufen erzeugte Karomuster.
    arr = _upsample_smooth(arr, FORECAST_OUT_H, FORECAST_OUT_W)
    _scale = FORECAST_OUT_W / FORECAST_INTENSITY_W
    # Radar-Körnung ortsfest; Verzerrung ans feinere Raster skaliert.
    # `roughen=False` nur für die getrennte Testbildfolge (_advect_variant).
    if roughen:
        arr = _edge_roughen(arr, warp_px=3.2 * _scale)
    arr = clean_precip_field(arr, PRECIP_SCALE, min_area_px=int(min(min_area_px, 2) * _scale * _scale), hole_area_px=int(2 * _scale * _scale))

    rgba = np.zeros((arr.shape[0], arr.shape[1], 4), dtype=np.uint8)
    t_up = None
    LAST_RENDER_DIAG.clear()
    for thresh, color in PRECIP_SCALE:
        mask = np.isfinite(arr) & (arr >= thresh)
        rgba[mask] = color

    # Phase (Regen/Schneeregen/Schnee) im Alpha-Kanal — glatt hochgerechnet,
    # damit Phasengrenzen nie blockig sind.
    if snow_cm_row_major is not None and len(snow_cm_row_major) == n_lat * n_lon:
        from _phase import apply_phase_alpha, snow_fraction
        raw_p = np.flipud(np.asarray(mmh_row_major, dtype=np.float32).reshape(n_lat, n_lon))
        raw_s = np.flipud(np.asarray(snow_cm_row_major, dtype=np.float32).reshape(n_lat, n_lon))
        if float(np.nanmax(raw_s)) > 0.0 or temp_c_row_major is not None:
            p_up = _upsample_smooth(np.nan_to_num(raw_p), FORECAST_OUT_H, FORECAST_OUT_W)
            s_up = _upsample_smooth(np.nan_to_num(raw_s), FORECAST_OUT_H, FORECAST_OUT_W)
            t_up = None
            if temp_c_row_major is not None and len(temp_c_row_major) == n_lat * n_lon:
                raw_t = np.flipud(np.asarray(temp_c_row_major, dtype=np.float32).reshape(n_lat, n_lon))
                finite = np.isfinite(raw_t)
                # Nur gaten, wenn genug echte Temperaturen vorhanden sind;
                # sonst entscheidet das Schneefallsignal des Modells allein.
                if finite.mean() >= 0.5:
                    fill = float(np.nanmedian(raw_t))
                    raw_t = np.where(finite, raw_t, fill)
                    # _upsample_smooth schneidet negative Werte ab → Offset.
                    t_up = _upsample_smooth(raw_t + 60.0, FORECAST_OUT_H, FORECAST_OUT_W) - 60.0
            frac = snow_fraction(p_up, s_up, t_up)
            # Relief: Pixeltemperatur nach echter Geländehöhe statt Modellberg.
            if t_up is not None and elev_row_major is not None and len(elev_row_major) == n_lat * n_lon:
                from _phase import load_dem, terrain_fraction, terrain_temp
                dem = load_dem(frac.shape)
                raw_e = np.flipud(np.asarray(elev_row_major, dtype=np.float32).reshape(n_lat, n_lon))
                if dem is not None and np.isfinite(raw_e).mean() >= 0.5:
                    raw_e = np.where(np.isfinite(raw_e), raw_e, float(np.nanmedian(raw_e)))
                    e_up = _upsample_smooth(raw_e, FORECAST_OUT_H, FORECAST_OUT_W)
                    frac = terrain_fraction(frac, terrain_temp(t_up, e_up, dem))
                    if measured_context is not None and frame_time is not None and raw_temp_row_major is not None and dew_row_major is not None:
                        from _measured_phase import forecast_pixels
                        def field(values, offset):
                            raw = np.flipud(np.asarray(values, dtype=np.float32).reshape(n_lat, n_lon))
                            if not np.isfinite(raw).all():
                                return None
                            return _upsample_smooth(raw + offset, FORECAST_OUT_H, FORECAST_OUT_W) - offset
                        rt, rd = field(raw_temp_row_major, 60.), field(dew_row_major, 100.)
                        if rt is not None and rd is not None:
                            frac, t_up = forecast_pixels(measured_context, frame_time, frac,
                                terrain_temp(rt, e_up, dem), terrain_temp(rd, e_up, dem),
                                p_up, e_up, dem, _upsample_smooth)
            if frac.shape == rgba.shape[:2]:
                LAST_RENDER_DIAG["phaseUncertain"] = phase_uncertain_share(frac, rgba[..., 3] > 0)
                rgba = apply_phase_alpha(rgba, frac)
    # Gefrierender Regen (0/1 pro Modellpunkt) glatt hochgerechnet, überschreibt.
    if fzra_row_major is not None and len(fzra_row_major) == n_lat * n_lon:
        raw_fz = np.flipud(np.nan_to_num(np.asarray(fzra_row_major, dtype=np.float32)).reshape(n_lat, n_lon))
        if float(raw_fz.max()) > 0.0:
            from _phase import apply_phase_alpha, load_dem, terrain_freezing_rain
            fz_up = _upsample_smooth(raw_fz, FORECAST_OUT_H, FORECAST_OUT_W)
            fz_up = terrain_freezing_rain(fz_up, load_dem(fz_up.shape))
            if measured_context is not None and frame_time is not None and 0 <= (frame_time-measured_context['now']).total_seconds() <= 8*3600 and t_up is not None:
                fz_up = np.where(t_up > 0., 0., fz_up)
            if fz_up.shape == rgba.shape[:2]:
                rgba = apply_phase_alpha(rgba, None, fz_up)
    img = Image.fromarray(rgba, mode="RGBA")
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()



#: Interne Diagnose des zuletzt gerenderten Bildes (nie angezeigt): Anteil der
#: nassen Fläche, deren Phase im Übergangsbereich liegt und darum unsicher ist.
LAST_RENDER_DIAG: dict = {}


def phase_uncertain_share(frac, wet) -> float | None:
    """Anteil nasser Pixel mit Schneeanteil klar zwischen Regen und Schnee
    (0.15–0.85): dort kippt die Phase schon bei gut einem Grad Abweichung."""
    import numpy as np

    wet = np.asarray(wet, dtype=bool)
    n = int(wet.sum())
    if n == 0:
        return None
    f = np.asarray(frac, dtype=np.float32)[wet]
    return round(float(((f > 0.15) & (f < 0.85)).mean()), 3)


def _render_advect_frame(f: dict) -> bytes:
    """Bild der Testbildfolge: gleiche Aufbereitung, nur ohne Randkörnung."""
    import numpy as np

    return _render_frame_png(
        f["n_lat"], f["n_lon"], np.asarray(f["grid"], dtype=np.float32).reshape(-1).tolist(),
        min_area_px=f["min_area_px"], snow_cm_row_major=f["snow"], temp_c_row_major=f["temp"],
        elev_row_major=f["elev"], fzra_row_major=f["fzra"], measured_context=f["measured"],
        frame_time=f["t"], raw_temp_row_major=f["raw_temp"], dew_row_major=f["dew"], roughen=False,
    )


def forecast_png_key(stamp: str, png: bytes) -> str:
    return f"radar/forecast/{stamp}-{hashlib.sha256(png).hexdigest()[:20]}.png"


def _purge_forecast_pngs(s3, bucket: str, frames: list[dict]) -> int:
    """Clean only old unreferenced images after a successful manifest switch."""
    keep = {f["precipUrl"].split("/radar/forecast/", 1)[-1] for f in frames}
    cutoff = datetime.now(timezone.utc) - timedelta(hours=6)
    paginator = s3.get_paginator("list_objects_v2")
    purged = 0
    for page in paginator.paginate(Bucket=bucket, Prefix="radar/forecast/"):
        for obj in page.get("Contents", []) or []:
            if obj["Key"].removeprefix("radar/forecast/") in keep:
                continue
            modified = obj.get("LastModified")
            if modified is None or modified >= cutoff:
                continue
            s3.delete_object(Bucket=bucket, Key=obj["Key"])
            purged += 1
    return purged

#: Maximal erlaubter Anteil fehlender Gitterpunkte (Prozent), bevor die
#: Prognose-Rasterung abbricht. Dauerhafte Vorgabe: eine unvollständige
#: Prognose wird NIE publiziert — statt eines abgeschnittenen Feldes bleibt die
#: letzte gute Prognose in R2 stehen.
def _max_missing_pct() -> float:
    try:
        return float(os.environ.get("FORECAST_MAX_MISSING_PCT", "1"))
    except ValueError:
        return 1.0


def check_grid_coverage(
    locs: list,
    n_lat: int,
    n_lon: int,
    label: str,
    value_key: str,
) -> tuple[list[bool], float] | None:
    """Prüft, ob das Gitter lückenlos genug für ein Prognose-PNG ist.

    Liefert (missing_mask, coverage_pct) oder None, wenn die Lücken zu gross
    sind (ganze Gitterzeile/-spalte fehlt oder Fehlquote > Schwelle).
    """
    import numpy as np

    n_pts = n_lat * n_lon
    missing: list[bool] = []
    for i in range(n_pts):
        loc = locs[i] if i < len(locs) else None
        if is_missing_loc(loc):
            missing.append(True)
            continue
        block = (loc or {}).get(value_key) or {}
        vals = block.get("precipitation")
        missing.append(not isinstance(vals, list) or len(vals) == 0)

    mask = np.asarray(missing, dtype=bool).reshape(n_lat, n_lon)
    miss_pct = 100.0 * float(mask.mean())
    coverage_pct = 100.0 - miss_pct
    full_rows = int(mask.all(axis=1).sum())
    full_cols = int(mask.all(axis=0).sum())
    print(
        f"{label}: coverage {coverage_pct:.2f}% "
        f"(fehlend {miss_pct:.2f}%, leere Zeilen {full_rows}, leere Spalten {full_cols})",
    )
    if full_rows or full_cols:
        print(
            f"{label}: ABBRUCH — ganze Gitterzeilen/-spalten fehlen; "
            "abgeschnittene Prognosen werden nicht publiziert",
        )
        return None
    limit = _max_missing_pct()
    if miss_pct > limit:
        print(f"{label}: ABBRUCH — Fehlquote {miss_pct:.2f}% > erlaubt {limit:.2f}%")
        return None
    return missing, coverage_pct


def _fill_missing_values(arr, mask):
    """Füllt fehlende Gitterpunkte aus den Nachbarn (erst entlang lon, dann lat).

    Kleine, isolierte Lücken bekommen so plausible Werte statt harter Nullen.
    """
    import numpy as np

    if not mask.any():
        return arr
    out = arr.astype(np.float32).copy()
    out[mask] = np.nan

    def _fill_axis(a):
        # Vorwärts- und Rückwärtsfüllung entlang Achse 1 (zeilenweise).
        idx = np.where(~np.isnan(a), np.arange(a.shape[1])[None, :], -1)
        fwd = np.maximum.accumulate(idx, axis=1)
        idx2 = np.where(~np.isnan(a), np.arange(a.shape[1])[None, :], a.shape[1])
        bwd = np.minimum.accumulate(idx2[:, ::-1], axis=1)[:, ::-1]
        rows = np.arange(a.shape[0])[:, None]
        left = np.where(fwd >= 0, a[rows, np.clip(fwd, 0, a.shape[1] - 1)], np.nan)
        right = np.where(
            bwd < a.shape[1], a[rows, np.clip(bwd, 0, a.shape[1] - 1)], np.nan
        )
        both = np.nanmean(np.stack([left, right]), axis=0)
        return np.where(np.isnan(a), both, a)

    with np.errstate(invalid="ignore"):
        out = _fill_axis(out)
        out = _fill_axis(out.T).T
    return np.nan_to_num(out, nan=0.0)



REALITY: dict = {}


def load_reality(s3, bucket: str) -> dict:
    """Frisches Radar-Nass-Raster lesen (soft-fail → kein Abgleich)."""
    try:
        from _reality_check import decode, MAX_OBS_AGE_MIN
        body = json.loads(s3.get_object(Bucket=bucket, Key="radar/wet-grid.json")["Body"].read())
        t = datetime.fromisoformat(body["t"].replace("Z", "+00:00"))
        age = (datetime.now(tz=timezone.utc) - t).total_seconds() / 60
        if age > MAX_OBS_AGE_MIN:
            print(f"reality-check: Radar {age:.0f} min alt — kein Abgleich")
            return {}
        print(f"reality-check: Radar {body['t']} geladen")
        return {"t": t, "grid": decode(body["rows"]), "bbox": body["bbox"], "motion": body.get("motion")}
    except Exception as exc:
        print(f"reality-check: nicht verfügbar ({exc!r})")
        return {}


def _reality_damp(grid, lats, lons, t_dt, ctx: dict):
    if not ctx:
        return grid
    from _reality_check import damping_factors
    lead_h = (t_dt - ctx["t"]).total_seconds() / 3600
    f = damping_factors(lats, lons, lead_h, ctx["grid"], ctx["bbox"], ctx["motion"])
    if f.shape != grid.shape:
        return grid
    return grid * f


def _phase_diag_entry() -> dict:
    v = LAST_RENDER_DIAG.get("phaseUncertain")
    return {"phaseUncertain": v} if isinstance(v, float) else {}


def rasterize_forecast_pngs(
    s3,
    bucket: str,
    public_url: str,
    lats: list[float],
    lons: list[float],
    phase1_dense: list | None,
    end_iso: str | None = None,
) -> list[dict]:
    """Baut aus `phase1_dense` (ICON-CH1 minutely_15) für jeden 15-min-Slot
    ab jetzt bis zum Ende des Modelllaufs ein PNG und lädt es nach
    `radar/forecast/<ISO>.png`. Gibt eine Liste von Manifest-Einträgen zurück.

    `end_iso` ist der letzte gültige Zeitschritt des Laufs: endet die
    Bildfolge früher, hat der Lauf ein Loch und nichts wird veröffentlicht."""
    if not phase1_dense or not lats or not lons:
        print("forecast-pngs: no phase1_dense data — skipping")
        return []

    n_lat = len(lats)
    n_lon = len(lons)
    n_pts = n_lat * n_lon
    if len(phase1_dense) != n_pts:
        print(
            f"forecast-pngs: dense grid mismatch ({len(phase1_dense)} vs {n_pts}) — skipping",
        )
        return []

    # Lückenprüfung VOR dem Rendern: fehlende Batches dürfen nie als 0 mm/h
    # gezeichnet werden (führte zu gerade abgeschnittenen Prognosefeldern).
    cov = check_grid_coverage(phase1_dense, n_lat, n_lon, "forecast-pngs", "minutely_15")
    if cov is None:
        FORECAST_STATS["coverage"] = None
        return []
    missing_flags, coverage_pct = cov
    FORECAST_STATS["coverage"] = coverage_pct

    ref_loc = next(
        (
            loc for loc in phase1_dense
            if ((loc or {}).get("minutely_15") or {}).get("time")
            and ((loc or {}).get("minutely_15") or {}).get("precipitation")
        ),
        None,
    )
    ref_times: list[str] = ((ref_loc or {}).get("minutely_15") or {}).get("time") or []
    if not ref_times:
        print("forecast-pngs: no minutely_15 times in phase1 — skipping")
        return []

    # Pro Punkt: Zeit-Index → Value-Array (mm pro 15 min → mm/h × 4).
    per_pt_precip: list[list[float | None]] = []
    per_pt_snow: list[list[float | None]] = []
    per_pt_temp: list[list[float | None]] = []
    per_pt_dew: list[list[float | None]] = []
    per_pt_fzl: list[list[float | None]] = []
    per_pt_elev: list[float] = []
    for loc in phase1_dense:
        m = (loc or {}).get("minutely_15") or {}
        precip = m.get("precipitation") or []
        per_pt_precip.append(precip)
        per_pt_snow.append(m.get("snowfall") or [])
        per_pt_temp.append(m.get("temperature_2m") or [])
        per_pt_dew.append(m.get("dew_point_2m") or [])
        per_pt_fzl.append(m.get("freezing_level_height") or [])
        ev = (loc or {}).get("elevation")
        per_pt_elev.append(float(ev) if isinstance(ev, (int, float)) else float("nan"))

    # ISO in UTC. Open-Meteo minutely_15 kommt ohne Timezone-Suffix.
    now = datetime.now(tz=timezone.utc)
    horizon = now + timedelta(hours=48)
    past = now - timedelta(hours=1)

    import numpy as np

    miss_mask = np.asarray(missing_flags, dtype=bool).reshape(n_lat, n_lon)
    from _measured_phase import forecast_context
    measured = forecast_context(lats, lons, ref_times, per_pt_temp, per_pt_dew, now)

    # Eigene URLs für neue Inhalte; alte Bilder bleiben unverändert erreichbar.
    rendered: list[tuple[str, bytes, dict]] = []
    for ti, t_iso in enumerate(ref_times):
        try:
            t_dt = datetime.fromisoformat(t_iso).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
        if t_dt < past or t_dt > horizon:
            continue
        frame_vals: list[float] = [0.0] * n_pts
        snow_vals: list[float] = [0.0] * n_pts
        temp_vals: list[float] = [float("nan")] * n_pts
        dew_vals: list[float] = [float("nan")] * n_pts
        fzl_vals: list[float] = [float("nan")] * n_pts
        any_positive = False
        n_valid = 0
        for pi in range(n_pts):
            arr = per_pt_precip[pi]
            v = arr[ti] if ti < len(arr) else None
            if v is None:
                frame_vals[pi] = 0.0
            else:
                n_valid += 1
                fv = float(v) * 4.0  # mm/15min → mm/h
                if fv > 0.05:
                    any_positive = True
                frame_vals[pi] = fv
            sarr = per_pt_snow[pi]
            sv = sarr[ti] if ti < len(sarr) else None
            snow_vals[pi] = float(sv) * 4.0 if isinstance(sv, (int, float)) else 0.0
            tarr = per_pt_temp[pi]
            tv = tarr[ti] if ti < len(tarr) else None
            if isinstance(tv, (int, float)):
                temp_vals[pi] = float(tv)
            darr = per_pt_dew[pi]
            dv = darr[ti] if ti < len(darr) else None
            dew_vals[pi] = float(dv) if isinstance(dv, (int, float)) else float("nan")
            farr = per_pt_fzl[pi]
            fv2 = farr[ti] if ti < len(farr) else None
            fzl_vals[pi] = float(fv2) if isinstance(fv2, (int, float)) else float("nan")
        # ICON-CH1-Horizont erreicht: Slots mit (fast) nur fehlenden Werten
        # nie als trocken rendern — sonst entsteht vor dem CH2-Anschluss ein
        # künstliches Trockenloch. CH2 übernimmt ab hier.
        if n_valid < 0.9 * n_pts:
            print(f"forecast-pngs: CH1-Ende bei {t_iso} ({n_valid}/{n_pts} gültig) — Übergabe an CH2")
            break
        from _phase import freezing_rain_point, phase_temp
        raw_temp = temp_vals.copy()
        fzra_vals = freezing_rain_point(
            frame_vals, snow_vals, temp_vals, fzl_vals, per_pt_elev,
        ).tolist()
        temp_vals = phase_temp(temp_vals, dew_vals, fzl_vals, per_pt_elev, frame_vals).tolist()

        grid = np.asarray(frame_vals, dtype=np.float32).reshape(n_lat, n_lon)
        grid = _fill_missing_values(grid, miss_mask)
        grid = _reality_damp(grid, lats, lons, t_dt, REALITY)
        any_positive = bool((grid > 0.05).any())
        if ADVECT_TEST:
            import _advect_variant as av
            av.capture(source="icon-ch1", t=t_dt, n_lat=n_lat, n_lon=n_lon, grid=grid.copy(),
                       snow=snow_vals, temp=temp_vals, raw_temp=raw_temp, dew=dew_vals,
                       fzra=fzra_vals, elev=per_pt_elev, measured=measured, min_area_px=14)

        png = _render_frame_png(
            n_lat, n_lon, grid.reshape(-1).tolist(), snow_cm_row_major=snow_vals,
            temp_c_row_major=temp_vals, elev_row_major=per_pt_elev,
            fzra_row_major=fzra_vals,
            measured_context=measured, frame_time=t_dt,
            raw_temp_row_major=raw_temp, dew_row_major=dew_vals,
        )
        stamp = t_dt.strftime("%Y%m%dT%H%M")
        key = forecast_png_key(stamp, png)
        rendered.append((
            key,
            png,
            {
                "t": t_dt.strftime("%Y-%m-%dT%H:%M:00Z"),
                "precipUrl": f"{public_url.rstrip('/')}/{key}",
                "source": "icon-ch1",
                "hasPrecip": any_positive,
                **_phase_diag_entry(),
            },
        ))

    if not rendered:
        print("forecast-pngs: keine Frames gerendert — alte Prognose bleibt bestehen")
        return []
    end_dt = mr.parse(end_iso)
    if end_dt is not None and end_dt <= horizon:
        last_t = rendered[-1][2]["t"]
        if mr.parse(last_t) != end_dt:
            raise ValueError(
                f"ICON-CH1 endet bei {last_t} statt beim letzten gültigen Schritt {end_iso}; "
                "retaining previous manifest"
            )

    manifest_entries: list[dict] = []
    for key, png, entry in rendered:
        s3.put_object(
            Bucket=bucket,
            Key=key,
            Body=png,
            ContentType="image/png",
            CacheControl="public, max-age=31536000, immutable",
        )
        manifest_entries.append(entry)
    print(f"forecast-pngs: uploaded {len(manifest_entries)} frames")
    return manifest_entries



def _guess_grid_shape(n: int, hint_lat: int, hint_lon: int) -> tuple[int, int] | None:
    """Rekonstruiert (n_lat, n_lon) für n Punkte, wenn die Achsen nicht passen.

    Bevorzugt ein Seitenverhältnis nahe dem erwarteten Gitter, damit die
    Stunden-PNGs auch mit einem Cache aus einem Lauf mit anderer Gittergrösse
    erzeugt werden können (statt blockig aus dem Sparse-Grid zu rendern).
    """
    if n <= 1 or hint_lat <= 0 or hint_lon <= 0:
        return None
    target = hint_lon / hint_lat
    best: tuple[float, int, int] | None = None
    for n_lat in range(2, n + 1):
        if n % n_lat:
            continue
        n_lon = n // n_lat
        if n_lon < 2:
            continue
        err = abs((n_lon / n_lat) - target)
        if best is None or err < best[0]:
            best = (err, n_lat, n_lon)
    if best is None:
        return None
    return best[1], best[2]


def rasterize_forecast_hourly_pngs(

    s3,
    bucket: str,
    public_url: str,
    lats: list[float],
    lons: list[float],
    phase2: list | None,
    after_iso: str | None,
    end_iso: str | None = None,
    reuse: dict | None = None,
) -> list[dict]:
    """Verlängert die Prognose-PNGs mit ICON-CH2-Stundenfeldern.

    Die Stundenslots nach dem letzten CH1-Slot werden bis zum letzten gültigen
    Zeitschritt des CH2-Laufs (`end_iso`, sonst +48 h) mit gleicher Farbskala
    und gleicher Glättung gerastert — aus dem CH2-Gitter in Modellauflösung,
    nie aus dem groben Sparse-Grid.

    `reuse` (Zeit → Manifest-Eintrag desselben bestätigten Laufs) erspart das
    erneute Rendern unveränderter Bilder: ausserhalb der ersten neun Stunden
    hängt ein CH2-Bild nur vom Modelllauf ab, nicht von Messung oder Uhrzeit."""
    if not phase2:
        print("forecast-hourly-pngs: SKIP — phase2 leer (keine Stundendaten)")
        return []

    n_lat = len(lats)
    n_lon = len(lons)
    n_pts = n_lat * n_lon
    print(
        f"forecast-hourly-pngs: phase2={len(phase2)} pts, grid={n_lat}×{n_lon}={n_pts}",
    )
    if n_pts != len(phase2):
        # Gitterachsen passen nicht zur Punktliste (z. B. Cache aus einem Lauf
        # mit anderer GRID_LAT/GRID_LON). Achsen aus der Länge rekonstruieren,
        # statt die Stunden-PNGs auszulassen — ohne PNG würde der Client wieder
        # blockig aus dem Sparse-Grid rendern.
        guessed = _guess_grid_shape(len(phase2), n_lat, n_lon)
        if guessed is None:
            print(
                f"forecast-hourly-pngs: SKIP — Gitter nicht rekonstruierbar "
                f"({len(phase2)} Punkte, erwartet {n_pts})",
            )
            return []
        n_lat, n_lon = guessed
        n_pts = n_lat * n_lon
        print(f"forecast-hourly-pngs: Gitter korrigiert auf {n_lat}×{n_lon}")

    cov = check_grid_coverage(
        phase2, n_lat, n_lon, "forecast-hourly-pngs", "hourly",
    )
    if cov is None:
        FORECAST_STATS["hourlyCoverage"] = None
        return []
    hourly_missing, hourly_coverage = cov
    FORECAST_STATS["hourlyCoverage"] = hourly_coverage


    ref_loc = next(
        (
            loc for loc in phase2
            if ((loc or {}).get("hourly") or {}).get("time")
            and ((loc or {}).get("hourly") or {}).get("precipitation")
        ),
        None,
    )
    ref_times: list[str] = ((ref_loc or {}).get("hourly") or {}).get("time") or []
    if not ref_times:
        print("forecast-hourly-pngs: SKIP — keine hourly.time/precipitation in phase2")
        return []

    per_pt_precip: list[list] = [
        (((loc or {}).get("hourly") or {}).get("precipitation") or []) for loc in phase2
    ]
    per_pt_snow_h: list[list] = [
        (((loc or {}).get("hourly") or {}).get("snowfall") or []) for loc in phase2
    ]
    per_pt_temp_h: list[list] = [
        (((loc or {}).get("hourly") or {}).get("temperature_2m") or []) for loc in phase2
    ]
    per_pt_dew_h: list[list] = [
        (((loc or {}).get("hourly") or {}).get("dew_point_2m") or []) for loc in phase2
    ]
    per_pt_fzl_h: list[list] = [
        (((loc or {}).get("hourly") or {}).get("freezing_level_height") or []) for loc in phase2
    ]
    per_pt_elev_h: list[float] = [
        float((loc or {}).get("elevation")) if isinstance((loc or {}).get("elevation"), (int, float)) else float("nan")
        for loc in phase2
    ]

    now = datetime.now(tz=timezone.utc)
    horizon = mr.parse(end_iso) or now + timedelta(hours=48)
    start = now
    reused = 0
    if after_iso:
        try:
            after_dt = datetime.fromisoformat(after_iso.replace("Z", "+00:00"))
            start = max(start, after_dt + timedelta(minutes=10))
        except ValueError:
            print(f"forecast-hourly-pngs: after_iso unlesbar ({after_iso!r}) — ab jetzt")
    print(
        f"forecast-hourly-pngs: hourly-slots={len(ref_times)} "
        f"({ref_times[0]} … {ref_times[-1]}), Fenster {start.isoformat()} … {horizon.isoformat()}",
    )


    import numpy as np

    hourly_mask = np.asarray(hourly_missing, dtype=bool).reshape(n_lat, n_lon)
    from _measured_phase import forecast_context
    measured = forecast_context(lats, lons, ref_times, per_pt_temp_h, per_pt_dew_h, now)

    manifest_entries: list[dict] = []
    uploaded = 0
    # Grobes Quellgitter → grössere Mindestfläche, damit die Interpolation keine
    # dünnen Säume zwischen den Bändern hinterlässt.
    failed = 0
    for ti, t_iso in enumerate(ref_times):
        try:
            t_dt = datetime.fromisoformat(t_iso).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
        if t_dt < start or t_dt > horizon:
            continue

        t_key = t_dt.strftime("%Y-%m-%dT%H:%M:00Z")
        old = (reuse or {}).get(t_key)
        if old and t_dt > now + timedelta(hours=9):
            try:
                old_key = "radar/forecast/" + old["precipUrl"].split("/radar/forecast/", 1)[1]
                if s3.head_object(Bucket=bucket, Key=old_key).get("ContentLength", 0) > 0:
                    manifest_entries.append({**old, "t": t_key, "source": "icon-ch2"})
                    reused += 1
                    continue
            except Exception:
                pass  # Bild fehlt → neu rendern

        frame_vals: list[float] = [0.0] * n_pts
        snow_vals: list[float] = [0.0] * n_pts
        temp_vals: list[float] = [float("nan")] * n_pts
        dew_vals: list[float] = [float("nan")] * n_pts
        fzl_vals: list[float] = [float("nan")] * n_pts
        any_positive = False
        n_valid = 0
        for pi in range(n_pts):
            arr = per_pt_precip[pi] if pi < len(per_pt_precip) else []
            v = arr[ti] if ti < len(arr) else None
            if isinstance(v, (int, float)):
                n_valid += 1
            fv = float(v) if isinstance(v, (int, float)) else 0.0  # hourly = mm/h
            if fv > 0.05:
                any_positive = True
            frame_vals[pi] = fv
            sarr = per_pt_snow_h[pi] if pi < len(per_pt_snow_h) else []
            sv = sarr[ti] if ti < len(sarr) else None
            snow_vals[pi] = float(sv) if isinstance(sv, (int, float)) else 0.0
            tarr = per_pt_temp_h[pi] if pi < len(per_pt_temp_h) else []
            tv = tarr[ti] if ti < len(tarr) else None
            if isinstance(tv, (int, float)):
                temp_vals[pi] = float(tv)
            darr = per_pt_dew_h[pi] if pi < len(per_pt_dew_h) else []
            dv = darr[ti] if ti < len(darr) else None
            dew_vals[pi] = float(dv) if isinstance(dv, (int, float)) else float("nan")
            farr = per_pt_fzl_h[pi] if pi < len(per_pt_fzl_h) else []
            zv = farr[ti] if ti < len(farr) else None
            fzl_vals[pi] = float(zv) if isinstance(zv, (int, float)) else float("nan")
        if n_valid < 0.9 * n_pts:
            raise ValueError(f"Missing hourly values at {t_iso}; retaining previous manifest")
        from _phase import phase_temp
        raw_temp = temp_vals.copy()
        elev_h = (per_pt_elev_h + [float("nan")] * n_pts)[:n_pts]
        from _phase import freezing_rain_point
        fzra_vals = freezing_rain_point(frame_vals, snow_vals, temp_vals, fzl_vals, elev_h).tolist()
        temp_vals = phase_temp(temp_vals, dew_vals, fzl_vals, elev_h, frame_vals).tolist()

        grid = np.asarray(frame_vals, dtype=np.float32).reshape(n_lat, n_lon)
        grid = _fill_missing_values(grid, hourly_mask)
        grid = _reality_damp(grid, lats, lons, t_dt, REALITY)

        stamp = t_dt.strftime("%Y%m%dT%H%M")
        try:
            png = _render_frame_png(
                n_lat, n_lon, grid.reshape(-1).tolist(), min_area_px=24,
                snow_cm_row_major=snow_vals,
                temp_c_row_major=temp_vals, elev_row_major=elev_h,
                fzra_row_major=fzra_vals,
                measured_context=measured, frame_time=t_dt,
                raw_temp_row_major=raw_temp, dew_row_major=dew_vals,
            )

            key = forecast_png_key(stamp, png)
            s3.put_object(
                Bucket=bucket,
                Key=key,
                Body=png,
                ContentType="image/png",
                CacheControl="public, max-age=31536000, immutable",
            )
        except Exception as exc:
            failed += 1
            print(f"forecast-hourly-pngs: FAIL {stamp}: {exc!r}")
            continue
        uploaded += 1
        manifest_entries.append({
            "t": t_dt.strftime("%Y-%m-%dT%H:%M:00Z"),
            "precipUrl": f"{public_url.rstrip('/')}/{key}",
            "source": "icon-ch2",
            "hasPrecip": any_positive,
            **_phase_diag_entry(),
        })
    print(
        f"forecast-hourly-pngs: uploaded {uploaded} frames, {reused} unverändert übernommen, {failed} failed"
        + (f", bis {manifest_entries[-1]['t']}" if manifest_entries else ""),
    )
    if uploaded + reused == 0:
        print("forecast-hourly-pngs: WARN — keine Stundenframes erzeugt (Prognose endet früher)")
    if failed:
        raise RuntimeError(f"{failed} hourly PNG uploads failed; retaining previous manifest")
    return manifest_entries






def forecast_metadata(frames: list[dict], runs: dict, grids: dict, d2: dict | None, now: datetime) -> dict:
    """Transparenz-Block des Manifests: welches Modell welchen Zeitraum liefert,
    aus welchem Lauf (mit ehrlichem Status), bis wohin die Prognose reicht und
    was vor der Veröffentlichung geprüft wurde. Rein, getestet."""
    ordered = sorted(frames, key=lambda f: f["t"])
    models: dict = {}
    for model_id in ("icon-ch1", "icon-ch2"):
        own = [f for f in ordered if f.get("source") == model_id]
        run = dict(runs.get(model_id) or mr.resolve_run(model_id, None, None, None))
        run.pop("model", None)
        models[model_id] = {
            **run,
            "frames": len(own),
            "firstFrame": own[0]["t"] if own else None,
            "lastFrame": own[-1]["t"] if own else None,
            "stepMinutes": 15 if model_id == "icon-ch1" else 60,
            **(grids.get(model_id) or {}),
        }
    if d2 is not None:
        models["icon-d2"] = d2
    ch1, ch2 = models["icon-ch1"], models["icon-ch2"]
    end = mr.parse(ordered[-1]["t"]) if ordered else None
    uncertain = [f["phaseUncertain"] for f in ordered if isinstance(f.get("phaseUncertain"), float)]
    return {
        "dataUpdatedAt": mr.iso(now),
        "models": models,
        "horizon": {
            "end": mr.iso(end) if end else None,
            "hours": round((end - now).total_seconds() / 3600, 1) if end else None,
        },
        "validation": {
            "status": "ok",
            "checkedAt": mr.iso(now),
            "checks": {
                "ch1Coverage": FORECAST_STATS.get("coverage"),
                "ch2Coverage": FORECAST_STATS.get("hourlyCoverage"),
                "runsUnmixed": True,
                "timelineGapFree": True,
                "imagesPresent": True,
                "seam": {"ch1End": ch1["lastFrame"], "ch2Start": ch2["firstFrame"]},
            },
        },
        "phase": {
            "uncertainShareMean": round(sum(uncertain) / len(uncertain), 3) if uncertain else None,
            "uncertainShareMax": max(uncertain) if uncertain else None,
        },
    }


def write_forecast_manifest(
    s3, bucket: str, frames: list[dict], meta: dict | None = None, end_iso: str | None = None,
) -> None:
    # Refuse shortened or gapped forecasts before touching the active manifest.
    times = sorted(datetime.fromisoformat(f["t"].replace("Z", "+00:00")) for f in frames)
    now = datetime.now(timezone.utc)
    if not times or times[0] > now + timedelta(hours=1) or times[-1] < now + timedelta(hours=47):
        raise ValueError("Incomplete forecast horizon; retaining previous manifest")
    if any(b - a > timedelta(hours=1) for a, b in zip(times, times[1:])):
        raise ValueError("Gap in forecast timeline; retaining previous manifest")
    if any(b == a for a, b in zip(times, times[1:])):
        raise ValueError("Duplicate time step in forecast timeline; retaining previous manifest")
    end_dt = mr.parse(end_iso)
    if end_dt is not None and times[-1] != end_dt:
        raise ValueError(
            f"Forecast ends at {times[-1].isoformat()} instead of the last valid model step "
            f"{end_iso}; retaining previous manifest"
        )
    # Ein Modell je Abschnitt: nach dem ersten ICON-CH2-Bild folgt nie wieder ICON-CH1.
    order = [f.get("source") for f in sorted(frames, key=lambda f: f["t"])]
    if "icon-ch2" in order and "icon-ch1" in order[order.index("icon-ch2"):]:
        raise ValueError("Model segments interleave; retaining previous manifest")
    for frame in frames:
        key = "radar/forecast/" + frame["precipUrl"].split("/radar/forecast/", 1)[1]
        if s3.head_object(Bucket=bucket, Key=key).get("ContentLength", 0) <= 0:
            raise ValueError(f"Missing forecast PNG: {key}")
    bb = _bbox()
    body: dict = {
        "bbox": {
            "minLat": bb["min_lat"],
            "maxLat": bb["max_lat"],
            "minLon": bb["min_lon"],
            "maxLon": bb["max_lon"],
        },
        "generatedAt": datetime.now(tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "version": VERSION,
        "coverage": FORECAST_STATS.get("coverage"),
        "hourlyCoverage": FORECAST_STATS.get("hourlyCoverage"),
        **(meta or {}),
        "frames": sorted(frames, key=lambda f: f["t"]),
    }
    s3.put_object(
        Bucket=bucket,
        Key="radar/forecast-frames.json",
        Body=json.dumps(body, separators=(",", ":")).encode("utf-8"),
        ContentType="application/json",
        CacheControl="public, max-age=30",
    )
    print(
        f"forecast-manifest: {len(frames)} entries, "
        f"coverage={FORECAST_STATS.get('coverage')}",
    )
    try:
        print(f"forecast-pngs: cleaned {_purge_forecast_pngs(s3, bucket, frames)} expired objects")
    except Exception as exc:
        print(f"WARN: forecast cleanup deferred: {exc!r}")



def downsample_phase1(
    dense_lats: list[float],
    dense_lons: list[float],
    phase1_dense: list,
    sparse_pts: list[tuple[float, float]],
) -> list:
    """Weist jedem Sparse-Punkt den nächsten Dense-Punkt zu. Bewahrt die
    bestehende Struktur (minutely_15/hourly) 1:1, damit
    radar.functions.ts und Bias-Korrektur unverändert weiterlaufen."""
    if not phase1_dense:
        return []
    n_lon = len(dense_lons)
    n_lat = len(dense_lats)
    if len(phase1_dense) != n_lat * n_lon:
        return phase1_dense  # Struktur unbekannt → weiterreichen
    out: list = []
    for la, lo in sparse_pts:
        # Nächster Index in lats/lons.
        i_lat = min(range(n_lat), key=lambda i: abs(dense_lats[i] - la))
        i_lon = min(range(n_lon), key=lambda j: abs(dense_lons[j] - lo))
        out.append(phase1_dense[i_lat * n_lon + i_lon])
    return out



def load_run_snapshot(path: str) -> dict[str, dict]:
    """Zentral festgelegte Modellläufe für alle Shard- und Nachhol-Abrufe.

    Eine gesetzte Datei muss beide Modelle mit gültiger Startzeit enthalten;
    ein fehlendes oder beschädigtes Artefakt darf nie stillschweigend zu
    unabhängigen Laufentscheiden der parallelen Runner zurückfallen."""
    if not path:
        return {}
    try:
        with open(path, "r", encoding="utf-8") as fh:
            body = json.load(fh)
    except (OSError, ValueError) as exc:
        raise ValueError(f"Modelllauf-Snapshot unlesbar: {path}: {exc!r}") from exc
    if not isinstance(body, dict):
        raise ValueError("Modelllauf-Snapshot ist kein Objekt")
    out: dict[str, dict] = {}
    for model_id in SEGMENTS:
        meta = body.get(model_id)
        init = mr.parse((meta or {}).get("init") if isinstance(meta, dict) else None)
        if init is None:
            raise ValueError(f"Modelllauf-Snapshot ohne gültigen Lauf für {model_id}")
        out[model_id] = {"init": mr.iso(init)}
        available = mr.parse(meta.get("availableAt"))
        if available is not None:
            out[model_id]["availableAt"] = mr.iso(available)
    return out


def print_runs() -> None:
    """Einmal je Workflow-Lauf: gemeinsame Modellläufe bestimmen, als
    Cache-Schlüssel ausgeben und als Snapshot-Artefakt bereitstellen."""
    snapshot: dict[str, dict | None] = {}
    missing: list[str] = []
    for name, model_id in (("ch1", "icon-ch1"), ("ch2", "icon-ch2")):
        live = mr.fetch_meta(model_id, attempts=4)
        meta = mr.settled_meta(model_id, live, datetime.now(timezone.utc),
                               float(os.environ.get("RUN_SETTLE_MIN", "20")))
        if meta is not live:
            print(f"{model_id}: neuer Lauf {meta['heldBack']} erst seit {live.get('availableAt')} angekündigt – "
                  f"bis zur vollständigen Verteilung bleibt {meta['init']} festgelegt", file=sys.stderr, flush=True)
        snapshot[model_id] = meta
        key = mr.run_key(meta)
        if key is None:
            missing.append(model_id)
        print(f"{name}={key or 'none-' + str(int(time.time()))}")
    if missing and _envflag("REQUIRE_RUN_SNAPSHOT"):
        sys.exit(f"kein gemeinsamer Modelllauf-Snapshot möglich: {', '.join(missing)}")
    path = os.environ.get("RUN_SNAPSHOT_OUT", "")
    if path:
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(snapshot, fh, separators=(",", ":"))
        print(f"Modelllauf-Snapshot geschrieben: {path}")


def ch2_grid_info(n_lat: int, n_lon: int) -> dict:
    lat_km, lon_km = mr.grid_spacing_km(_bbox(), n_lat, n_lon)
    return {"grid": [n_lat, n_lon], "gridKm": [lat_km, lon_km]}


def main() -> None:
    if "--print-runs" in sys.argv[1:]:
        print_runs()
        return
    auxiliary = _envflag("ONLY_AUXILIARY")
    skip_phaseA = _envflag("SKIP_PHASEA")
    only_phaseA = _envflag("ONLY_PHASEA")
    if skip_phaseA and only_phaseA:
        sys.exit("SKIP_PHASEA and ONLY_PHASEA are mutually exclusive")

    mode = "ONLY_PHASEA" if only_phaseA else ("SKIP_PHASEA" if skip_phaseA else "FULL")
    print(f"OPENMETEO INGEST START version={VERSION} mode={mode}")
    run_snapshot = load_run_snapshot(os.environ.get("RUN_SNAPSHOT_FILE", ""))
    if run_snapshot:
        print("Zentral festgelegte Modellläufe: " + ", ".join(
            f"{model_id}={meta['init']}" for model_id, meta in run_snapshot.items()))
    pts = build_grid()
    dense_lats, dense_lons, dense_pts = build_grid_dense()
    ch2_lats, ch2_lons, ch2_pts = build_grid_ch2()
    grids = {
        "icon-ch1": ch2_grid_info(len(dense_lats), len(dense_lons)),
        "icon-ch2": ch2_grid_info(len(ch2_lats), len(ch2_lons)),
    }
    print(
        f"grid points: sparse={len(pts)} "
        f"ICON-CH1={len(dense_pts)} ({len(dense_lats)}×{len(dense_lons)}, {grids['icon-ch1']['gridKm']} km) "
        f"ICON-CH2={len(ch2_pts)} ({len(ch2_lats)}×{len(ch2_lons)}, {grids['icon-ch2']['gridKm']} km)"
    )

    # phase1: ICON-CH1 — minutely_15 für Radar/Nowcast (15-min-Schiene gibt es
    # nur bei CH1), zusätzlich hourly Wind-Felder für die nahtlose
    # CH1→CH2-Verkettung der Windanimation (+0…+33h).
    p1 = {
        "minutely_15": "precipitation,snowfall,temperature_2m,dew_point_2m,freezing_level_height",
        "past_minutely_15": 48,
        "forecast_minutely_15": 132,
        "hourly": "wind_speed_10m,wind_direction_10m,wind_gusts_10m",
        "past_hours": 12,
        "forecast_hours": 33,
        "timezone": "UTC",
        "models": "meteoswiss_icon_ch1",
    }
    # phase2: ICON-CH2 hourly (-12h … +120h) — nahtlose CH1-Verlängerung
    # (CH1 deckt ~+33h ab, CH2 schliesst lückenlos bis +120h an). Bewusst NICHT
    # icon_seamless, damit Radar-Prognose ausschliesslich aus dem ICON-CH-Stack
    # kommt (kein Übergang nach ICON-EU/global im Sichtfenster).
    p2 = {
        "hourly": "precipitation,snowfall,temperature_2m,dew_point_2m,freezing_level_height,wind_speed_10m,wind_direction_10m,wind_gusts_10m,wind_speed_700hPa,wind_direction_700hPa",
        "past_hours": 12,
        "forecast_hours": 120,
        "timezone": "UTC",
        "models": "meteoswiss_icon_ch2",
    }
    # ICON-CH2 für die Prognose-PNGs: eigenes Gitter in Modellauflösung, nur
    # die Felder für Niederschlag und Phase (Wind bleibt beim Sparse-Grid).
    p2_png = {
        "hourly": "precipitation,snowfall,temperature_2m,dew_point_2m,freezing_level_height",
        "past_hours": 12,
        "forecast_hours": 120,
        "timezone": "UTC",
        "models": "meteoswiss_icon_ch2",
    }
    # phaseA: Multi-Modell hourly+daily 7 d — Symbolprognose Hot-Path
    pa = {
        "hourly": ",".join([
            "temperature_2m",
            "relative_humidity_2m",
            "precipitation",
            "precipitation_probability",
            "weathercode",
            "cloudcover",
            "cloud_cover_low",
            "cloud_cover_mid",
            "cloud_cover_high",
            "wind_speed_10m",
            "wind_direction_10m",
            "wind_gusts_10m",
            "pressure_msl",
            "snowfall",
            "sunshine_duration",
            "cape",
            "lifted_index",
        ]),
        "daily": ",".join([
            "weathercode",
            "temperature_2m_min",
            "temperature_2m_max",
            "precipitation_sum",
            "precipitation_probability_max",
            "wind_speed_10m_max",
            "wind_gusts_10m_max",
            "wind_direction_10m_dominant",
            "sunshine_duration",
            "sunrise",
            "sunset",
            "snowfall_sum",
        ]),
        "forecast_days": 7,
        "timezone": "Europe/Zurich",
        "models": "icon_seamless,icon_d2,arpege_europe,gfs_global",
    }
    # phaseC: Bias-Lookback (-7 d … +1 d) best_match
    pc = {
        "hourly": "temperature_2m,wind_speed_10m,precipitation",
        "past_days": 7,
        "forecast_days": 1,
        "timezone": "Europe/Zurich",
        "models": "best_match",
    }

    chunk_p1 = envi("CHUNK_PHASE1", 15)
    chunk_p2 = envi("CHUNK_PHASE2", 20)
    chunk_pa = envi("CHUNK_PHASEA", 20)
    chunk_pc = envi("CHUNK_PHASEC", 40)

    try:
        max_fail_pct = float(os.environ.get("PHASE1_DENSE_MAX_FAIL_PCT", "20"))
    except ValueError:
        max_fail_pct = 20.0

    # ---- Shard-Modus: nur einen Block der dichten Punkte holen, lokal ablegen ----
    shard_index_env = os.environ.get("SHARD_INDEX")
    if shard_index_env not in (None, ""):
        shard_index = int(shard_index_env)
        shard_count = envi("SHARD_COUNT", 3)
        out_dir = os.environ.get("SHARD_OUT_DIR", "shards")
        cache_dir = os.environ.get("SHARD_CACHE_DIR", "")
        budget = envf("SHARD_BUDGET_S", 0)
        if budget > 0:
            global DEADLINE
            DEADLINE = time.time() + budget
        for model_id, params, grid_pts, chunk in (
            ("icon-ch1", p1, dense_pts, chunk_p1),
            ("icon-ch2", p2_png, ch2_pts, chunk_p2),
        ):
            fetch_shard_segment(
                model_id, params, grid_pts, shard_index, shard_count, chunk, max_fail_pct,
                os.path.join(cache_dir, model_id) if cache_dir else "", out_dir,
                pinned_meta=run_snapshot.get(model_id),
            )
        return

    merge_dir = os.environ.get("MERGE_SHARDS_DIR") or ""
    merged_dense: list | None = None
    phase2_png: list | None = None
    # Modellläufe der beiden Bildsegmente: bestätigt, abgeleitet oder unbekannt.
    runs: dict = {}
    if merge_dir and not only_phaseA:
        if _envflag("COMPLETE_MISSING"):
            complete_missing_shards(
                merge_dir, envi("SHARD_COUNT", 3),
                {"icon-ch1": (p1, dense_pts, chunk_p1), "icon-ch2": (p2_png, ch2_pts, chunk_p2)},
                max_fail_pct, run_snapshot=run_snapshot,
            )
        try:
            ch1_shards = load_shards_dir(merge_dir, SEGMENTS["icon-ch1"]["prefix"])
            merged_dense = merge_shards(ch1_shards, dense_pts)
            runs["icon-ch1"] = mr.combine_shards("icon-ch1", ch1_shards, "minutely_15")
            ch2_shards = load_shards_dir(merge_dir, SEGMENTS["icon-ch2"]["prefix"])
            phase2_png = merge_shards(ch2_shards, ch2_pts)
            runs["icon-ch2"] = mr.combine_shards("icon-ch2", ch2_shards, "hourly")
            del ch1_shards, ch2_shards
        except (ValueError, OSError, json.JSONDecodeError) as exc:
            sys.exit(f"shard merge failed ({exc}) — nothing published, previous forecast retained")
        print(
            f"merged {len(merged_dense)} ICON-CH1 and {len(phase2_png)} ICON-CH2 locations "
            f"from shards in {merge_dir}"
        )

    key = os.environ.get("OPENMETEO_OUT_KEY", "openmeteo/forecast.json")
    s3 = make_s3()
    bucket = env("R2_BUCKET")

    # Bestehenden Cache laden — wird je nach Mode für übersprungene Phasen
    # weiterverwendet, damit forecast.json immer ein vollständiges Set behält.
    prev = read_existing_payload(s3, bucket, key) or {}

    # ---- phase1 (Radar/Nowcast) auf dichtem Native-Grid für PNG-Rasterung ----
    r2_public_url = os.environ.get("R2_PUBLIC_URL") or ""
    if auxiliary:
        # Small shared grid still feeds wind/phase products, never radar PNGs.
        with time_budget(envf("OPTIONAL_PHASE_BUDGET_S", 480)):
            fresh = chunk_fetch("phase1", p1, pts, chunk_p1, optional=True)
        phase1 = fresh if fresh is not None else (prev.get("phase1") or prev.get("phaseB") or [])
        phase1_dense = None
    elif only_phaseA:
        phase1 = prev.get("phase1") or prev.get("phaseB") or []
        phase1_dense = None
        print(f"phase1 übernommen aus Cache: {len(phase1)} locations")
    else:
        if merged_dense is not None:
            phase1_dense = merged_dense
        else:
            print(
                f"fetch phase1 dense (ICON-CH1 minutely_15, {len(dense_pts)} pts) "
                f"in chunks of {chunk_p1} …"
            )
            meta1 = mr.fetch_meta("icon-ch1")
            phase1_dense = chunk_fetch(
                "phase1", mr.with_window(p1, "icon-ch1", meta1), dense_pts, chunk_p1,
                optional=True, max_fail_pct=max_fail_pct,
            )
            if phase1_dense is not None:
                try:
                    runs["icon-ch1"] = mr.combine_shards("icon-ch1", [{
                        "shard": 0, "data": phase1_dense,
                        "meta": {"before": meta1, "after": mr.fetch_meta("icon-ch1")},
                    }], "minutely_15")
                except ValueError as exc:
                    print(f"WARN: ICON-CH1 nicht einem Lauf zuordenbar ({exc}) — nichts wird veröffentlicht")
                    phase1_dense = None

        if phase1_dense is None:
            print("phase1 dense failed — versuche Fallback auf bestehenden R2-Cache …")
            prev_phase1 = prev.get("phase1") or prev.get("phaseB")
            if isinstance(prev_phase1, list) and prev_phase1:
                phase1 = prev_phase1
                print(f"  -> Fallback ok: {len(phase1)} locations aus bestehendem Cache")
            else:
                sys.exit("phase1 failed and no cached fallback available")
        else:
            print(f"  -> {len(phase1_dense)} dense locations")
            # Für R2-JSON auf Sparse-Grid herunterrechnen (kompaktes Payload,
            # gleiche Struktur wie bisher).
            phase1 = downsample_phase1(dense_lats, dense_lons, phase1_dense, pts)
            print(f"  -> downsampled to sparse: {len(phase1)} locations")

    # ---- Prognose-Rasterung vorbereiten (Manifest wird nach phase2 geschrieben) ----
    raster_lats = dense_lats
    raster_lons = dense_lons
    raster_phase1 = phase1_dense
    if not raster_phase1 and isinstance(phase1, list) and len(phase1) == len(pts):
        # Fallback: wenn der Dense-Fetch scheitert, wenigstens aus dem
        # bestehenden Sparse-Cache PNGs/Manifest erzeugen. Die App ersetzt das
        # später automatisch wieder durch die dichteren PNGs.
        raster_lats, raster_lons = grid_axes_from_points(pts)
        raster_phase1 = phase1
        print("forecast-pngs: using sparse cache fallback for forecast manifest")

    forecast_frames: list[dict] = []
    forecast_published = False
    # Ohne zuordenbaren ICON-CH1-Lauf (z. B. nur alter Sparse-Cache) wird die
    # Prognose nicht neu veröffentlicht: der letzte geprüfte Stand bleibt.
    forecast_failed = not only_phaseA and "icon-ch1" not in runs
    REALITY.update(load_reality(s3, bucket))
    if not auxiliary and raster_phase1 and r2_public_url and not forecast_failed:
        try:
            forecast_frames = rasterize_forecast_pngs(
                s3, bucket, r2_public_url, raster_lats, raster_lons, raster_phase1,
                end_iso=runs["icon-ch1"].get("lastValid"),
            )
        except Exception as exc:
            forecast_failed = True
            print(f"WARN: forecast PNG rasterization failed: {exc!r}")
    elif raster_phase1 and not r2_public_url:
        print("WARN: R2_PUBLIC_URL not set — skipping forecast PNG rasterization")




    # ---- phase2 (ICON-CH2 hourly — nahtlose CH1-Verlängerung) ----
    if only_phaseA:
        phase2 = prev.get("phase2") if isinstance(prev.get("phase2"), list) else []
        print(f"phase2 übernommen aus Cache: {len(phase2)} locations")
    else:
        print(f"fetch phase2 (ICON-CH2 hourly) in chunks of {chunk_p2} …")
        with time_budget(envf("OPTIONAL_PHASE_BUDGET_S", 480)):
            phase2 = chunk_fetch("phase2", p2, pts, chunk_p2, optional=True)
        if phase2 is None:
            print("phase2 failed — versuche Fallback auf bestehenden R2-Cache …")
            prev_phase2 = prev.get("phase2")
            if isinstance(prev_phase2, list) and prev_phase2:
                phase2 = prev_phase2
                print(f"  -> Fallback ok: {len(phase2)} locations aus bestehendem Cache")
            else:
                phase2 = []
                print("  -> kein Fallback verfügbar, phase2 bleibt leer")
        else:
            print(f"  -> {len(phase2)} locations")

    # ---- Stunden-Prognose als PNGs anhängen + Manifest schreiben ----
    # Wichtig: Ohne diese PNGs rendert der Client den Stundenbereich aus dem
    # groben Sparse-Grid und die Niederschlagsflächen erscheinen als Blöcke.
    png_end: str | None = None
    if r2_public_url and not only_phaseA and not auxiliary and not forecast_failed:
        try:
            if phase2_png is None and not merge_dir:
                print(f"fetch ICON-CH2 für Prognose-PNGs ({len(ch2_pts)} pts) in chunks of {chunk_p2} …")
                meta2 = mr.fetch_meta("icon-ch2")
                phase2_png = chunk_fetch(
                    "icon-ch2", mr.with_window(p2_png, "icon-ch2", meta2), ch2_pts, chunk_p2,
                    optional=True, max_fail_pct=max_fail_pct,
                )
                if phase2_png is not None:
                    runs["icon-ch2"] = mr.combine_shards("icon-ch2", [{
                        "shard": 0, "data": phase2_png,
                        "meta": {"before": meta2, "after": mr.fetch_meta("icon-ch2")},
                    }], "hourly")
            if phase2_png is None or "icon-ch2" not in runs:
                raise ValueError("ICON-CH2 fehlt oder ist keinem Lauf zuordenbar")
            run2 = runs["icon-ch2"]
            # Unveränderte Bilder desselben bestätigten Laufs übernehmen.
            reuse: dict = {}
            prev_manifest = read_existing_payload(s3, bucket, "radar/forecast-frames.json") or {}
            prev_run2 = (prev_manifest.get("models") or {}).get("icon-ch2") or {}
            if (run2.get("runStatus") == mr.CONFIRMED and prev_manifest.get("version") == VERSION
                    and prev_run2.get("runStatus") == mr.CONFIRMED and prev_run2.get("run") == run2.get("run")
                    and prev_run2.get("grid") == grids["icon-ch2"]["grid"]):
                reuse = {f["t"]: f for f in prev_manifest.get("frames") or [] if f.get("source") == "icon-ch2"}
            last_ch1_t = forecast_frames[-1]["t"] if forecast_frames else None
            # Bilder nur bis FORECAST_MAX_HOURS ab jetzt (einmal bestimmt, damit
            # Rasterung und Manifestprüfung dasselbe Ende verwenden).
            png_end = mr.capped_end(run2.get("lastValid"), datetime.now(timezone.utc),
                                    envf("FORECAST_MAX_HOURS", 60))
            forecast_frames = forecast_frames + rasterize_forecast_hourly_pngs(
                s3, bucket, r2_public_url, ch2_lats, ch2_lons, phase2_png, last_ch1_t,
                end_iso=png_end, reuse=reuse,
            )
            phase2_png = None  # Speicher freigeben
        except Exception as exc:
            import traceback

            forecast_failed = True
            print(f"WARN: hourly forecast PNG rasterization failed: {exc!r}")
            traceback.print_exc()

        if FORECAST_STATS.get("coverage") is None:
            print(
                "forecast-manifest: SKIP — Prognose unvollständig (Lückenprüfung "
                "fehlgeschlagen); letztes gültiges Manifest bleibt aktiv",
            )
        elif forecast_frames and not forecast_failed:
            try:
                from _column_trend import profile_info

                write_forecast_manifest(
                    s3, bucket, forecast_frames,
                    meta=forecast_metadata(forecast_frames, runs, grids, profile_info(),
                                           datetime.now(timezone.utc)),
                    end_iso=png_end,
                )
                forecast_published = True
            except Exception as exc:
                print(f"WARN: forecast manifest write failed: {exc!r}")



    # ---- phaseC (Bias-Lookback) ----
    if only_phaseA:
        phaseC = prev.get("phaseC")
        print(f"phaseC übernommen aus Cache: {len(phaseC) if isinstance(phaseC, list) else 'none'} locations")
    else:
        print(f"fetch phaseC (bias lookback, optional) in chunks of {chunk_pc} …")
        with time_budget(envf("OPTIONAL_PHASE_BUDGET_S", 480)):
            phaseC = chunk_fetch("phaseC", pc, pts, chunk_pc, optional=True)
        if phaseC is None and isinstance(prev.get("phaseC"), list) and prev["phaseC"]:
            phaseC = prev["phaseC"]
            print(f"  -> Fallback ok: {len(phaseC)} locations aus bestehendem Cache")
        else:
            print(f"  -> {len(phaseC) if phaseC is not None else 'skipped'} locations")

    # ---- phaseA (Symbolprognose) ----
    if skip_phaseA:
        phaseA = prev.get("phaseA") if isinstance(prev.get("phaseA"), list) else []
        print(f"phaseA übernommen aus Cache: {len(phaseA)} locations")
    else:
        print(f"fetch phaseA (multi-model 7d, optional) in chunks of {chunk_pa} …")
        phaseA = chunk_fetch("phaseA", pa, pts, chunk_pa, optional=True)
        if phaseA is None:
            print("phaseA failed — versuche Fallback auf bestehenden R2-Cache …")
            if isinstance(prev.get("phaseA"), list) and prev["phaseA"]:
                phaseA = prev["phaseA"]
                print(f"  -> Fallback ok: {len(phaseA)} locations aus bestehendem Cache")
            else:
                phaseA = []
                print("  -> kein Fallback verfügbar, phaseA bleibt leer")
        else:
            print(f"  -> {len(phaseA)} locations")

    payload = {
        "version": VERSION,
        "generatedAt": datetime.now(timezone.utc)
        .isoformat(timespec="seconds")
        .replace("+00:00", "Z"),
        "grid": {"points": [{"lat": la, "lon": lo} for la, lo in pts]},
        "runs": runs or prev.get("runs") or {},
        # Backwards-Compat für src/lib/radar.functions.ts
        "phase1": phase1,
        "phase2": phase2,
        # Neues 3-Phasen-Schema (analog Amriswil)
        "phaseB": phase1,
        "phaseA": phaseA,
        "phaseC": phaseC,
    }
    body = json.dumps(payload, separators=(",", ":")).encode("utf-8")

    s3.put_object(
        Bucket=bucket,
        Key=key,
        Body=body,
        ContentType="application/json",
        CacheControl="public, max-age=60, s-maxage=120",
    )
    print(f"uploaded {key} ({len(body)} bytes)")
    # Experimentelle Testbildfolge – getrennt, ganz am Ende, nie blockierend.
    if ADVECT_TEST and forecast_published and r2_public_url:
        try:
            import _advect_variant as av
            av.publish(
                s3, bucket, r2_public_url, _bbox(), _render_advect_frame, runs.get("icon-ch1"),
                lambda params: requests.get(API, params=params, timeout=(15, 40)).json(),
                budget_s=envf("ADVECT_TEST_BUDGET_S", 150.0),
                wind_mode=os.environ.get("ADVECT_WIND", "native"),
                wind_budget_s=envf("ADVECT_WIND_BUDGET_S", 60.0),
            )
        except Exception as exc:
            print(f"WARN: advect-test übersprungen: {exc!r}")
    if not only_phaseA and not auxiliary and not forecast_published:
        sys.exit("Forecast publication failed; previous images retained")
    print("done")


def gh_error_line(reason: object) -> str:
    """GitHub-Fehlerzeile mit Abbruchgrund und Abrufzählern. Sie erscheint in
    der Laufübersicht, auch wenn das Protokoll selbst gekürzt oder nur mit
    Anmeldung lesbar ist."""
    text = (
        f"{reason} · {FETCH_STATS['requests']} Anfragen, {FETCH_STATS['http429']}× HTTP 429, "
        f"{FETCH_STATS['timeouts']}× Timeout, {FETCH_STATS['otherErrors']}× sonstige Fehler"
    )
    text = text.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")
    # Ein einzelner Teilabruf darf scheitern (der Veröffentlichungs-Job holt ihn
    # nach): dann ist es ein Hinweis, kein Fehler des ganzen Laufs.
    soft = _envflag("SHARD_SOFT_FAIL") and os.environ.get("SHARD_INDEX") not in (None, "")
    return f"::{'warning' if soft else 'error'} title=Open-Meteo-Import::{text[:900]}"


if __name__ == "__main__":
    try:
        main()
    except SystemExit as exc:
        if exc.code not in (None, 0):
            print(gh_error_line(exc.code), flush=True)
        raise
    except Exception as exc:  # noqa: BLE001 - Grund sichtbar machen, dann unverändert scheitern
        print(gh_error_line(repr(exc)), flush=True)
        raise

