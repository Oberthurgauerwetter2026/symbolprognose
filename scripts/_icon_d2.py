"""ICON-D2 als getrennte Testprognose «ICON-D2 – Native 15 Minuten».

Reine Bausteine (getestet): Wahl des neuesten vollständigen Modelllaufs,
Dateinamen der DWD-Originale, Umrechnung der aufsummierten Mengen in mm/h,
Zuordnung der nächsten Modellzelle und Wiederverwendung gerenderter Bilder.
Kein Netz, kein S3 – das erledigt `ingest_icon_d2.py`.

Die Viertelstundenwerte sind originale Modellzustände: es wird nichts
verlagert, zeitlich gemischt oder nachgeschärft."""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone

UTC = timezone.utc
DWD_BASE = "https://opendata.dwd.de/weather/nwp/v1/m/icon-d2/p"
#: ICON-D2 rechnet 48 Stunden; Niederschlag liegt in 15-Minuten-Schritten vor.
HORIZON_MIN = 48 * 60
STEP_MIN = 15
#: Bilder jenseits davon ändern sich innerhalb eines Laufs nicht mehr
#: (kein Stationsabgleich) und werden übernommen statt neu gerendert.
REUSE_AFTER_H = 9
#: Ein Lauf, der älter ist, gilt nicht mehr als aktuelle Prognose.
MAX_RUN_AGE_H = 12

_RUN_RE = re.compile(r"(\d{4}-\d{2}-\d{2}T\d{2})(?::|%3A)00/")
_STEP_RE = re.compile(r"PT(\d{3})H(\d{2})M\.grib2")


def step_name(minutes: int) -> str:
    """Minuten seit Laufbeginn → Dateiname des DWD-Zeitschritts."""
    if minutes < 0:
        raise ValueError("negative lead time")
    return f"PT{minutes // 60:03d}H{minutes % 60:02d}M.grib2"


def run_url(var: str, run: datetime) -> str:
    return f"{DWD_BASE}/{var}/r/{run:%Y-%m-%dT%H}%3A00/s/"


def file_url(var: str, run: datetime, minutes: int) -> str:
    return run_url(var, run) + step_name(minutes)


def parse_runs(listing: str) -> list[datetime]:
    """Modellläufe aus dem DWD-Verzeichnis, neuester zuerst."""
    runs = {datetime.strptime(m, "%Y-%m-%dT%H").replace(tzinfo=UTC) for m in _RUN_RE.findall(listing)}
    return sorted(runs, reverse=True)


def parse_steps(listing: str) -> set[int]:
    """Vorhandene Zeitschritte (Minuten seit Laufbeginn) eines Laufverzeichnisses."""
    return {int(h) * 60 + int(m) for h, m in _STEP_RE.findall(listing)}


def precip_steps() -> list[int]:
    return list(range(0, HORIZON_MIN + 1, STEP_MIN))


def hourly_steps() -> list[int]:
    return list(range(0, HORIZON_MIN + 1, 60))


def run_complete(precip_listing: str, hourly_listing: str) -> bool:
    """Vollständig heisst: jeder Viertelstundenschritt bis +48 h und jede Stunde der Phasenfelder."""
    return set(precip_steps()) <= parse_steps(precip_listing) and set(hourly_steps()) <= parse_steps(hourly_listing)


def pick_run(runs: list[datetime], complete, now: datetime) -> datetime | None:
    """Neuester vollständiger Lauf, der noch als aktuell gilt. `complete(run) -> bool`."""
    for run in sorted(runs, reverse=True):
        if run > now or now - run > timedelta(hours=MAX_RUN_AGE_H):
            continue
        if complete(run):
            return run
    return None


