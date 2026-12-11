"""Model-run identity and segment completeness for the forecast ingest.

Pure helpers (tested in test_model_runs.py) plus one soft-failing metadata
request. A run time is only called *confirmed* when Open-Meteo's own run
metadata stayed unchanged around the download AND the data end at the horizon
that run must have; a time inferred from the data alone is *derived*; anything
else stays *unknown* instead of pretending precision.
"""
from __future__ import annotations

import math
from collections import Counter
from datetime import datetime, timedelta, timezone

META_URL = "https://api.open-meteo.com/data/{model}/static/meta.json"

#: horizon_h = last valid lead time of a complete run, cycle_h = run spacing.
MODELS: dict[str, dict] = {
    "icon-ch1": {"api": "meteoswiss_icon_ch1", "name": "ICON-CH1", "horizon_h": 33, "cycle_h": 3, "native_km": 1.1},
    "icon-ch2": {"api": "meteoswiss_icon_ch2", "name": "ICON-CH2", "horizon_h": 120, "cycle_h": 6, "native_km": 2.1},
    "icon-d2": {"api": "dwd_icon_d2", "name": "ICON-D2", "horizon_h": 48, "cycle_h": 3, "native_km": 2.2},
}

CONFIRMED, DERIVED, UNKNOWN = "confirmed", "derived", "unknown"


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse(value: str | None) -> datetime | None:
    """Open-Meteo times carry no zone suffix (UTC requested); manifests use Z."""
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def quota_block_reason(body: str) -> str | None:
    """Erkennt in einer HTTP-429-Antwort eine Sperre, die Warten nicht löst
    (Tages-/Stunden-/Monatskontingent). Das Minutenlimit liefert None."""
    text = (body or "").lower()
    for word, label in (("daily", "Tageskontingent"), ("hourly", "Stundenkontingent"), ("monthly", "Monatskontingent")):
        if f"{word} api request limit" in text:
            return label
    return None


def fetch_meta(model_id: str, get=None, timeout=(8.0, 15.0), attempts: int = 1, sleep=None) -> dict | None:
    """Official run metadata of one model, or None (soft fail, never raises).

    `attempts` > 1 repeats a failed read after a short pause: one dropped
    connection must not make a finished download look like a run change."""
    import time as _time

    for attempt in range(max(1, attempts)):
        try:
            if get is None:
                import requests

                get = requests.get
            r = get(META_URL.format(model=MODELS[model_id]["api"]), timeout=timeout)
            r.raise_for_status()
            body = r.json()
            init = int(body["last_run_initialisation_time"])
            out = {"init": iso(datetime.fromtimestamp(init, timezone.utc))}
            avail = body.get("last_run_availability_time")
            if isinstance(avail, (int, float)):
                out["availableAt"] = iso(datetime.fromtimestamp(int(avail), timezone.utc))
            return out
        except Exception as exc:  # noqa: BLE001 - metadata is optional
            print(f"model-runs: no run metadata for {model_id} ({exc!r}), "
                  f"attempt {attempt + 1}/{max(1, attempts)}", flush=True)
            if attempt + 1 < attempts:
                (sleep or _time.sleep)(min(20.0, 3.0 * 2 ** attempt))
    return None


def data_confirms_run(model_id: str, meta: dict | None, locs: list, block: str, min_agree: float = 0.99) -> bool:
    """True when the downloaded values themselves prove they belong to the run
    named by `meta`: at least `min_agree` of the points end exactly at
    init + horizon. A newer run would carry values beyond that step in every
    block fetched after the change, so the share could not be reached."""
    init = parse((meta or {}).get("init"))
    if init is None:
        return False
    last, agree = last_valid(locs, block)
    return (last is not None and agree >= min_agree
            and parse(last) == init + timedelta(hours=MODELS[model_id]["horizon_h"]))


def run_key(meta: dict | None) -> str | None:
    """Compact, file-name-safe run id (e.g. 20261209T00) or None."""
    dt = parse((meta or {}).get("init"))
    return dt.strftime("%Y%m%dT%H") if dt else None


