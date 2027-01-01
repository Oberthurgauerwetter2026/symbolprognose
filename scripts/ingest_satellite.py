"""Satellitenbilder von EUMETView einmal zentral holen und in R2 ablegen.

Die Satellitenkarte fragte bisher bei jedem Öffnen Dutzende Kacheln direkt bei
EUMETSAT an; deren Antwortzeiten schwanken stark. Dieses Skript holt je
Zeitschritt nur das noch fehlende Bild (ein Bild je Ausschnitt statt Kacheln),
speichert es als WebP und veröffentlicht `satellite/manifest.json`.

Läuft parallel zum Radar-Import (alle 5 Minuten) und darf ihn nie scheitern
lassen. Neuste Zeitschritte zuerst; das Manifest wird laufend geschrieben, damit
auch ein abgebrochener Lauf nutzbar bleibt.

Ohne R2-Zugang kann mit SAT_OUT_DIR in einen Ordner geschrieben werden (Test).
"""

from __future__ import annotations

import hashlib
import io
import json
import math
import os
import re
import sys
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

WMS_URL = "https://view.eumetsat.int/geoserver/wms"
EARTH = 20037508.342789244
WINDOW_MINUTES = 180
KEEP_HOURS = 8
MANIFEST_KEY = "satellite/manifest.json"
PREFIX = "satellite/"

# bounds = (West, Süd, Ost, Nord); zoom/scale bestimmen die Bildgrösse.
# «wide» reicht für grosse Bildschirme (Karte bis 1800×1400), «compact» ist die leichtere Handy-Fassung.
_SWISS = {
    "wide": {"bounds": (-2.0, 41.0, 19.0, 52.0), "zoom": 7, "scale": 1.0},
    "compact": {"bounds": (3.0, 42.0, 13.5, 51.0), "zoom": 7, "scale": 1.0},
}
_EUROPE = {
    "wide": {"bounds": (-70.0, -4.0, 90.0, 76.0), "zoom": 4, "scale": 1.2},
    "compact": {"bounds": (-20.0, 22.0, 40.0, 69.0), "zoom": 4, "scale": 1.5},
}
# Takt, Verzögerung und Layer wie in src/lib/satellite.functions.ts.
REGIONS = {
    "alpen-ch": {
        "layers": ("mtg_fd:rgb_geocolour", "mtg_fd:rgb_truecolour"),
        "step": 10, "latency": 30, "variants": _SWISS,
    },
    "europa-geocolour": {
        "layers": ("mtg_fd:rgb_geocolour", "mtg_fd:rgb_truecolour"),
        "step": 15, "latency": 35, "variants": _EUROPE,
    },
    "europa-ir": {
        "layers": ("mtg_fd:ir105_hrfi", "mtg_fd:mtg_fd_ir105_hrfi_grayscale"),
        "step": 20, "latency": 35, "variants": _EUROPE,
    },
}