def rates_mmh(accum):
    """Seit Laufbeginn aufsummierte Menge (mm), Form (Zeit, Punkte), alle 15 Minuten →
    mittlere Rate je Viertelstunde in mm/h (Form: Zeit−1). Zeile k gilt für die
    Viertelstunde, die beim Schritt k+1 endet. Negative Differenzen
    (Rundung der Originaldatei) werden zu 0."""
    import numpy as np

    a = np.asarray(accum, dtype=np.float64)
    if a.ndim != 2 or a.shape[0] < 2:
        raise ValueError("need at least two accumulation steps")
    return (np.clip(np.diff(a, axis=0), 0.0, None) * (60.0 / STEP_MIN)).astype(np.float32)


def interp_hourly(hourly, minutes: int):
    """Stundenfeld (Form: Stunde, Punkte) ortsfest linear auf einen Viertelstundenschritt.
    Nur für die Phasenbestimmung (2-m-Temperatur, Taupunkt, Nullgradgrenze)."""
    import numpy as np

    h = np.asarray(hourly, dtype=np.float32)
    pos = min(max(minutes / 60.0, 0.0), h.shape[0] - 1.0)
    i = min(int(pos), h.shape[0] - 2) if h.shape[0] > 1 else 0
    f = pos - i
    if h.shape[0] == 1 or f == 0.0:
        return h[i].copy()
    return (h[i] * (1.0 - f) + h[i + 1] * f).astype(np.float32)


def grid_axes(bbox: dict, n_lat: int, n_lon: int):
    import numpy as np

    return (np.linspace(bbox["min_lat"], bbox["max_lat"], n_lat), np.linspace(bbox["min_lon"], bbox["max_lon"], n_lon))


def nearest_cells(cell_lat, cell_lon, lats, lons, margin_deg: float = 0.15):
    """Index der nächstgelegenen Modellzelle je Rasterpunkt (Zeile = Breite aufsteigend).
    Kein Mitteln: jeder Rasterpunkt trägt genau einen Originalwert."""
    import numpy as np

    la = np.asarray(cell_lat, dtype=np.float64)
    lo = np.asarray(cell_lon, dtype=np.float64)
    lats = np.asarray(lats, dtype=np.float64)
    lons = np.asarray(lons, dtype=np.float64)
    near = np.flatnonzero((la >= lats.min() - margin_deg) & (la <= lats.max() + margin_deg)
                          & (lo >= lons.min() - margin_deg) & (lo <= lons.max() + margin_deg))
    if near.size == 0:
        raise ValueError("no model cells inside the map section")
    c = np.cos(np.radians(float(lats.mean())))
    cla, clo = la[near], lo[near] * c
    out = np.empty(lats.size * lons.size, dtype=np.int64)
    k = 0
    for lat in lats:
        d = (cla[None, :] - lat) ** 2 + (clo[None, :] - (lons * c)[:, None]) ** 2
        out[k:k + lons.size] = near[np.argmin(d, axis=1)]
        k += lons.size
    return out


def frame_time(run: datetime, minutes: int) -> datetime:
    return run + timedelta(minutes=minutes)


def iso(t: datetime) -> str:
    return t.strftime("%Y-%m-%dT%H:%M:00Z")


def reusable_frames(prev: dict | None, run_iso: str, version: str, now: datetime) -> dict[str, dict]:
    """Bilder desselben Laufs jenseits von +9 h aus dem letzten Manifest (Zeit → Eintrag)."""
    if not prev or prev.get("version") != version or prev.get("run") != run_iso:
        return {}
    limit = now + timedelta(hours=REUSE_AFTER_H)
    out = {}
    for f in prev.get("frames") or []:
        try:
            t = datetime.fromisoformat(str(f["t"]).replace("Z", "+00:00"))
        except (KeyError, ValueError):
            continue
        if t > limit and f.get("url"):
            out[f["t"]] = f
    return out


def gapless(frames: list[dict]) -> bool:
    """Lückenlose 15-Minuten-Folge?"""
    ts = [datetime.fromisoformat(f["t"].replace("Z", "+00:00")) for f in frames]
    return all(b - a == timedelta(minutes=STEP_MIN) for a, b in zip(ts, ts[1:]))