def time_window(model_id: str, meta: dict | None) -> tuple[str, str] | None:
    """Absolute request window of a run, so every shard gets the same time axis
    no matter when it is fetched (relative windows drift by one slot)."""
    init = parse((meta or {}).get("init"))
    if init is None:
        return None
    start = init - timedelta(hours=12)
    end = init + timedelta(hours=MODELS[model_id]["horizon_h"] + 1)
    fmt = "%Y-%m-%dT%H:%M"
    return start.strftime(fmt), end.strftime(fmt)


def with_window(params: dict, model_id: str, meta: dict | None) -> dict:
    """Replaces relative past/forecast counts by the run's absolute window."""
    win = time_window(model_id, meta)
    out = dict(params)
    if win is None:
        return out
    if "minutely_15" in out:
        out.pop("past_minutely_15", None)
        out.pop("forecast_minutely_15", None)
        out["start_minutely_15"], out["end_minutely_15"] = win
    if "hourly" in out:
        out.pop("past_hours", None)
        out.pop("forecast_hours", None)
        out["start_hour"], out["end_hour"] = win
    return out


def capped_end(last_valid_iso: str | None, now: datetime, max_hours: float) -> str | None:
    """End of the published forecast images: the run's last valid step, but at
    most the last full hour within `max_hours` from now. The download itself
    keeps the run's full window, because the run identity is proven by the data
    ending at init + horizon. `max_hours` <= 0 switches the cap off."""
    last = parse(last_valid_iso)
    if last is None:
        return None
    if max_hours <= 0:
        return iso(last)
    cap = (now.astimezone(timezone.utc) + timedelta(hours=max_hours)).replace(minute=0, second=0, microsecond=0)
    return iso(min(last, cap))


def settled_meta(model_id: str, meta: dict | None, now: datetime, settle_min: float) -> dict | None:
    """Run to pin for a workflow run. Open-Meteo announces a new run in its
    metadata a few minutes before every server answers with that run's data;
    shards fetched in that gap got mixed runs and nothing was published. A run
    announced less than `settle_min` minutes ago is therefore held back and the
    previous run (one cycle earlier, already in the shard caches) stays pinned.
    Without an announcement time, or with `settle_min` <= 0, `meta` is returned
    unchanged."""
    init = parse((meta or {}).get("init"))
    avail = parse((meta or {}).get("availableAt"))
    if init is None or avail is None or settle_min <= 0:
        return meta
    age_min = (now.astimezone(timezone.utc) - avail).total_seconds() / 60.0
    if age_min >= settle_min:
        return meta
    return {"init": iso(init - timedelta(hours=MODELS[model_id]["cycle_h"])), "heldBack": iso(init)}


def axis_signature(locs: list, block: str) -> tuple | None:
    """(first, last, count) of the first usable time axis in `locs`."""
    for loc in locs:
        times = ((loc or {}).get(block) or {}).get("time") if isinstance(loc, dict) else None
        if times:
            return (times[0], times[-1], len(times))
    return None


def last_valid(locs: list, block: str, variable: str = "precipitation") -> tuple[str | None, float]:
    """Last time step carrying a value, by majority of the points, and the share
    of usable points that agree on it (1.0 = every point ends at the same step)."""
    ends: Counter = Counter()
    for loc in locs:
        b = (loc or {}).get(block) if isinstance(loc, dict) else None
        if not b:
            continue
        times, vals = b.get("time") or [], b.get(variable) or []
        n = min(len(times), len(vals))
        end = None
        for i in range(n - 1, -1, -1):
            if vals[i] is not None:
                end = times[i]
                break
        ends[end] += 1
    total = sum(ends.values())
    if not total:
        return None, 0.0
    value, count = ends.most_common(1)[0]
    dt = parse(value)
    return (iso(dt) if dt else None), count / total


