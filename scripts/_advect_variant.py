"""Testbildfolge für «Natürlich – Hybrid Test» und «Natürlich – Advektion Test»
(EXPERIMENTELL, nicht Standard).

Baut zusätzlich zur unveränderten Prognose eine zweite, getrennte Bildfolge
für ICON-CH1: jede Originalstunde ohne künstliche Randkörnung sowie drei
berechnete Zwischenbilder (+15/+30/+45 min). Wo der Höhenwind die
Stundenentwicklung belegt, stammen sie aus der beidseitigen Verlagerung
(`_advect_interp`, Methode «advected»); sonst werden nur die Regenmengen am
festen Ort zeitlich interpoliert (Methode «scalar») – nie Farben oder
Deckkraft. Eigener Pfad, eigenes Manifest; die produktiven Prognosebilder,
Messradar und Nowcast werden nie berührt.

Regeln:
- Originalstunden bleiben die unveränderten Modellfelder (nur ohne Körnung).
- Zwischenbilder sind berechnete Zustände, nie originale ICON-Viertelstunden.
- Keine erzwungene Bewegung: ohne belegte Verlagerung ändert sich nur die
  Menge am Ort. Kein Optical Flow, keine Überblendung fertiger Bilder.
- Die Phase wird nicht verschoben: Schneeanteil, Temperatur, Taupunkt und
  Glatteis werden am festen Ort zeitlich interpoliert.
- Nie über einen Modellwechsel hinweg, nur innerhalb eines Modelllaufs.
- Alles hier ist soft-fail: ein Fehler lässt die normale Prognose unberührt.
"""
from __future__ import annotations

import hashlib
import json
import time
from datetime import datetime, timedelta, timezone

import numpy as np

import _advect_interp as ai

VERSION = "hybrid-test-v2"
PREFIX = "radar/forecast-advect/"
MANIFEST_KEY = "radar/forecast-advect.json"
#: Versuchsfolge mit räumlich adaptiver Verlagerung (nur separat wählbar, nie Standard).
LOCAL_MANIFEST_KEY = "radar/forecast-advect-local.json"
WINDS_KEY = "radar/forecast-advect-winds.json"
TAUS = (0.25, 0.5, 0.75)
WIND_ROWS, WIND_COLS = 5, 8
WINDS_MAX_AGE_S = 3600
#: Näher als so viele Stunden hängen die Bilder von Messung und Uhrzeit ab.
REUSE_AFTER_H = 9
NOTE = "Berechnete (interpolierte) Zwischenzustände, keine originalen ICON-Viertelstundenprognosen; Verlagerung nur nach Höhenwind (ICON-CH1 desselben Laufs, ersatzweise ICON-D2)"
#: Namen der Windquellen in der Reihenfolge ihrer Verwendung.
WIND_NATIVE, WIND_D2 = "icon-ch1", "icon-d2"
WIND_FIELDS = "wind_speed_850hPa,wind_direction_850hPa,wind_speed_700hPa,wind_direction_700hPa"

#: Vom Prognose-Import gefüllte Originalstunden (nur volle Stunden).
CAPTURE: list[dict] = []


def capture(**frame) -> None:
    """Merkt sich die Eingaben einer gerenderten Originalstunde."""
    if frame["t"].minute == 0:
        CAPTURE.append(frame)


def iso(t: datetime) -> str:
    return t.strftime("%Y-%m-%dT%H:%M:00Z")


def wind_points(bbox: dict) -> list[tuple[float, float]]:
    """Stützpunkte des Höhenwindes, Zeile 0 = Norden."""
    lats = np.linspace(bbox["max_lat"], bbox["min_lat"], WIND_ROWS)
    lons = np.linspace(bbox["min_lon"], bbox["max_lon"], WIND_COLS)
    return [(round(float(la), 3), round(float(lo), 3)) for la in lats for lo in lons]


def wind_params(bbox: dict) -> dict:
    pts = wind_points(bbox)
    return {
        "latitude": ",".join(str(p[0]) for p in pts),
        "longitude": ",".join(str(p[1]) for p in pts),
        "hourly": WIND_FIELDS, "models": "icon_d2", "forecast_days": 3,
        "timezone": "UTC", "wind_speed_unit": "ms",
    }


