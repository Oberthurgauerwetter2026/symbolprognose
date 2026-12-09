"""Independent upper-air trends for measured mountain temperatures (soft fail).

ICON-D2 supplies dynamics, never a replacement observation. Lake heat is
represented by actual shore air T/Td; no invented water-temperature offset.

A station follows the temperature change of the free air at its own altitude:
linearly interpolated between the two pressure levels around it. Levels below
the ground of their profile column are discarded (the model only extrapolates
there), and beyond the outermost valid level nothing is extrapolated — a
nearby level (<= MAX_EDGE_GAP_M) is held constant, otherwise the measurement
stays untouched and is counted as uncertain.
"""
from collections import Counter
from datetime import datetime, timedelta, timezone
import requests
import numpy as np

_CACHE = None
#: 800 and 900 hPa close the 1500 m hole between 850 and 700 hPa; 950/600 hPa
#: bracket valley floors and the highest summits of the map.
LEVELS = (950, 925, 900, 850, 800, 700, 600)
#: A pressure level counts only this far above the column's real ground: the
#: model terrain is smoothed and fills valleys by roughly this much.
GROUND_MARGIN_M = 100.
#: Outside the valid levels a level this close is held constant; never a gradient.
#: Covers a station on the ground of its own column: margin plus one level step.
MAX_EDGE_GAP_M = 350.
#: Profiles farther away describe a different air mass side of the Alps.
MAX_PROFILE_KM = 60.
#: Regional columns where one coarse grid point mixes very different flows
#: (Alpstein summits, Appenzell basin, foehn-prone Rhine valley, lake basin).
REGIONAL_SITES = (
    # Valley floors beside the massifs, never summits: a column standing on a
    # summit has its lower levels inside the mountain and cannot bracket it.
    (47.305, 9.285),  # Urnäsch, north foot of Säntis
    (47.300, 9.455),  # Brülisau, east foot of Alpstein / Hoher Kasten
    (47.331, 9.409),  # Appenzell
    (47.424, 9.377),  # St. Gallen
    (47.378, 9.548),  # Rheintal, Altstätten
    (47.167, 9.478),  # Rheintal Süd, Buchs
    (47.122, 9.310),  # Walenstadt, south foot of Churfirsten
    (47.262, 9.125),  # Toggenburg, Ebnat-Kappel
    (47.368, 8.880),  # Tösstal, Bauma (Hörnli)
    (47.566, 9.379),  # Bodensee, Romanshorn
    (47.651, 9.479),  # Bodensee Nordufer, Friedrichshafen
    (47.503, 9.742),  # Bregenz, foot of Pfänder
)
#: How stations were assigned since start (internal uncertainty bookkeeping).
DIAG: Counter = Counter()
_INFO: dict = {}


def profile_sites():
    """Regular grid over the whole map plus the regional columns."""
    from _obs import MAP_BBOX
    west, south, east, north = MAP_BBOX
    grid = [(round(float(la), 3), round(float(lo), 3))
            for la in np.linspace(south + .3, north - .3, 4)
            for lo in np.linspace(west + .4, east - .4, 6)]
    return grid + list(REGIONAL_SITES)


def load_profiles():
    global _CACHE
    if _CACHE is not None:
        return _CACHE
    _CACHE = []
    try:
        import _model_runs as mr
        sites = profile_sites()
        fields = [f'{v}_{p}hPa' for p in LEVELS for v in ('temperature', 'geopotential_height')]
        before = mr.fetch_meta('icon-d2')
        r = requests.get('https://api.open-meteo.com/v1/forecast', params={
            'latitude': ','.join(str(s[0]) for s in sites),
            'longitude': ','.join(str(s[1]) for s in sites),
            'models': 'icon_d2', 'hourly': ','.join(fields),
            'timezone': 'UTC', 'past_hours': 1, 'forecast_hours': 10,
        }, timeout=30)
        r.raise_for_status()
        docs = r.json()
        if isinstance(docs, dict):
            docs = [docs]
        for doc in docs:
            if 'hourly' in doc:
                _CACHE.append(doc)
        run = mr.resolve_run('icon-d2', before, mr.fetch_meta('icon-d2'), None)
        _INFO.update({k: run.get(k) for k in ('run', 'runStatus', 'availableAt') if run.get(k) is not None})
    except Exception as exc:
        print(f'obs: upper-air trend unavailable ({exc!r}); retaining measured column', flush=True)
    return _CACHE