def resolve_run(model_id: str, before: dict | None, after: dict | None, last: str | None) -> dict:
    """Run identity with an honest status.

    confirmed: metadata identical before and after the download and (when the
               data end is known) the data end exactly at init + horizon.
    derived:   no usable metadata, or it disagrees with the data; init inferred
               from the data end and only accepted on a real run hour.
    unknown:   nothing reliable; init stays None.
    """
    cfg = MODELS[model_id]
    last_dt = parse(last)
    out: dict = {"model": model_id, "name": cfg["name"], "run": None, "runStatus": UNKNOWN,
                 "lastValid": iso(last_dt) if last_dt else None}
    b, a = parse((before or {}).get("init")), parse((after or {}).get("init"))
    if b and a and b != a:
        out["changedDuringFetch"] = True
        return out
    meta_init = b or a
    if meta_init and b and a and (last_dt is None or last_dt == meta_init + timedelta(hours=cfg["horizon_h"])):
        out.update(run=iso(meta_init), runStatus=CONFIRMED)
        avail = (after or before or {}).get("availableAt")
        if avail:
            out["availableAt"] = avail
        return out
    if last_dt is not None:
        guess = last_dt - timedelta(hours=cfg["horizon_h"])
        if guess.minute == 0 and guess.hour % cfg["cycle_h"] == 0:
            out.update(run=iso(guess), runStatus=DERIVED)
            if meta_init and guess != meta_init:
                out["metadataRun"] = iso(meta_init)
    return out


def combine_shards(model_id: str, shards: list[dict], block: str, min_agree: float = 0.99) -> dict:
    """One run identity for all shards of a segment, or ValueError on drift.

    Every shard must carry the same time axis, end at the same valid step and
    (where metadata exists) name the same unchanged run."""
    axes, lasts, inits = set(), set(), set()
    avail = None
    for s in shards:
        data = [d for d in (s.get("data") or []) if isinstance(d, dict) and not d.get("__missing__")]
        sig = axis_signature(data, block)
        if sig is None:
            raise ValueError(f"{model_id}: shard {s.get('shard')} has no time axis")
        axes.add(sig)
        last, agree = last_valid(data, block)
        if last is None or agree < min_agree:
            raise ValueError(f"{model_id}: shard {s.get('shard')} ends inconsistently ({agree:.1%} agree on {last})")
        lasts.add(last)
        meta = s.get("meta") or {}
        b, a = meta.get("before"), meta.get("after")
        if (b or a) and (not b or not a or b.get("init") != a.get("init")):
            raise ValueError(f"{model_id}: shard {s.get('shard')} was fetched across a model-run change")
        if b:
            inits.add(b["init"])
            avail = b.get("availableAt") or avail
    if len(axes) != 1:
        raise ValueError(f"{model_id}: shards carry different time axes {sorted(axes)}")
    if len(lasts) != 1:
        raise ValueError(f"{model_id}: shards end at different steps {sorted(lasts)} — mixed model runs")
    if len(inits) > 1:
        raise ValueError(f"{model_id}: shards name different model runs {sorted(inits)}")
    meta = {"init": next(iter(inits)), **({"availableAt": avail} if avail else {})} if inits else None
    return resolve_run(model_id, meta, meta, next(iter(lasts)))


def native_grid_shape(bbox: dict, km: float) -> tuple[int, int]:
    """Points per axis so the spacing matches `km` on the ground: a degree of
    longitude shrinks with cos(latitude), a degree of latitude does not."""
    lat_km = (bbox["max_lat"] - bbox["min_lat"]) * 111.2
    mid = math.radians((bbox["max_lat"] + bbox["min_lat"]) / 2)
    lon_km = (bbox["max_lon"] - bbox["min_lon"]) * 111.32 * math.cos(mid)
    return math.ceil(lat_km / km) + 1, math.ceil(lon_km / km) + 1


def grid_spacing_km(bbox: dict, n_lat: int, n_lon: int) -> tuple[float, float]:
    lat_km = (bbox["max_lat"] - bbox["min_lat"]) * 111.2 / max(1, n_lat - 1)
    mid = math.radians((bbox["max_lat"] + bbox["min_lat"]) / 2)
    lon_km = (bbox["max_lon"] - bbox["min_lon"]) * 111.32 * math.cos(mid) / max(1, n_lon - 1)
    return round(lat_km, 2), round(lon_km, 2)
