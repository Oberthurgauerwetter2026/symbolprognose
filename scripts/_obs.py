"""Live-Stationsmessungen (2-m-Temperatur, Taupunkt) für die Radar-Phase.

Quellen im ganzen Kartenausschnitt: MeteoSchweiz SMN `t_now` (10 min), die
eigenen Weather-Hub-Stationen, DWD (10 min) und GeoSphere Austria (TAWES).
Die Stationslisten kommen aus den amtlichen Verzeichnissen; die festen Listen
unten sind der Kern, der auch bei einem Verzeichnisausfall geladen wird.
Ergebnis pro Zeitpunkt: Liste (lat, lon, alt, T, Td). Fehlt eine Quelle,
wird sie still übersprungen — die Phase fällt dann aufs Modell zurück.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import requests
import io
import zipfile
import math
import csv
from concurrent.futures import ThreadPoolExecutor

# Kartenausschnitt (west, south, east, north) wie ingest_openmeteo._bbox();
# Stationen knapp ausserhalb stützen noch die Randpixel.
MAP_BBOX = (7.4, 46.6, 11.6, 48.6)
AREA_MARGIN_DEG = 0.25
MCH_META_URL = "https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/ogd-smn_meta_stations.csv"
AT_URL = "https://dataset.api.hub.geosphere.at/v1/station"
AT_SET = "tawes-v1-10min"


def in_area(lat: float, lon: float) -> bool:
    west, south, east, north = MAP_BBOX
    m = AREA_MARGIN_DEG
    return south - m <= lat <= north + m and west - m <= lon <= east + m


def _merge(core: list, found: list) -> list:
    """Kernliste zuerst (geprüfte Koordinaten), Verzeichnis ergänzt nur neue IDs."""
    seen = {s[0] for s in core}
    return list(core) + [s for s in found if s[0] not in seen and not seen.add(s[0])]


def parse_mch_sites(text: str) -> list:
    out = []
    for row in csv.DictReader(io.StringIO(text), delimiter=";"):
        la, lo, alt = (_f(row.get(k)) for k in (
            "station_coordinates_wgs84_lat", "station_coordinates_wgs84_lon", "station_height_masl"))
        sid = (row.get("station_abbr") or "").strip().upper()
        if sid and None not in (la, lo, alt) and in_area(la, lo):
            out.append((sid, la, lo, alt))
    return out


def parse_dwd_sites(text: str, today: datetime) -> list:
    """Nur Stationen, die bis in die letzten drei Tage geliefert haben."""
    out = []
    for line in text.splitlines():
        c = line.split()
        if len(c) < 6 or not c[0].isdigit():
            continue
        try:
            end = datetime.strptime(c[2], "%Y%m%d").replace(tzinfo=timezone.utc)
        except ValueError:
            continue
        alt, la, lo = _f(c[3]), _f(c[4]), _f(c[5])
        if None in (alt, la, lo) or today - end > timedelta(days=3) or not in_area(la, lo):
            continue
        out.append((int(c[0]), la, lo, alt))
    return out


def parse_at_sites(doc: dict) -> list:
    out = []
    for st in doc.get("stations", []):
        la, lo, alt = _f(st.get("lat")), _f(st.get("lon")), _f(st.get("altitude"))
        if st.get("is_active") and None not in (la, lo, alt) and in_area(la, lo):
            out.append((str(st["id"]), la, lo, alt))
    return out


def parse_at_series(doc: dict, sites: list) -> list:
    """GeoSphere-Antwort → (lat, lon, alt, Reihe); fehlende Werte bleiben None."""
    by_id = {s[0]: s for s in sites}
    times = [datetime.fromisoformat(t).astimezone(timezone.utc) for t in doc.get("timestamps", [])]
    out = []
    for feat in doc.get("features", []):
        props = feat.get("properties", {})
        site = by_id.get(str(props.get("station")))
        par = props.get("parameters", {})
        temp = par.get("TL", {}).get("data") or []
        dew = par.get("TP", {}).get("data") or []
        if site is None or len(temp) != len(times):
            continue
        ser = []
        for i, ts in enumerate(times):
            t = _f(temp[i])
            if t is None or not -60 <= t <= 60:
                continue
            ser.append((ts, t, _f(dew[i]) if i < len(dew) else None))
        if ser:
            out.append((site[1], site[2], site[3], ser))
    return out

MCH = [
    ("GUT", 47.6017, 9.2794, 440), ("ARH", 47.4836, 9.5669, 398),
    ("BIZ", 47.5088, 9.2668, 507), ("STG", 47.4255, 9.3985, 776),
    ("SAE", 47.2494, 9.3435, 2501), ("TAE", 47.4799, 8.9049, 539),
    ("HAI", 47.6512, 9.0239, 719), ("STK", 47.6686, 8.9814, 397),
    ("SHA", 47.6898, 8.6201, 438), ("HOE", 47.3709, 8.9416, 1133),
    ("EBK", 47.2734, 9.1085, 623), ("OBR", 47.3766, 9.6127, 409),
]
HUB_URL = "https://eqnhgnirvpblmmvtdzvo.supabase.co"
HUB_KEY = (
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVxbmhnbmlydnBibG1tdnRkenZvIiwicm9sZSI6"
    "ImFub24iLCJpYXQiOjE3NzkwMjQwMjAsImV4cCI6MjA5NDYwMDAyMH0.w-MBYTiHoOiE-DX3Hyf-1dsAC2DxGZzJ0YoQUlkwpZU"
)
OWN = [
    ("69a6f29c-6603-43fe-90a7-c92796183531", 47.5531, 9.3204, 437),
    ("ba4b631b-cf76-4b79-8f0d-4f9a334e02a4", 47.578, 9.3504, 405),
    ("6a6d8137-9ce5-4292-a2a8-1c89c0d70be7", 47.492, 9.4524, 400),
    ("03528d1a-939b-4410-9155-9f44c1ea8a8d", 47.6263, 9.2474, 405),
    ("08a9336c-79c7-4b31-9fad-8db3feb2ad84", 47.5326, 9.3815, 420),
    ("49335a93-c655-4459-a1be-45a7cedad550", 47.5592, 9.1733, 520),
    ("2f0d7491-788a-494c-a03c-0b4fc96460e5", 47.5076, 9.3806, 440),
]
MAX_GAP = timedelta(minutes=20)
# DWD publishes its 10-minute files in batches up to ~45 min late; without
# this allowance German stations would never reach the newest radar frame.
DWD_MAX_GAP = timedelta(minutes=60)
# Untergrund: so lange Dauerfrost gilt als sicher gefroren; ab SOIL_WARM_C
# (5 cm Tiefe) liefert der Boden noch Wärme nach.
FROST_HOURS = timedelta(hours=3)
SOIL_WARM_C = 1.5
STATE_MAX_AGE = timedelta(hours=3)
SOIL_MAX_AGE = timedelta(minutes=90)
STREAK_GAP = timedelta(minutes=90)
GROUND_MAX_M = 900

_SERIES: list | None = None

# Actual DWD sites, not city-centre coordinates. North-shore air observations
# include the lake's atmospheric influence without inventing water temperatures.
DWD = [
    (2712, 47.6952, 9.1307, 428),  # Konstanz
    (4094, 47.8062, 9.6206, 441),  # Weingarten / Ravensburg
    (6258, 47.6845, 9.4409, 461),  # Friedrichshafen-Unterraderach
    (6263, 47.7738, 8.8219, 445),  # Singen
]
DWD_URL = 'https://opendata.dwd.de/climate_environment/CDC/observations_germany/climate/10_minutes/air_temperature/now'


def parse_dwd(data: bytes) -> list:
    """UTC 10-minute T/RH; missing -999 is never a cold observation."""
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        name = next(n for n in archive.namelist() if n.startswith('produkt_'))
        lines = archive.read(name).decode('utf-8').strip().splitlines()
    head = [c.strip() for c in lines[0].split(';')]
    ti, tt, rh = (head.index(k) for k in ('MESS_DATUM', 'TT_10', 'RF_10'))
    out = []
    for line in lines[1:]:
        c = [v.strip() for v in line.split(';')]
        t, humidity = _f(c[tt]), _f(c[rh])
        if t is None or not math.isfinite(t) or not -60 <= t <= 60:
            continue
        td = None
        if humidity is not None and 0 < humidity <= 100:
            g = math.log(humidity / 100) + 17.625 * t / (243.04 + t)
            td = 243.04 * g / (17.625 - g)
        out.append((datetime.strptime(c[ti], '%Y%m%d%H%M').replace(tzinfo=timezone.utc), t, td))
    return out


def _dwd_sites() -> list:
    try:
        r = requests.get(f'{DWD_URL}/zehn_now_tu_Beschreibung_Stationen.txt', timeout=20)
        r.raise_for_status()
        return _merge(DWD, parse_dwd_sites(r.content.decode('latin1'), datetime.now(timezone.utc)))
    except Exception as exc:
        print(f'obs: DWD station list unavailable ({exc!r}); core list only', flush=True)
        return list(DWD)


def _load_dwd() -> list:
    def load(site):
        sid, la, lo, alt = site
        try:
            r = requests.get(f'{DWD_URL}/10minutenwerte_TU_{sid:05d}_now.zip', timeout=20)
            r.raise_for_status()
            return la, lo, alt, parse_dwd(r.content), DWD_MAX_GAP
        except Exception as exc:
            print(f'obs: DWD {sid} unavailable ({exc!r})', flush=True)
            return None
    with ThreadPoolExecutor(max_workers=12) as pool:
        return [r for r in pool.map(load, _dwd_sites()) if r is not None]


def _load_at() -> list:
    """Vorarlberg/Tirol: eine Sammelabfrage für alle Stationen im Ausschnitt."""
    try:
        r = requests.get(f'{AT_URL}/current/{AT_SET}/metadata', timeout=20)
        r.raise_for_status()
        sites = parse_at_sites(r.json())
        if not sites:
            return []
        now = datetime.now(timezone.utc)
        r = requests.get(f'{AT_URL}/historical/{AT_SET}', params={
            'parameters': 'TL,TP', 'station_ids': ','.join(s[0] for s in sites),
            'start': (now - timedelta(hours=8)).strftime('%Y-%m-%dT%H:%M'),
            'end': now.strftime('%Y-%m-%dT%H:%M'),
        }, timeout=30)
        r.raise_for_status()
        return parse_at_series(r.json(), sites)
    except Exception as exc:
        print(f'obs: GeoSphere Austria unavailable ({exc!r})', flush=True)
        return []


def _f(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def _mch_sites() -> list:
    try:
        r = requests.get(MCH_META_URL, timeout=20)
        r.raise_for_status()
        return _merge(MCH, parse_mch_sites(r.content.decode("latin1")))
    except Exception as exc:  # noqa: BLE001
        print(f"obs: MCH station list unavailable ({exc!r}); core list only", flush=True)
        return list(MCH)


def _load_mch() -> list:
    def load(site):
        sid, la, lo, alt = site
        s = sid.lower()
        try:
            r = requests.get(
                f"https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/{s}/ogd-smn_{s}_t_now.csv", timeout=20,
            )
            r.raise_for_status()
            lines = r.text.strip().splitlines()
            head = lines[0].split(";")
            it, iT, iD = head.index("reference_timestamp"), head.index("tre200s0"), head.index("tde200s0")
            iS = head.index("tso005s0") if "tso005s0" in head else None
            ser = []
            for ln in lines[1:]:
                c = ln.split(";")
                ts = datetime.strptime(c[it], "%d.%m.%Y %H:%M").replace(tzinfo=timezone.utc)
                ser.append((ts, _f(c[iT]), _f(c[iD]), _f(c[iS]) if iS is not None and iS < len(c) else None))
            return la, lo, alt, ser
        except Exception as exc:  # noqa: BLE001
            print(f"obs: MCH {sid} unavailable ({exc!r})", flush=True)
            return None
    with ThreadPoolExecutor(max_workers=12) as pool:
        return [r for r in pool.map(load, _mch_sites()) if r is not None]


def _load_own() -> list:
    out = []
    since = (datetime.now(timezone.utc) - timedelta(hours=8)).isoformat()
    for sid, la, lo, alt in OWN:
        try:
            r = requests.get(
                f"{HUB_URL}/rest/v1/readings",
                params={"select": "measured_at,temperature,dew_point", "station_id": f"eq.{sid}",
                        "measured_at": f"gt.{since}", "order": "measured_at.asc", "limit": "1000"},
                headers={"apikey": HUB_KEY}, timeout=20,
            )
            r.raise_for_status()
            ser = [(datetime.fromisoformat(x["measured_at"]), _f(x.get("temperature")), _f(x.get("dew_point")))
                   for x in r.json()]
            out.append((la, lo, alt, ser))
        except Exception as exc:  # noqa: BLE001
            print(f"obs: own station {sid[:8]} unavailable ({exc!r})", flush=True)
    return out


def _series() -> list:
    global _SERIES
    if _SERIES is None:
        _SERIES = _load_mch() + _load_own() + _load_dwd() + _load_at()
        print(f"obs: {len(_SERIES)} Stationen geladen", flush=True)
    return _SERIES


def ground_frozen(ser: list, ts: datetime) -> bool | None:
    """Ist der Untergrund an der Station gefroren? True/False nur bei klarer
    Messlage, sonst None (dann entscheidet das Modell allein).

    5-cm-Bodentemperatur ≤ 0 °C → gefroren, ≥ SOIL_WARM_C → warm. Sonst die
    Vorgeschichte: ununterbrochener Frost (2 m ≤ 0 °C) seit mind. FROST_HOURS.
    Reicht die Reihe nicht so weit zurück, bleibt die Aussage offen."""
    rows = sorted((r for r in ser if r[0] <= ts and r[1] is not None), key=lambda r: r[0])
    if not rows or ts - rows[-1][0] > STATE_MAX_AGE:
        return None
    last = rows[-1][0]
    soil = next((r[3] for r in reversed(rows)
                 if len(r) > 3 and r[3] is not None and last - r[0] <= SOIL_MAX_AGE), None)
    if soil is not None and soil <= 0.0:
        return True
    if soil is not None and soil >= SOIL_WARM_C:
        return False
    start, prev = None, last
    for r in reversed(rows):
        if prev - r[0] > STREAK_GAP:
            break
        if r[1] > 0.0:
            return start is not None and last - start >= FROST_HOURS
        start = prev = r[0]
    # Reihe (oder lückenlose Strecke) zu Ende, ohne dass Tauwetter gefunden wurde.
    return True if start is not None and last - start >= FROST_HOURS else None


def ground_states_at(ts: datetime) -> list:
    """(lat, lon, alt, gefroren) je Bodenstation mit klarer Aussage."""
    res = []
    for la, lo, alt, ser in (item[:4] for item in _series()):
        if alt > GROUND_MAX_M:
            continue
        state = ground_frozen(ser, ts)
        if state is not None:
            res.append((la, lo, alt, state))
    return res


def observations_at(ts: datetime) -> list:
    """(lat, lon, alt, T, Td) je Station, nächster Messwert ≤ 20 min von ts."""
    res = []
    for item in _series():
        la, lo, alt, ser = item[:4]
        gap = item[4] if len(item) > 4 else MAX_GAP
        best = min(ser, key=lambda x: abs(x[0] - ts), default=None)
        if best is None or abs(best[0] - ts) > gap or best[1] is None:
            continue
        # Plausibilität: Taupunkt nie über Temperatur.
        td = best[2] if best[2] is not None and best[2] <= best[1] + 0.1 else None
        res.append((la, lo, alt, best[1], td))
    return res
