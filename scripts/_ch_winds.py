"""Höhenwind direkt aus den MeteoSchweiz-Originaldaten von ICON-CH1/CH2 (EXPERIMENTELL).

Nur für die getrennte Testbildfolge (`_advect_variant`). Liefert den Wind
desselben Modelllaufs, aus dem der Niederschlag stammt – nie aus einem anderen
Lauf. Es werden keine ganzen 3D-Dateien geladen: Je Vorhersagestunde und
Komponente (U, V) holt ein HTTP-Teilabruf genau eine Modellfläche (alle 80
GRIB-Meldungen einer Datei sind gleich gross), also vier Teilabrufe je Stunde.
Gespeichert werden nur die Werte an den Wind-Stützpunkten.

Alles hier ist soft-fail: fehlt eccodes, ein Lauf, eine Stunde oder passt eine
Meldung nicht, gibt es für diese Stunde keinen Originalwind und der Aufrufer
nimmt seine Rückfallebene (ICON-D2, sonst ortsfeste Mengeninterpolation).
"""
from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone

import _advect_interp as ai

VERSION = "ch-winds-v1"
API = "https://data.geo.admin.ch/api/stac/v1"
STAC_MODEL = {"icon-ch1": "ch1", "icon-ch2": "ch2"}
#: Modellflächen (1 = oben, 80 = Boden): ~690 hPa und ~790 hPa über dem
#: Kartenausschnitt (über dem Flachland ~850 hPa) – das Paar ersetzt 700/850 hPa.
LEVEL_HIGH, LEVEL_LOW = 52, 62
N_LEVELS = 80
HEADERS = {"User-Agent": "oberthurgauer-wetter-ingest/1.0"}


def cache_key(model: str) -> str:
    return f"radar/forecast-advect-winds-{model}.json"


ARCHIVE_PREFIX = "radar/forecast-advect-winds-archive/"
ARCHIVE_DAYS = 45


def archive_key(model: str, run: datetime) -> str:
    return f"{ARCHIVE_PREFIX}{model}/{run.astimezone(timezone.utc).strftime('%Y%m%dT%H')}.json"


def expired(key: str, now: datetime, days: int = ARCHIVE_DAYS) -> bool:
    """Archivdatei älter als `days` (aus dem Laufstempel im Namen; Unlesbares bleibt)."""
    try:
        run = datetime.strptime(key.rsplit("/", 1)[-1].removesuffix(".json"), "%Y%m%dT%H").replace(tzinfo=timezone.utc)
    except ValueError:
        return False
    return now - run > timedelta(days=days)


def purge_archive(s3, bucket: str, model: str, now: datetime) -> int:
    n = 0
    for page in s3.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=f"{ARCHIVE_PREFIX}{model}/"):
        for obj in page.get("Contents", []) or []:
            if expired(obj["Key"], now):
                s3.delete_object(Bucket=bucket, Key=obj["Key"])
                n += 1
    return n


def hour_key(t: datetime) -> str:
    return t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H")


def horizon(h: int) -> str:
    """Vorhersagestunde im STAC-Format (P1DT06H00M00S = +30 h)."""
    return f"P{h // 24}DT{h % 24:02d}H00M00S"


def message_size(head: bytes) -> int | None:
    """Länge der ersten GRIB2-Meldung aus ihren ersten 16 Bytes."""
    if len(head) < 16 or head[:4] != b"GRIB" or head[7] != 2:
        return None
    size = int.from_bytes(head[8:16], "big")
    return size if size > 16 else None


def level_range(level: int, size: int) -> tuple[int, int]:
    """Bytebereich der Meldung einer Modellfläche (gleich grosse Meldungen)."""
    if not 1 <= level <= N_LEVELS:
        raise ValueError(f"Modellfläche {level}")
    return (level - 1) * size, level * size - 1


def lead_hours(run: datetime, hours: list[datetime], max_h: int) -> list[tuple[datetime, int]]:
    """(Stunde, Vorhersagestunde) für alle Stunden innerhalb des Laufs."""
    out = []
    for t in hours:
        lead = (t - run).total_seconds() / 3600.0
        if lead == int(lead) and 0 <= lead <= max_h:
            out.append((t, int(lead)))
    return out