def profile_info():
    """Manifest block: which ICON-D2 run fed the mountain trends, and how sure."""
    return {
        'name': 'ICON-D2', 'run': _INFO.get('run'), 'runStatus': _INFO.get('runStatus', 'unknown'),
        **({'availableAt': _INFO['availableAt']} if _INFO.get('availableAt') else {}),
        'role': 'upper-air temperature trend of mountain stations, first 8 h',
        'used': bool(_CACHE), 'profiles': len(_CACHE or []), 'levelsHPa': list(LEVELS),
        'stationAssignments': dict(DIAG),
    }


def _km(la1, lo1, la2, lo2):
    return float(np.hypot((la1 - la2) * 111.2, (lo1 - lo2) * 111.32 * np.cos(np.radians((la1 + la2) / 2))))


def level_changes(doc, reference, target):
    """[(height at reference, temperature change)] of the valid levels of one
    column, lowest first. Levels at or below the column's ground are dropped."""
    hourly = doc.get('hourly') or {}
    times = np.array([datetime.fromisoformat(s).replace(tzinfo=timezone.utc).timestamp()
                      for s in hourly.get('time', [])])
    if not len(times) or not times[0] <= reference.timestamp() <= target.timestamp() <= times[-1]:
        return []
    ground = doc.get('elevation')
    floor = float(ground) + GROUND_MARGIN_M if isinstance(ground, (int, float)) else -np.inf
    out = []
    for p in LEVELS:
        h = np.asarray(hourly.get(f'geopotential_height_{p}hPa') or [], dtype=float)
        v = np.asarray(hourly.get(f'temperature_{p}hPa') or [], dtype=float)
        if len(h) != len(times) or len(v) != len(times) or not np.isfinite(h).all() or not np.isfinite(v).all():
            continue
        height = float(np.interp(reference.timestamp(), times, h))
        if height < floor:
            continue  # below ground: extrapolated by the model, not atmosphere
        out.append((height, float(np.interp(target.timestamp(), times, v) - np.interp(reference.timestamp(), times, v))))
    return sorted(out)


def delta_at(levels, alt):
    """(temperature change at `alt`, how it was obtained)."""
    if not levels:
        return 0., 'held'
    heights = [h for h, _ in levels]
    if heights[0] <= alt <= heights[-1]:
        return float(np.interp(alt, heights, [d for _, d in levels])), 'interpolated'
    height, change = levels[0] if alt < heights[0] else levels[-1]
    if abs(height - alt) <= MAX_EDGE_GAP_M:
        return change, 'nearest'
    return 0., 'held'


def station_delta(la, lo, alt, reference, target, profiles):
    """Distance-weighted change from the usable columns around a station; the
    result counts as interpolated only if every column brackets its altitude."""
    ranked = sorted(((_km(la, lo, d['latitude'], d['longitude']), i) for i, d in enumerate(profiles)))
    near = [(dist, i) for dist, i in ranked if dist <= MAX_PROFILE_KM][:3] or ranked[:1]
    found = []
    for dist, i in near:
        change, kind = delta_at(level_changes(profiles[i], reference, target), alt)
        if kind != 'held':
            found.append((dist, change, kind))
    if not found:
        return 0., 'held'
    kind = 'interpolated' if all(k == 'interpolated' for _, _, k in found) else 'nearest'
    use = [(dist, change) for dist, change, _ in found]
    w = np.array([1. / (dist * dist + 100.) for dist, _ in use])
    return float(np.clip(np.dot(w, [c for _, c in use]) / w.sum(), -10, 10)), kind


def project_aloft(obs, reference, target, profiles=None):
    """Each mountain follows the free air at its own altitude, not ground cooling."""
    if target <= reference or target - reference > timedelta(hours=8):
        return obs
    profiles = load_profiles() if profiles is None else profiles
    out = []
    for la, lo, alt, t, td in obs:
        if alt < 700 or not profiles:
            out.append((la, lo, alt, t, td))
            continue
        delta, kind = station_delta(la, lo, alt, reference, target, profiles)
        DIAG[kind] += 1
        out.append((la, lo, alt, t + delta, None if td is None else min(t + delta, td + delta)))
    return out