def frame_times(now: datetime, step: int, latency: int) -> list[datetime]:
    """Zeitachse wie `buildFrames` in der App, älteste zuerst."""
    seconds = step * 60
    latest_ts = int((now - timedelta(minutes=latency)).timestamp()) // seconds * seconds
    latest = datetime.fromtimestamp(latest_ts, tz=timezone.utc)
    return [latest - timedelta(minutes=step * i) for i in range(WINDOW_MINUTES // step - 1, -1, -1)]


def iso(t: datetime) -> str:
    return t.strftime("%Y-%m-%dT%H:%M:00.000Z")


def frame_key(region: str, variant: str, t: datetime) -> str:
    return f"{PREFIX}{region}/{variant}/{t.strftime('%Y%m%dT%H%MZ')}.webp"


def mercator_bbox(bounds: tuple[float, float, float, float]) -> tuple[float, float, float, float]:
    west, south, east, north = bounds

    def y(lat: float) -> float:
        return EARTH * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) / math.pi

    return west / 180 * EARTH, y(south), east / 180 * EARTH, y(north)


def image_size(bounds: tuple[float, float, float, float], zoom: int, scale: float) -> tuple[int, int]:
    x0, y0, x1, y1 = mercator_bbox(bounds)
    per_metre = 256 * 2**zoom * scale / (2 * EARTH)
    return round((x1 - x0) * per_metre), round((y1 - y0) * per_metre)


def wms_url(layer: str, variant: dict, t: datetime) -> str:
    width, height = image_size(variant["bounds"], variant["zoom"], variant["scale"])
    query = {
        "service": "WMS", "request": "GetMap", "version": "1.3.0", "layers": layer, "styles": "",
        "format": "image/jpeg", "crs": "EPSG:3857", "width": width, "height": height,
        "bbox": ",".join(f"{v:.2f}" for v in mercator_bbox(variant["bounds"])),
        "time": iso(t), "format_options": "antialias:full;interpolation:bicubic",
    }
    return f"{WMS_URL}?{urllib.parse.urlencode(query)}"


def to_webp(jpeg: bytes) -> bytes | None:
    """WebP-Bild; `None`, wenn die Antwort leer (einfarbig) ist."""
    from PIL import Image, ImageStat

    image = Image.open(io.BytesIO(jpeg)).convert("RGB")
    if ImageStat.Stat(image.convert("L")).stddev[0] < 2.0:
        return None
    out = io.BytesIO()
    image.save(out, "WEBP", quality=72, method=4)
    return out.getvalue()


def fetch_wms(url: str) -> bytes | None:
    import requests

    try:
        res = requests.get(url, timeout=30, headers={"User-Agent": "oberthurgau-satellite-ingest/1.0"})
    except requests.RequestException as error:
        print(f"[satellite] Abruf fehlgeschlagen: {error}")
        return None
    if not res.ok or not res.headers.get("content-type", "").startswith("image/"):
        print(f"[satellite] Antwort {res.status_code}: {res.text[:160]}")
        return None
    return res.content


class DirStore:
    def __init__(self, root: str):
        self.root = Path(root)

    def get(self, key: str) -> bytes | None:
        path = self.root / key
        return path.read_bytes() if path.exists() else None

    def put(self, key: str, body: bytes, content_type: str, cache: str) -> None:
        path = self.root / key
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)

    def keys(self, prefix: str) -> list[str]:
        return [str(p.relative_to(self.root)) for p in (self.root / prefix).rglob("*") if p.is_file()]

    def delete(self, key: str) -> None:
        (self.root / key).unlink(missing_ok=True)


class R2Store:
    def __init__(self):
        import boto3
        from botocore.config import Config

        self.bucket = os.environ["R2_BUCKET"]
        self.s3 = boto3.client(
            "s3",
            endpoint_url=f"https://{os.environ['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com",
            aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
            aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
            region_name="auto",
            config=Config(signature_version="s3v4", retries={"max_attempts": 3}),
        )

    def get(self, key: str) -> bytes | None:
        from botocore.exceptions import ClientError

        try:
            return self.s3.get_object(Bucket=self.bucket, Key=key)["Body"].read()
        except ClientError as error:
            if error.response.get("Error", {}).get("Code") in ("NoSuchKey", "404"):
                return None
            raise

    def put(self, key: str, body: bytes, content_type: str, cache: str) -> None:
        self.s3.put_object(Bucket=self.bucket, Key=key, Body=body, ContentType=content_type, CacheControl=cache)

    def keys(self, prefix: str) -> list[str]:
        pages = self.s3.get_paginator("list_objects_v2").paginate(Bucket=self.bucket, Prefix=prefix)
        return [item["Key"] for page in pages for item in page.get("Contents", [])]

    def delete(self, key: str) -> None:
        self.s3.delete_object(Bucket=self.bucket, Key=key)


def previous_frames(manifest: dict, region: str, bounds: dict) -> dict[str, dict]:
    """Bereits gespeicherte Zeitschritte; ein geänderter Ausschnitt verwirft sie."""
    entry = manifest.get("regions", {}).get(region)
    if not entry or entry.get("bounds") != bounds:
        return {}
    return {f["time"]: f for f in entry.get("frames", [])}