def parse_winds(locs) -> dict | None:
    """Open-Meteo-Antwort → Schichtmittel 850/700 hPa je Stunde und Stützpunkt."""
    if not isinstance(locs, list) or len(locs) != WIND_ROWS * WIND_COLS:
        return None
    times = ((locs[0] or {}).get("hourly") or {}).get("time") or []
    if not times:
        return None

    def arr(name):
        rows = []
        for loc in locs:
            vals = ((loc or {}).get("hourly") or {}).get(name) or []
            rows.append([np.nan if v is None else float(v) for v in (list(vals) + [None] * len(times))[:len(times)]])
        return np.asarray(rows, dtype=np.float64).T.reshape(len(times), WIND_ROWS, WIND_COLS)

    u8, v8 = ai.wind_uv(arr("wind_speed_850hPa"), arr("wind_direction_850hPa"))
    u7, v7 = ai.wind_uv(arr("wind_speed_700hPa"), arr("wind_direction_700hPa"))
    u, v = ai.layer_mean(u8, v8, u7, v7)

    def clean(a):
        return [[[None if not np.isfinite(x) else round(float(x), 2) for x in row] for row in t] for t in a]

    return {"times": [str(t)[:13] for t in times], "u": clean(u), "v": clean(v)}


def displacement(winds: dict | None, t: datetime, shape, bbox: dict):
    """Verlagerung in Pixeln für die Stunde t → t+1 (Mittel der beiden Windstunden) oder None."""
    if not winds:
        return None
    idx = {k: i for i, k in enumerate(winds.get("times") or [])}
    keys = [(t + timedelta(hours=h)).strftime("%Y-%m-%dT%H") for h in (0, 1)]
    if any(k not in idx for k in keys):
        return None
    try:
        u = np.mean([np.asarray(winds["u"][idx[k]], dtype=np.float64) for k in keys], axis=0)
        v = np.mean([np.asarray(winds["v"][idx[k]], dtype=np.float64) for k in keys], axis=0)
    except (TypeError, ValueError):
        return None
    return ai.displacement_px(u, v, shape, bbox)


def wind_sources(winds) -> list[tuple[str, dict]]:
    """Windquellen in Rangfolge; ein einzelnes Windfeld gilt als ICON-D2."""
    if winds is None:
        return []
    if isinstance(winds, list):
        return [(name, w) for name, w in winds if w]
    return [(WIND_D2, winds)]


def displacement_from(winds, t: datetime, shape, bbox: dict):
    """(Quelle, Verlagerung) der ersten Windquelle, die diese Stunde vollständig abdeckt."""
    for name, w in wind_sources(winds):
        d = displacement(w, t, shape, bbox)
        if d is not None:
            return name, d
    return None, None


def _grid(frame: dict, name: str):
    return np.asarray(frame[name], dtype=np.float64).reshape(frame["n_lat"], frame["n_lon"])


def _mix(a, b, tau: float):
    """Zeitlich am festen Ort; fehlt ein Wert, zählt der andere."""
    return np.where(np.isfinite(a) & np.isfinite(b), (1 - tau) * a + tau * b, np.where(np.isfinite(a), a, b))


def mid_frame(a: dict, b: dict, tau: float, p_mid) -> dict:
    """Eingaben eines Zwischenbildes: verlagerte Menge, Phase ortsfest interpoliert."""
    p0, p1 = _grid(a, "grid"), _grid(b, "grid")
    s0, s1 = _grid(a, "snow"), _grid(b, "snow")
    r0 = np.where(p0 > 0.02, s0 / np.maximum(p0, 0.02), np.nan)
    r1 = np.where(p1 > 0.02, s1 / np.maximum(p1, 0.02), np.nan)
    ratio = np.nan_to_num(_mix(r0, r1, tau))
    p = np.asarray(p_mid, dtype=np.float64)
    out = {**a, "t": a["t"] + (b["t"] - a["t"]) * tau, "grid": p.astype(np.float32),
           "snow": (ratio * p).reshape(-1).tolist()}
    for name in ("temp", "raw_temp", "dew", "fzra"):
        out[name] = _mix(_grid(a, name), _grid(b, name), tau).reshape(-1).tolist()
    return out