def fresh_cache(cache: dict | None, model: str, run: str, points) -> dict:
    """Zwischenspeicher für genau diesen Lauf; Zellindex bleibt bei gleichen Stützpunkten."""
    pts = [[float(a), float(b)] for a, b in points]
    same_pts = bool(cache) and cache.get("version") == VERSION and cache.get("model") == model and cache.get("points") == pts
    cells = cache.get("cells") if same_pts else None
    hours = cache.get("hours") if same_pts and cache.get("run") == run else None
    return {"version": VERSION, "model": model, "run": run, "points": pts, "levels": [LEVEL_HIGH, LEVEL_LOW],
            "cells": cells if isinstance(cells, list) and len(cells) == len(pts) else None,
            "hours": dict(hours) if isinstance(hours, dict) else {}}


def update(cache: dict, wanted: list[tuple[datetime, int]], fetch_cells, fetch_hour,
           budget_s: float = 60.0, clock=time.monotonic) -> int:
    """Ergänzt fehlende Stunden (nächste zuerst) innerhalb des Zeitbudgets.

    `fetch_cells() -> list[int]`, `fetch_hour(lead, cells) -> (u, v)`; ein Fehler
    beendet nur diesen Durchgang, bereits gespeicherte Stunden bleiben."""
    started = clock()
    todo = [(t, lead) for t, lead in sorted(wanted, key=lambda x: x[1]) if hour_key(t) not in cache["hours"]]
    if not todo:
        return 0
    added = 0
    try:
        if cache.get("cells") is None:
            cache["cells"] = [int(c) for c in fetch_cells()]
        for t, lead in todo:
            if clock() - started > budget_s:
                break
            u, v = fetch_hour(lead, cache["cells"])
            if len(u) != len(cache["points"]) or len(v) != len(cache["points"]):
                raise ValueError("Windwerte passen nicht zu den Stützpunkten")
            cache["hours"][hour_key(t)] = {"u": [round(float(x), 2) for x in u], "v": [round(float(x), 2) for x in v]}
            added += 1
    except Exception as exc:  # noqa: BLE001 - Originalwind ist optional
        print(f"ch-winds: Abruf beendet ({exc!r})", flush=True)
    return added


def as_winds(cache: dict | None, rows: int, cols: int) -> dict | None:
    """Zwischenspeicher → gleiche Form wie `_advect_variant.parse_winds`."""
    hours = (cache or {}).get("hours") or {}
    keys = sorted(k for k, h in hours.items() if len(h.get("u") or []) == rows * cols == len(h.get("v") or []))
    if not keys:
        return None
    shape = lambda vals: [list(vals[r * cols:(r + 1) * cols]) for r in range(rows)]  # noqa: E731
    return {"times": keys, "u": [shape(hours[k]["u"]) for k in keys], "v": [shape(hours[k]["v"]) for k in keys],
            "run": cache.get("run"), "model": cache.get("model")}


# ---------------------------------------------------------------- Abruf (I/O)

def decode(raw: bytes) -> dict:
    """Erste GRIB-Meldung → Kurzname, Fläche, Werte (braucht eccodes)."""
    import eccodes

    h = eccodes.codes_new_from_message(raw)
    try:
        return {"shortName": eccodes.codes_get(h, "shortName"), "level": eccodes.codes_get(h, "level"),
                "values": eccodes.codes_get_values(h)}
    finally:
        eccodes.codes_release(h)


def split_messages(raw: bytes):
    """Zerlegt eine GRIB2-Datei im Speicher in ihre Meldungen."""
    pos = 0
    while pos + 16 <= len(raw):
        size = message_size(raw[pos:pos + 16])
        if size is None:
            break
        yield raw[pos:pos + size]
        pos += size


def asset_href(session, model: str, var: str, run: str, lead: int) -> str:
    """Datei genau dieses Laufs und dieser Vorhersagestunde (sonst Fehler)."""
    body = {"collections": [f"ch.meteoschweiz.ogd-forecasting-icon-{STAC_MODEL[model]}"],
            "forecast:variable": var, "forecast:perturbed": False, "forecast:horizon": horizon(lead),
            "forecast:reference_datetime": run, "limit": 1}
    r = session.post(f"{API}/search", json=body, headers=HEADERS, timeout=(15, 40))
    r.raise_for_status()
    feats = r.json().get("features") or []
    if not feats or feats[0]["properties"].get("forecast:reference_datetime") != run:
        raise LookupError(f"{model} {var} +{lead} h: Lauf {run} nicht verfügbar")
    return next(iter(feats[0]["assets"].values()))["href"]