def expired_keys(keys: list[str], now: datetime) -> list[str]:
    limit = (now - timedelta(hours=KEEP_HOURS)).strftime("%Y%m%dT%H%MZ")
    out = []
    for key in keys:
        match = re.search(r"/(\d{8}T\d{4}Z)\.webp$", key)
        if match and match.group(1) < limit:
            out.append(key)
    return out


def run(store, now: datetime, fetch=fetch_wms, budget_s: float = 120.0) -> int:
    started = time.monotonic()
    try:
        raw = store.get(MANIFEST_KEY)
        old = json.loads(raw) if raw else {}
    except Exception as error:  # noqa: BLE001 - defektes Manifest neu aufbauen
        print(f"[satellite] Manifest nicht lesbar: {error}")
        old = {}

    state: dict[str, dict] = {}
    todo: list[tuple[int, str, datetime]] = []
    for region, config in REGIONS.items():
        bounds = {name: list(v["bounds"]) for name, v in config["variants"].items()}
        times = frame_times(now, config["step"], config["latency"])
        wanted = {iso(t) for t in times}
        have = {k: v for k, v in previous_frames(old, region, bounds).items() if k in wanted}
        state[region] = {"bounds": bounds, "frames": have}
        # Rang 0 = neuster Zeitschritt; so kommen alle Ausschnitte gemeinsam voran.
        for rank, t in enumerate(reversed(times)):
            if iso(t) not in have:
                todo.append((rank, region, t))
    todo.sort(key=lambda item: item[0])

    def publish() -> None:
        manifest = {
            "version": 1,
            "generatedAt": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "regions": {
                region: {"bounds": entry["bounds"], "frames": sorted(entry["frames"].values(), key=lambda f: f["time"])}
                for region, entry in state.items()
            },
        }
        store.put(MANIFEST_KEY, json.dumps(manifest).encode(), "application/json", "public, max-age=30")

    def load(item: tuple[int, str, datetime]):
        _, region, t = item
        if time.monotonic() - started > budget_s:
            return item, None
        config = REGIONS[region]
        images: dict[str, bytes] = {}
        for name, variant in config["variants"].items():
            body = None
            for layer in config["layers"]:
                jpeg = fetch(wms_url(layer, variant, t))
                body = to_webp(jpeg) if jpeg else None
                if body:
                    break
            if not body:
                return item, None
            images[name] = body
        return item, images

    stored = 0
    with ThreadPoolExecutor(max_workers=3) as pool:
        for start in range(0, len(todo), 3):
            if time.monotonic() - started > budget_s:
                break
            changed = False
            for (_, region, t), images in pool.map(load, todo[start:start + 3]):
                if not images:
                    continue
                digest = hashlib.sha1(images["wide"]).hexdigest()
                frames = state[region]["frames"]
                # Noch nicht verfügbare Zeit: der Dienst liefert das Nachbarbild. Nicht einfrieren.
                if any(f.get("hash") == digest for f in frames.values()):
                    continue
                entry = {"time": iso(t), "hash": digest}
                for name, body in images.items():
                    key = frame_key(region, name, t)
                    store.put(key, body, "image/webp", "public, max-age=31536000, immutable")
                    entry[name] = key
                frames[iso(t)] = entry
                stored += 1
                changed = True
            if changed:
                publish()
    publish()

    for key in expired_keys(store.keys(PREFIX), now):
        store.delete(key)
    print(f"[satellite] {stored} neue Zeitschritte, {len(todo) - stored} offen, {time.monotonic() - started:.0f}s")
    return stored


def main() -> int:
    out_dir = os.environ.get("SAT_OUT_DIR")
    store = DirStore(out_dir) if out_dir else R2Store()
    run(store, datetime.now(timezone.utc), budget_s=float(os.environ.get("SAT_BUDGET_S", "120")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