def scalar_frames(a: dict, b: dict) -> list[dict]:
    """Zwischenbilder ohne Verlagerung: nur die Menge geht am festen Ort über."""
    p0, p1 = _grid(a, "grid"), _grid(b, "grid")
    return [mid_frame(a, b, tau, np.clip((1 - tau) * np.nan_to_num(p0) + tau * np.nan_to_num(p1), 0.0, None))
            for tau in TAUS]


def pair_frames(a: dict, b: dict, winds, bbox: dict):
    """(Zwischenbilder, Stundeninfo) für die Originalstunden a → b.

    Stundeninfo `mode`: «advected» (Verlagerung belegt), «scalar» (nur Menge am
    Ort) oder «fallback» (keine Zwischenbilder: Modellwechsel)."""
    info = {"t": iso(a["t"]), "mode": "fallback"}
    if a["source"] != b["source"] or b["t"] - a["t"] != timedelta(hours=1):
        return [], {**info, "why": "model-change"}
    # Advektion in Bildlage (Zeile 0 = Norden); die Eingaben sind lat-aufsteigend.
    p0, p1 = np.flipud(_grid(a, "grid")), np.flipud(_grid(b, "grid"))
    wind, disp = displacement_from(winds, a["t"], p0.shape, bbox)
    if disp is None:
        return scalar_frames(a, b), {**info, "mode": "scalar", "why": "no-wind", "wind": None}
    motion = ai.fit_motion(p0, p1, disp[0], disp[1])
    if motion is None:
        return scalar_frames(a, b), {**info, "mode": "scalar", "why": "not-explained", "wind": wind}
    cap = max(float(p0.max()), float(p1.max())) + 1e-6
    frames = []
    for tau in TAUS:
        p = np.clip(ai.interpolate(p0, p1, disp[0], disp[1], motion, tau), 0.0, cap)
        frames.append(mid_frame(a, b, tau, np.flipud(p)))
    wet = (p0 >= ai.WET_MMH) | (p1 >= ai.WET_MMH)
    return frames, {"t": iso(a["t"]), "mode": "advected", "wind": wind, "alpha": motion["alpha"],
                    "skill": round(motion["skill"], 3),
                    "moving": round(float(motion["weight"][wet].mean()), 3) if wet.any() else 0.0}


def png_key(t: datetime, png: bytes) -> str:
    return f"{PREFIX}{t.strftime('%Y%m%dT%H%M')}-{hashlib.sha256(png).hexdigest()[:20]}.png"


def _reusable(prev: dict | None, run: dict | None) -> dict:
    """Stunde → (Bilder, Stundeninfo) aus dem letzten Manifest desselben bestätigten Laufs."""
    if not prev or not run or prev.get("version") != VERSION:
        return {}
    if run.get("runStatus") != "confirmed" or prev.get("run") != run.get("run") or prev.get("runStatus") != "confirmed":
        return {}
    hours = {h.get("t"): h for h in prev.get("hours") or []}
    out: dict = {}
    for f in prev.get("frames") or []:
        out.setdefault(f.get("hour"), {"frames": [], "info": hours.get(f.get("hour"))})["frames"].append(f)
    return {k: v for k, v in out.items() if v["info"] is not None}