def fetch_cells(session, model: str, points) -> list[int]:
    """Nächste Gitterzelle je Stützpunkt aus der festen Gitterdatei des Modells."""
    import numpy as np

    coll = f"ch.meteoschweiz.ogd-forecasting-icon-{STAC_MODEL[model]}"
    r = session.get(f"{API}/collections/{coll}/assets", headers=HEADERS, timeout=(15, 40))
    r.raise_for_status()
    href = next(a["href"] for a in r.json()["assets"] if a["id"].startswith("horizontal"))
    raw = session.get(href, headers=HEADERS, timeout=(15, 300)).content
    fields = {}
    for msg in split_messages(raw):
        m = decode(msg)
        if m["shortName"] in ("tlat", "tlon"):
            fields[m["shortName"]] = np.asarray(m["values"], dtype=np.float64)
    lat, lon = fields["tlat"], fields["tlon"]
    if np.abs(lat).max() < 3.2:  # Bogenmass
        lat, lon = np.degrees(lat), np.degrees(lon)
    return [int(np.argmin((lat - a) ** 2 + ((lon - o) * 0.68) ** 2)) for a, o in points]


def fetch_level(session, href: str, level: int, cells, size: int | None = None):
    """Eine Modellfläche per Teilabruf; geprüft wird, dass es wirklich diese Fläche ist."""
    import numpy as np

    if size is None:
        head = session.get(href, headers={**HEADERS, "Range": "bytes=0-15"}, timeout=(15, 40)).content
        size = message_size(head)
        if size is None:
            raise ValueError("keine GRIB2-Datei")
    a, b = level_range(level, size)
    raw = session.get(href, headers={**HEADERS, "Range": f"bytes={a}-{b}"}, timeout=(15, 120)).content
    if len(raw) != size:
        raise ValueError("Teilabruf unvollständig")
    msg = decode(raw)
    if int(msg["level"]) != level:
        raise ValueError(f"Fläche {msg['level']} statt {level}")
    return np.asarray(msg["values"], dtype=np.float64)[cells], size


def fetch_hour(session, model: str, run: str, lead: int, cells):
    """Schichtmittel (u, v) an den Stützpunkten, gewichtet wie 850/700 hPa."""
    out = []
    for var in ("U", "V"):
        href = asset_href(session, model, var, run, lead)
        hi, size = fetch_level(session, href, LEVEL_HIGH, cells)
        lo, _ = fetch_level(session, href, LEVEL_LOW, cells, size)
        out.append(ai.W850 * lo + (1 - ai.W850) * hi)
    return out[0], out[1]


def load(s3, bucket: str, model: str, run: dict | None, points, hours: list[datetime], max_h: int,
         budget_s: float = 60.0, session=None) -> dict | None:
    """Originalwind des bestätigten Laufs für die gewünschten Stunden (None = keiner)."""
    import json

    if not run or run.get("runStatus") != "confirmed" or not run.get("run"):
        return None
    run_iso = datetime.fromisoformat(run["run"].replace("Z", "+00:00")).astimezone(timezone.utc)
    run_s = run_iso.strftime("%Y-%m-%dT%H:%M:%SZ")
    try:
        old = json.loads(s3.get_object(Bucket=bucket, Key=cache_key(model))["Body"].read())
    except Exception:  # noqa: BLE001
        old = None
    cache = fresh_cache(old, model, run_s, points)
    if session is None:
        import requests

        session = requests.Session()
    wanted = lead_hours(run_iso, hours, max_h)
    added = update(cache, wanted, lambda: fetch_cells(session, model, points),
                   lambda lead, cells: fetch_hour(session, model, run_s, lead, cells), budget_s)
    if added or old is None or old.get("run") != run_s:
        cache["fetchedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        try:
            s3.put_object(Bucket=bucket, Key=cache_key(model), Body=json.dumps(cache, separators=(",", ":")).encode(),
                          ContentType="application/json", CacheControl="no-store")
        except Exception as exc:  # noqa: BLE001
            print(f"ch-winds: Zwischenspeicher nicht geschrieben ({exc!r})", flush=True)
        # Kleines Archiv je Lauf (~15 kB): Grundlage späterer Validierung anderer Wetterlagen.
        try:
            s3.put_object(Bucket=bucket, Key=archive_key(model, run_iso), Body=json.dumps(cache, separators=(",", ":")).encode(),
                          ContentType="application/json", CacheControl="no-store")
            purge_archive(s3, bucket, model, datetime.now(timezone.utc))
        except Exception as exc:  # noqa: BLE001
            print(f"ch-winds: Archiv nicht geschrieben ({exc!r})", flush=True)
    print(f"ch-winds: {model} Lauf {run_s}: {len(cache['hours'])} Stunden ({added} neu)", flush=True)
    return cache