def build(frames: list[dict], winds, bbox: dict, render, put, public_url: str,
          now: datetime, run: dict | None = None, prev: dict | None = None,
          budget_s: float = 150.0, clock=time.monotonic) -> dict | None:
    """Rendert die Testbildfolge und gibt das Manifest zurück (None = nichts Brauchbares).

    `render(frame) -> PNG-Bytes`, `put(key, png)`. Bricht das Zeitbudget ab,
    endet die Folge früher; dahinter gilt in der App die normale Stundenfolge."""
    seq = sorted((f for f in frames if f["source"] == "icon-ch1"), key=lambda f: f["t"])
    # Nur der lückenlose Anfang zählt.
    for i in range(1, len(seq)):
        if seq[i]["t"] - seq[i - 1]["t"] != timedelta(hours=1):
            seq = seq[:i]
            break
    if len(seq) < 2:
        return None
    reuse = _reusable(prev, run)
    base = public_url.rstrip("/")
    started = clock()
    out_frames: list[dict] = []
    hours: list[dict] = []
    rendered = reused = 0

    def emit(frame: dict, kind: str, hour: str, method: str | None = None) -> None:
        nonlocal rendered
        png = render(frame)
        key = png_key(frame["t"], png)
        put(key, png)
        rendered += 1
        entry = {"t": iso(frame["t"]), "url": f"{base}/{key}", "kind": kind, "hour": hour}
        if method:
            entry["method"] = method
        out_frames.append(entry)

    for i, a in enumerate(seq):
        hour = iso(a["t"])
        last = i == len(seq) - 1
        old = reuse.get(hour)
        # Übernommen wird nur, was mit der jetzt besten Windquelle berechnet wurde.
        shape = (a["n_lat"], a["n_lon"])
        same_wind = bool(old) and (last or old["info"].get("wind") == displacement_from(winds, a["t"], shape, bbox)[0])
        if old and same_wind and a["t"] > now + timedelta(hours=REUSE_AFTER_H) and (last or old["info"].get("mode") != "last"):
            out_frames.extend(old["frames"])
            hours.append(old["info"])
            reused += len(old["frames"])
            continue
        # Zeitbudget erschöpft: nur noch Übernahmen; die App zeigt für die
        # fehlenden Stunden die normale Stundenfolge.
        if clock() - started > budget_s:
            continue
        emit(a, "original", hour)
        if last:
            hours.append({"t": hour, "mode": "last"})
            break
        mids, info = pair_frames(a, seq[i + 1], winds, bbox)
        for m in mids:
            emit(m, "computed", hour, info["mode"])
        hours.append(info)
    if len(hours) < 2:
        return None
    return {
        "version": VERSION, "experimental": True, "note": NOTE,
        "generatedAt": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "run": (run or {}).get("run"), "runStatus": (run or {}).get("runStatus"),
        "model": "icon-ch1",
        "windSource": sorted({h["wind"] for h in hours if h.get("wind")}) or None,
        "windLevels": {WIND_NATIVE: "Modellflächen 52/62 (~690/790 hPa), gleicher Modelllauf", WIND_D2: "850/700 hPa"},
        "stats": {"rendered": rendered, "reused": reused,
                  "advected": sum(1 for h in hours if h.get("mode") == "advected"),
                  "nativeWind": sum(1 for h in hours if h.get("wind") == WIND_NATIVE),
                  "scalar": sum(1 for h in hours if h.get("mode") == "scalar"),
                  "fallback": sum(1 for h in hours if h.get("mode") == "fallback")},
        "hours": hours,
        "frames": sorted(out_frames, key=lambda f: f["t"]),
    }


def _hour_base(frames: list[dict]) -> str:
    """Kennung der Standardbilder einer Stunde (für die Wiederverwendung der Versuchsbilder)."""
    return hashlib.sha256("|".join(sorted(f["url"] for f in frames)).encode()).hexdigest()[:16]


def build_local(std: dict, frames: list[dict], winds, bbox: dict, render, put, public_url: str,
                prev: dict | None = None, budget_s: float = 60.0, clock=time.monotonic) -> dict:
    """Versuchsfolge «räumlich adaptiv»: gleiche Bilder wie die Standardfolge, nur
    Stunden mit ortsfester Menge werden – wo `_advect_local` eine Verlagerung in
    einem Teilgebiet belegt – durch örtlich verlagerte Zwischenbilder ersetzt.

    Originalstunden und bereits verlagerte Stunden bleiben unverändert; ohne
    Beleg bleibt die Menge am Ort. Nie Standard ohne Freigabe des Nutzers."""
    import _advect_local as al

    by_t = {iso(f["t"]): f for f in frames if f["source"] == "icon-ch1"}
    std_frames: dict[str, list[dict]] = {}
    for f in std["frames"]:
        std_frames.setdefault(f["hour"], []).append(f)
    old_ok = bool(prev) and prev.get("run") == std.get("run") and prev.get("version") == std["version"] + "-local"
    old_hours = {h["t"]: h for h in (prev.get("hours") or [])} if old_ok else {}
    old_frames: dict[str, list[dict]] = {}
    if old_ok:
        for f in prev.get("frames") or []:
            old_frames.setdefault(f["hour"], []).append(f)
    base_url = public_url.rstrip("/")
    started = clock()
    out_frames: list[dict] = []
    hours: list[dict] = []
    rendered = 0
    for info in std["hours"]:
        hour = info["t"]
        mine = std_frames.get(hour, [])
        base = _hour_base(mine)
        a = by_t.get(hour)
        b = by_t.get(iso(a["t"] + timedelta(hours=1))) if a else None
        if info.get("mode") != "scalar" or not info.get("wind") or a is None or b is None:
            out_frames.extend(mine)
            hours.append(info)
            continue
        old = old_hours.get(hour)
        if old and old.get("base") == base and old.get("wind") == info.get("wind"):
            out_frames.extend(old_frames.get(hour, mine))
            hours.append(old)
            continue
        if clock() - started > budget_s:
            out_frames.extend(mine)
            hours.append({**info, "why": "budget"})
            continue
        p0, p1 = np.flipud(_grid(a, "grid")), np.flipud(_grid(b, "grid"))
        _, disp = displacement_from(winds, a["t"], p0.shape, bbox)
        motion = al.fit_motion_local(p0, p1, disp[0], disp[1]) if disp is not None else None
        if motion is None:
            out_frames.extend(mine)
            hours.append({**info, "base": base})
            continue
        cap = max(float(p0.max()), float(p1.max())) + 1e-6
        out_frames.extend(f for f in mine if f["kind"] == "original")
        for tau in TAUS:
            p = np.clip(ai.interpolate(p0, p1, disp[0], disp[1], motion, tau), 0.0, cap)
            frame = mid_frame(a, b, tau, np.flipud(p))
            png = render(frame)
            key = png_key(frame["t"], png)
            put(key, png)
            rendered += 1
            out_frames.append({"t": iso(frame["t"]), "url": f"{base_url}/{key}", "kind": "computed",
                               "hour": hour, "method": "advected"})
        hours.append({"t": hour, "mode": "advected", "scope": "local", "wind": info.get("wind"), "base": base,
                      "skill": round(motion["skill"], 3), "moving": round(motion["moving"], 3),
                      "speed": round(motion["speed"], 2)})
    return {**std, "version": std["version"] + "-local", "variant": "local",
            "note": NOTE + "; Versuch: Verlagerung auch in Teilgebieten",
            "stats": {**std["stats"], "rendered": rendered,
                      "advected": sum(1 for h in hours if h.get("mode") == "advected"),
                      "advectedLocal": sum(1 for h in hours if h.get("scope") == "local"),
                      "scalar": sum(1 for h in hours if h.get("mode") == "scalar")},
            "hours": hours, "frames": sorted(out_frames, key=lambda f: f["t"])}


def load_winds(s3, bucket: str, bbox: dict, now: datetime, http_get) -> dict | None:
    """Höhenwind aus dem Zwischenspeicher (≤ 1 h alt), sonst ein einzelner Abruf."""
    cached = None
    try:
        cached = json.loads(s3.get_object(Bucket=bucket, Key=WINDS_KEY)["Body"].read())
        age = (now - datetime.fromisoformat(cached["fetchedAt"].replace("Z", "+00:00"))).total_seconds()
        if 0 <= age <= WINDS_MAX_AGE_S and cached.get("times"):
            return cached
    except Exception:
        cached = None
    try:
        winds = parse_winds(http_get(wind_params(bbox)))
    except Exception as exc:
        print(f"advect-test: Höhenwind nicht abrufbar ({exc!r})")
        winds = None
    if winds is None:
        return cached if cached and cached.get("times") else None
    winds["fetchedAt"] = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    s3.put_object(Bucket=bucket, Key=WINDS_KEY, Body=json.dumps(winds, separators=(",", ":")).encode(),
                  ContentType="application/json", CacheControl="no-store")
    return winds


def purge(s3, bucket: str, manifests: list[dict | None], now: datetime) -> int:
    """Entfernt nur alte, von keinem der Manifeste genutzte Testbilder."""
    keep = {f["url"].split("/" + PREFIX, 1)[-1] for m in manifests if m for f in m.get("frames") or []}
    cutoff = now - timedelta(hours=6)
    n = 0
    for page in s3.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=PREFIX):
        for obj in page.get("Contents", []) or []:
            mod = obj.get("LastModified")
            if obj["Key"].removeprefix(PREFIX) in keep or mod is None or mod >= cutoff:
                continue
            s3.delete_object(Bucket=bucket, Key=obj["Key"])
            n += 1
    return n


def native_winds(s3, bucket: str, bbox: dict, run: dict | None, budget_s: float) -> dict | None:
    """Höhenwind aus ICON-CH1 selbst – nur vom bestätigten Lauf der erfassten Bilder (soft-fail)."""
    try:
        import _ch_winds as cw

        hours = sorted({f["t"] + timedelta(hours=h) for f in CAPTURE if f["source"] == "icon-ch1" for h in (0, 1)})
        cache = cw.load(s3, bucket, "icon-ch1", run, wind_points(bbox), hours, 33, budget_s)
        return cw.as_winds(cache, WIND_ROWS, WIND_COLS)
    except Exception as exc:  # noqa: BLE001 - Originalwind ist optional
        print(f"advect-test: Originalwind ICON-CH1 nicht verfügbar ({exc!r})")
        return None


def publish(s3, bucket: str, public_url: str, bbox: dict, render, run: dict | None, http_get,
            budget_s: float = 150.0, now: datetime | None = None, wind_mode: str = "native",
            wind_budget_s: float = 60.0, local_budget_s: float = 60.0) -> dict | None:
    """Ganzer Ablauf; der Aufrufer fängt jede Ausnahme ab (soft-fail)."""
    now = now or datetime.now(timezone.utc)
    if len(CAPTURE) < 2:
        print("advect-test: keine Originalstunden erfasst — übersprungen")
        return None
    try:
        prev = json.loads(s3.get_object(Bucket=bucket, Key=MANIFEST_KEY)["Body"].read())
    except Exception:
        prev = None
    # Rangfolge: Wind desselben ICON-CH1-Laufs, sonst ICON-D2, sonst nur Menge am Ort.
    winds = []
    if wind_mode == "native":
        nat = native_winds(s3, bucket, bbox, run, wind_budget_s)
        if nat:
            winds.append((WIND_NATIVE, nat))
    d2 = load_winds(s3, bucket, bbox, now, http_get)
    if d2:
        winds.append((WIND_D2, d2))

    def put(key: str, png: bytes) -> None:
        s3.put_object(Bucket=bucket, Key=key, Body=png, ContentType="image/png",
                      CacheControl="public, max-age=31536000, immutable")

    manifest = build(CAPTURE, winds, bbox, render, put, public_url, now, run, prev, budget_s)
    if manifest is None:
        print("advect-test: keine Bildfolge — altes Testmanifest bleibt")
        return None
    s3.put_object(Bucket=bucket, Key=MANIFEST_KEY, Body=json.dumps(manifest, separators=(",", ":")).encode(),
                  ContentType="application/json", CacheControl="public, max-age=30")
    print(f"advect-test: {len(manifest['frames'])} Bilder, {manifest['stats']}")
    # Versuchsfolge «räumlich adaptiv»: getrennt, soft-fail, eigenes Manifest.
    local = prev_local = None
    try:
        try:
            prev_local = json.loads(s3.get_object(Bucket=bucket, Key=LOCAL_MANIFEST_KEY)["Body"].read())
        except Exception:
            prev_local = None
        local = build_local(manifest, CAPTURE, winds, bbox, render, put, public_url, prev_local, local_budget_s)
        s3.put_object(Bucket=bucket, Key=LOCAL_MANIFEST_KEY, Body=json.dumps(local, separators=(",", ":")).encode(),
                      ContentType="application/json", CacheControl="public, max-age=30")
        print(f"advect-test: Versuch adaptiv {local['stats']}")
    except Exception as exc:  # noqa: BLE001 - Versuch ist optional
        print(f"advect-test: Versuch adaptiv übersprungen ({exc!r})")
        local = None
    try:
        print(f"advect-test: {purge(s3, bucket, [manifest, prev, local, prev_local], now)} alte Bilder entfernt")
    except Exception as exc:
        print(f"advect-test: Aufräumen verschoben ({exc!r})")
    return manifest
